import { LAST_DIGITS, LIFETIME_MS, MAX_MISSES, MAX_REF_LENGTH } from '../options/policy.ts'
import { ARRIVAL, DISPATCH_KIND, PREVENTED_REASONS, RECEIPT_STATUS } from '../shared/constants.ts'

export const SCHEMA_VERSION = 1

/** Columns and aliases the code reads by name. */
export const COLUMN = {
  ACCEPTED: 'accepted',
  ARRIVAL: 'arrival',
  AT: 'at',
  ATTEMPTED: 'attempted',
  CANCELLED: 'cancelled',
  CANCELLED_AT: 'cancelled_at',
  CHOSEN_LANGUAGE: 'chosen_language',
  CLIENT_MAC: 'client_mac',
  CODE: 'code',
  CREATED: 'created',
  DELETED_ACCEPTED_AT: 'deleted_accepted_at',
  DELETED_WORKED_AT: 'deleted_worked_at',
  DELIVERED: 'delivered',
  DETAILS: 'details',
  DISPATCH_ID: 'dispatch_id',
  ERROR: 'error',
  EXPIRES: 'expires',
  FAILED: 'failed',
  FOR_SURE: 'for_sure',
  HIDDEN_NUMBER: 'hidden_number',
  HOUR: 'hour',
  ID: 'id',
  KEY_CHECK: 'key_check',
  KIND: 'kind',
  LANGUAGE: 'language',
  LAST4: 'last4',
  LAST_ACCEPTED_AT: 'last_accepted_at',
  LAST_WEBHOOK_AT: 'last_webhook_at',
  LAST_WORKED_AT: 'last_worked_at',
  MISSES: 'misses',
  NAME: 'name',
  NETWORK_MAC: 'network_mac',
  NOTIFIED_AT: 'notified_at',
  OTHER_NUMBER: 'other_number',
  OVERRIDES: 'overrides',
  OVERRIDES_AT: 'overrides_at',
  PHONE_BOX: 'phone_box',
  PHONE_MAC: 'phone_mac',
  PURPOSE: 'purpose',
  REASON: 'reason',
  RECEIPTS: 'receipts',
  RECEIVED: 'received',
  REF: 'ref',
  REFUSAL: 'refusal',
  REJECTED: 'rejected',
  REPORTED: 'reported',
  REPORTED_AT: 'reported_at',
  RESERVED: 'reserved',
  RESULT: 'result',
  ROW_ID: 'row_id',
  STARTED: 'started',
  STATE: 'state',
  TEMPLATE: 'template',
  TIMES: 'times',
  TOOK: 'took',
  UNKNOWN: 'unknown',
  VERIFIED: 'verified',
  VERIFIED_AT: 'verified_at',
  WAMID_MAC: 'wamid_mac',
  WITHHELD: 'withheld',
  WORKED_AT: 'worked_at'
} as const

/** Constants as an SQL list. In a CHECK it makes the database refuse what the code does not know. */
export const sqlList = (values: readonly string[]): string => values.map(value => `'${value}'`).join(', ')

/** Numbers proven by a message of the visitor. */
const INBOUND = `
CREATE TABLE inbound (
  row_id TEXT PRIMARY KEY,
  token_mac BLOB NOT NULL UNIQUE,
  text_mac BLOB NOT NULL,
  phone_mac BLOB NOT NULL,
  phone_box BLOB,
  purpose TEXT NOT NULL,
  ref TEXT CHECK (length(ref) BETWEEN 1 AND ${MAX_REF_LENGTH}),
  network_mac BLOB,
  created INTEGER NOT NULL,
  expires INTEGER NOT NULL CHECK (expires = created + ${LIFETIME_MS}),
  arrival TEXT CHECK (arrival IN (${sqlList(Object.values(ARRIVAL))})),
  verified_at INTEGER CHECK (verified_at IS NULL OR (verified_at < expires AND arrival IS '${ARRIVAL.MATCHED}')),
  cancelled_at INTEGER CHECK (cancelled_at IS NULL OR verified_at IS NULL),
  CHECK (phone_box IS NULL OR (verified_at IS NULL AND cancelled_at IS NULL))
) STRICT;
CREATE INDEX inbound_history ON inbound (created);
CREATE INDEX inbound_phone ON inbound (phone_mac);
CREATE INDEX inbound_ref ON inbound (ref) WHERE ref IS NOT NULL;
CREATE INDEX inbound_network ON inbound (network_mac, created) WHERE network_mac IS NOT NULL;
CREATE UNIQUE INDEX inbound_text ON inbound (text_mac) WHERE phone_box IS NOT NULL;
CREATE INDEX inbound_open ON inbound (expires) WHERE phone_box IS NOT NULL;
`

