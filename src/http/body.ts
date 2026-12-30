/** The bytes of a body, or `null` past the limit, without buffering what is over it. */
export const bytesUpTo = async (limit: number, body: AsyncIterable<Uint8Array>): Promise<Buffer | null> => {
  const chunks: Uint8Array[] = []
  let size = 0

  for await (const chunk of body) {
    size += chunk.byteLength

    if (size > limit) return null

    chunks.push(chunk)
  }

  return Buffer.concat(chunks)
}

/** The same for a request, which may have no body. */
export const bodyUpTo = (limit: number, { body }: Request): Promise<Buffer | null> =>
  body === null ? Promise.resolve(Buffer.alloc(0)) : bytesUpTo(limit, body as ReadableStream<Uint8Array>)
