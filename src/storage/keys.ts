import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes } from 'node:crypto'
import { CODE_DIGITS } from '../options/policy.ts'
import { assertText, assertValid } from '../shared/assert.ts'
import { cached } from '../shared/cache.ts'
import { DECIMAL, ENCODING, KEY_SEPARATOR, SECRET_COMMAND, SHA256, type ValueOf } from '../shared/constants.ts'
import { sameText } from '../shared/guards.ts'
import { fullPhoneOf, withoutOldPrefix } from '../shared/phone.ts'

export const KEY_BYTES = 32
const NONCE_BYTES = 12
const TAG_BYTES = 16
const SEALED_OFFSET = NONCE_BYTES + TAG_BYTES
const CIPHER = 'aes-256-gcm'

/** Every stored digest depends on it, so it stays as it is even if the package is renamed. */
const KEY_NAMESPACE = 'whatsapp-otp/v1'

/** How many codes there are. */
const CODE_SPACE = DECIMAL ** CODE_DIGITS
const DRAW_BITS = 32
const PADDING = '0'

/** The largest multiple of the code space a draw can hold; draws past it would favour low codes. */
const FAIR_LIMIT = Math.floor(2 ** DRAW_BITS / CODE_SPACE) * CODE_SPACE
const HEX = /^[0-9a-f]+$/i
const BASE64 = /^(?:[A-Z0-9+/]{4})*(?:[A-Z0-9+/]{2}==|[A-Z0-9+/]{3}=)?$/i
const CODE = new RegExp(`^[0-9]{${CODE_DIGITS}}$`)

/** Each use of the secret has a key of its own, so a digest from one place means nothing in another. */
export const DIGEST = {
  CHECK: 'check',
  TOKEN: 'token',
  PHONE: 'phone',
  CLIENT: 'client',
  NETWORK: 'network',
  REQUEST: 'request',
  MESSAGE: 'wamid',
  INBOUND: 'inbound-text',
  SIGN_IN: 'sign-in',
  SESSION: 'session'
} as const

const DERIVED = { TOKEN: 'credential', CODE: 'code', PHONE_BOX: 'box' } as const

/** What people call the number in the options. */
const RECIPIENT = 'to'

type Digest = ValueOf<typeof DIGEST>

type KeyName = Digest | ValueOf<typeof DERIVED>

export const randomHex = (length: number): string => randomBytes(length).toString(ENCODING.HEX)

export const newSecret = (): string => randomHex(KEY_BYTES)

/** Any whole number from 0 as a code. */
export const codeFrom = (number: number): string => String(number % CODE_SPACE).padStart(CODE_DIGITS, PADDING)

const secretBytes = (secret: string): Buffer => {
  assertText({ secret })

  const isHex = HEX.test(secret) && secret.length % 2 === 0
  const encoding = isHex ? ENCODING.HEX : ENCODING.BASE64
  const bytes = isHex || BASE64.test(secret) ? Buffer.from(secret, encoding) : Buffer.alloc(0)

  assertValid(
    bytes.length >= KEY_BYTES,
    `\`secret\` must be at least ${KEY_BYTES} random bytes in hex or base64. Create one with: ${SECRET_COMMAND}`
  )

  return bytes
}

/**
 * Everything derived from the application's secret. The database holds none of it, so a leaked file alone reveals no
 * code, no usable challenge id and no phone number beyond its last four digits.
 */
export class Keys {
  readonly #root: Buffer
  readonly #keys = new Map<KeyName, Buffer>()

  constructor(secret: string) {
    this.#root = secretBytes(secret)
  }

  #key(name: KeyName): Buffer {
    return cached(this.#keys, name, () => Buffer.from(hkdfSync(SHA256, this.#root, KEY_NAMESPACE, name, KEY_BYTES)))
  }

  #digest(name: KeyName, value: string): Buffer {
    return createHmac(SHA256, this.#key(name)).update(value).digest()
  }

  mac(name: Digest, value: string): Buffer {
    return this.#digest(name, value)
  }

  /** What a full number is found by, whichever way it is spelled. */
  phoneMac(to: string): Buffer {
    return this.mac(DIGEST.PHONE, withoutOldPrefix(fullPhoneOf(to, RECIPIENT)))
  }

  /** The credential the caller holds. Derived, so an idempotent replay can return it without it being stored. */
  token(rowId: string): string {
    return this.#digest(DERIVED.TOKEN, rowId).toString(ENCODING.BASE64URL)
  }

  /** The same code for every send of one verification. */
  code(rowId: string): string {
    for (let round = 0; ; round += 1) {
      const draw = this.#digest(DERIVED.CODE, `${rowId}${KEY_SEPARATOR}${round}`).readUInt32BE(0)

      if (draw < FAIR_LIMIT) return codeFrom(draw)
    }
  }

  isCode(rowId: string, code: string): boolean {
    return sameText(code, this.code(rowId))
  }

  seal(rowId: string, phone: string): Buffer {
    const nonce = randomBytes(NONCE_BYTES)
    const cipher = createCipheriv(CIPHER, this.#key(DERIVED.PHONE_BOX), nonce).setAAD(Buffer.from(rowId))
    const sealed = Buffer.concat([cipher.update(phone, ENCODING.UTF8), cipher.final()])

    return Buffer.concat([nonce, cipher.getAuthTag(), sealed])
  }

  open(rowId: string, box: Uint8Array): string {
    const nonce = box.subarray(0, NONCE_BYTES)
    const tag = box.subarray(NONCE_BYTES, SEALED_OFFSET)

    const decipher = createDecipheriv(CIPHER, this.#key(DERIVED.PHONE_BOX), nonce, {
      authTagLength: TAG_BYTES
    })
      .setAAD(Buffer.from(rowId))
      .setAuthTag(tag)

    return Buffer.concat([decipher.update(box.subarray(SEALED_OFFSET)), decipher.final()]).toString(ENCODING.UTF8)
  }
}

export const isCodeShaped = (code: string): boolean => CODE.test(code)