export const SCHEMA = `
CREATE TABLE config (
  singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
  sender TEXT NOT NULL,
  key_check BLOB NOT NULL,
  last_webhook_at INTEGER,
  deleted_accepted_at INTEGER,
  failed_at INTEGER,
  failed_code TEXT,
  failed_for_sure INTEGER CHECK (failed_for_sure IN (0, 1)),
  deleted_worked_at INTEGER,
  proven_at INTEGER,
  overrides TEXT,
  overrides_at INTEGER
) STRICT;

CREATE TABLE verification (
  row_id TEXT PRIMARY KEY,
  token_mac BLOB NOT NULL UNIQUE,
  phone_mac BLOB NOT NULL,
  phone_box BLOB,
  last4 TEXT NOT NULL CHECK (length(last4) = ${LAST_DIGITS}),
  purpose TEXT NOT NULL,
  ref TEXT CHECK (length(ref) BETWEEN 1 AND ${MAX_REF_LENGTH}),
  template TEXT NOT NULL,
  language TEXT NOT NULL,
  chosen_language TEXT,
  created INTEGER NOT NULL,
  expires INTEGER NOT NULL CHECK (expires = created + ${LIFETIME_MS}),
  misses INTEGER NOT NULL DEFAULT 0 CHECK (misses BETWEEN 0 AND ${MAX_MISSES}),
  verified_at INTEGER CHECK (verified_at IS NULL OR (verified_at < expires AND misses < ${MAX_MISSES})),
  reported_at INTEGER,
  cancelled_at INTEGER CHECK (cancelled_at IS NULL OR verified_at IS NULL),
  CHECK (
    phone_box IS NULL
    OR (verified_at IS NULL AND reported_at IS NULL AND cancelled_at IS NULL AND misses < ${MAX_MISSES})
  )
) STRICT;
CREATE INDEX verification_phone ON verification (phone_mac, created);
CREATE INDEX verification_history ON verification (created, row_id);
CREATE INDEX verification_ref ON verification (ref, created) WHERE ref IS NOT NULL;
CREATE INDEX verification_last4 ON verification (last4, created);
CREATE INDEX verification_open ON verification (expires) WHERE phone_box IS NOT NULL;

CREATE TABLE dispatch (
  id TEXT PRIMARY KEY,
  vid TEXT REFERENCES verification (row_id),
  kind TEXT NOT NULL CHECK (kind IN (${sqlList(Object.values(DISPATCH_KIND))})),
  request_mac BLOB UNIQUE,
  client_mac BLOB,
  network_mac BLOB,
  reserved INTEGER NOT NULL,
  wamid_mac BLOB UNIQUE,
  accepted INTEGER,
  refusal TEXT,
  reported_at INTEGER,
  settled_at INTEGER,
  doubt TEXT,
  proven INTEGER NOT NULL DEFAULT 0 CHECK (proven IN (0, 1)),
  -- A webhook can tell of a message long after it left, so only an answer of Meta proves a later moment than that.
  worked_at INTEGER AS (CASE
    WHEN wamid_mac IS NULL THEN NULL
    WHEN settled_at IS NOT NULL AND doubt IS NULL THEN accepted
    ELSE reserved END),
  template TEXT,
  language TEXT,
  CHECK ((wamid_mac IS NULL) = (accepted IS NULL)),
  CHECK (wamid_mac IS NULL OR refusal IS NULL)
) STRICT;
CREATE INDEX dispatch_verification ON dispatch (vid, reserved);
CREATE INDEX dispatch_history ON dispatch (reserved);
CREATE INDEX dispatch_accepted ON dispatch (accepted) WHERE accepted IS NOT NULL;
CREATE INDEX dispatch_worked ON dispatch (worked_at) WHERE worked_at IS NOT NULL;
CREATE INDEX dispatch_failed ON dispatch (settled_at) WHERE settled_at IS NOT NULL AND wamid_mac IS NULL;
CREATE INDEX dispatch_network ON dispatch (network_mac, reserved) WHERE network_mac IS NOT NULL;

CREATE TABLE receipt (
  wamid_mac BLOB NOT NULL,
  status TEXT NOT NULL CHECK (status IN (${sqlList(Object.values(RECEIPT_STATUS))})),
  received INTEGER NOT NULL,
  error TEXT,
  matched INTEGER NOT NULL CHECK (matched IN (0, 1)),
  PRIMARY KEY (wamid_mac, status)
) STRICT;
CREATE INDEX receipt_unmatched ON receipt (received) WHERE matched = 0;

CREATE TABLE abuse_report (
  wamid_mac BLOB PRIMARY KEY,
  received INTEGER NOT NULL
) STRICT;
CREATE INDEX abuse_report_received ON abuse_report (received);

CREATE TABLE daily_usage (
  utc_day TEXT PRIMARY KEY,
  reserved INTEGER NOT NULL CHECK (reserved >= 0)
) STRICT;

CREATE TABLE prevented (
  minute INTEGER NOT NULL,
  reason TEXT NOT NULL CHECK (reason IN (${sqlList(PREVENTED_REASONS)})),
  times INTEGER NOT NULL CHECK (times > 0),
  PRIMARY KEY (minute, reason)
) STRICT;

CREATE TABLE problem (
  dedup_key TEXT PRIMARY KEY,
  notified_at INTEGER NOT NULL
) STRICT;

CREATE TABLE sighting (
  dedup_key TEXT NOT NULL,
  source TEXT NOT NULL,
  seen INTEGER NOT NULL,
  details TEXT NOT NULL,
  PRIMARY KEY (dedup_key, source)
) STRICT;
CREATE INDEX sighting_source ON sighting (source);
CREATE INDEX sighting_seen ON sighting (seen);
${INBOUND}`
