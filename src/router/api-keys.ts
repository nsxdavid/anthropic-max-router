/**
 * API keys issued to single clients. Only a hash of each key is kept, so the
 * file never holds anything that could authenticate a request on its own. The
 * records are kept in memory, keyed by the hash, and persisted to
 * .router-keys.json after every change.
 */

import fs from 'fs/promises';
import { existsSync, readFileSync } from 'fs';
import crypto from 'crypto';
import { logger } from './logger.js';

// A relative path on purpose: this resolves against the working directory,
// exactly like .router-stats.json in stats.ts, which is /data in the Docker
// image.
const KEYS_FILE = '.router-keys.json';

const BASE58_ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const BASE58_ALPHABET_SIZE = BASE58_ALPHABET.length;
// The last byte value below the largest multiple of the alphabet size that
// fits in a byte. Only values up to it are used, so that each character of
// the alphabet is drawn by the same number of byte values.
const LARGEST_USABLE_BYTE = Math.floor(256 / BASE58_ALPHABET_SIZE) * BASE58_ALPHABET_SIZE - 1;

// Twenty base58 characters carry about 117 bits (20 × log2(58)), which is far
// beyond anything that could be guessed. The key has no prefix and no colon,
// so it can never be mistaken for the "name:<ROUTER_API_KEY>" format that
// requireRouterApiKey splits at the first colon.
const KEY_LENGTH = 20;

export interface IssuedApiKey {
  /** Random identifier, used to revoke a key without knowing it. */
  id: string;
  /** The name the client's usage is recorded under. */
  clientName: string;
  /** SHA-256 hex digest of the plain key. The plain key is never stored. */
  keyHash: string;
  /** When the key was issued, as an ISO timestamp. */
  issuedAt: string;
  /** When a request last presented the key, as an ISO timestamp; null until then. */
  lastUsedAt: string | null;
}

/** The plain key of a key just issued. It is shown once and cannot be recovered later. */
export interface NewApiKey {
  record: IssuedApiKey;
  key: string;
}

/** Key hash -> record. */
type KeyStore = Map<string, IssuedApiKey>;

function hashKey(key: string): string {
  return crypto.createHash('sha256').update(key).digest('hex');
}

function loadKeyStore(): KeyStore {
  const store: KeyStore = new Map();
  if (!existsSync(KEYS_FILE)) {
    return store;
  }
  const parsed = JSON.parse(readFileSync(KEYS_FILE, 'utf-8')) as IssuedApiKey[];
  for (const record of parsed) {
    store.set(record.keyHash, record);
  }
  return store;
}

const keyStore: KeyStore = loadKeyStore();

async function saveKeyStore(): Promise<void> {
  // Write then rename, like saveStats in stats.ts, so a reader never sees a
  // half-written file. A single temporary name is enough because all writes
  // go through one queue.
  const temporaryFile = `${KEYS_FILE}.${process.pid}.tmp`;
  await fs.writeFile(temporaryFile, JSON.stringify([...keyStore.values()], null, 2), 'utf-8');
  await fs.rename(temporaryFile, KEYS_FILE);
}

// Every write is chained onto the previous one. Without the chain, two
// concurrent requests would each start a write-to-temp-then-rename and the
// second rename could land first, leaving the file with the older records.
let pendingWrite: Promise<void> = Promise.resolve();

/**
 * Writes the store to disk once every earlier write has finished. The caller
 * has already changed the in-memory store, so what is written is the state at
 * the moment the write starts.
 */
function persist(): Promise<void> {
  const write = pendingWrite.then(saveKeyStore);
  // A failed write must not reject the chain itself: every later `.then` would
  // otherwise be skipped and nothing would ever be persisted again until a
  // restart.
  pendingWrite = write.catch(() => undefined);
  return write;
}

/**
 * Generates a fresh plain key: twenty characters drawn one by one from the
 * base58 alphabet. A random byte is 256 possible values and 256 is not a
 * multiple of 58, so taking a byte modulo 58 would make the first characters
 * of the alphabet slightly more likely than the last. Each byte is drawn
 * until it is one that is evenly usable, so every character is exactly as
 * likely as every other.
 */
function generateKey(): string {
  let key = '';
  while (key.length < KEY_LENGTH) {
    for (const byte of crypto.randomBytes(KEY_LENGTH)) {
      if (byte <= LARGEST_USABLE_BYTE) {
        key += BASE58_ALPHABET[byte % BASE58_ALPHABET_SIZE];
        if (key.length === KEY_LENGTH) {
          break;
        }
      }
    }
  }
  return key;
}

/**
 * Issues a new key for `clientName` and persists the new record. Resolves once
 * the file has been written. The name is trimmed, since a name typed into a
 * form often carries surrounding spaces, and a name with nothing but spaces is
 * refused: usage recorded under it would show up as a blank client on the
 * stats page. Two keys may carry the same name, so that a client can be given
 * a new key before its old one is revoked and its usage still adds up under
 * one name.
 *
 * When the write fails, the record is removed again before the error is
 * passed on. Left in the store, the key would be accepted until the next
 * restart and would be written to the file by the next successful write, even
 * though the person issuing it was told that it failed.
 */
export async function create(rawClientName: string): Promise<NewApiKey> {
  const clientName = rawClientName.trim();
  if (clientName === '') {
    throw new Error('The client name of an issued API key cannot be empty.');
  }
  const key = generateKey();
  const record: IssuedApiKey = {
    id: crypto.randomBytes(9).toString('base64url'),
    clientName,
    keyHash: hashKey(key),
    issuedAt: new Date().toISOString(),
    lastUsedAt: null,
  };
  keyStore.set(record.keyHash, record);
  try {
    await persist();
  } catch (error) {
    keyStore.delete(record.keyHash);
    throw error;
  }
  return { record: { ...record }, key };
}

/** The records of every key that has not been revoked, oldest first. */
export function list(): IssuedApiKey[] {
  const records = [...keyStore.values()].map((record) => ({ ...record }));
  return records.sort((a, b) => (a.issuedAt < b.issuedAt ? -1 : a.issuedAt > b.issuedAt ? 1 : 0));
}

/**
 * Deletes the record with the id `id` and persists the result, so that a
 * revoked key is refused from the moment the store no longer holds it.
 * Resolves once the file has been written.
 *
 * When the write fails, the record is put back before the error is passed
 * on. The key would otherwise be refused only until the next restart and
 * then work again, since the file still holds it, while the admin was told
 * that the revocation failed. The admin is asked to revoke again instead.
 */
export async function revoke(id: string): Promise<void> {
  const removed: [string, IssuedApiKey][] = [];
  for (const [keyHash, record] of keyStore) {
    if (record.id === id) {
      keyStore.delete(keyHash);
      removed.push([keyHash, record]);
    }
  }
  try {
    await persist();
  } catch (error) {
    for (const [keyHash, record] of removed) {
      keyStore.set(keyHash, record);
    }
    throw error;
  }
}

/**
 * Returns the client name recorded for the key `presentedKey`, or null when
 * no issued key matches it. The whole presented string is hashed and looked
 * up, so a key sent with a client-name prefix does not match: the prefix
 * belongs to the legacy format, where the client chooses its own name.
 *
 * A match sets the key's last used time to now. The file write that goes with
 * it is started here and not waited for: requireRouterApiKey runs it, and
 * Express 4 does not pass a rejected middleware promise to the error handler,
 * so a failed write there would crash the process instead of answering the
 * request. A failure is logged instead, once per write.
 */
export function lookup(presentedKey: string): string | null {
  const record = keyStore.get(hashKey(presentedKey));
  if (record === undefined) {
    return null;
  }
  record.lastUsedAt = new Date().toISOString();
  persist().catch((error: unknown) => {
    logger.error(
      'Failed to write the API key file .router-keys.json after recording key use:',
      error
    );
  });
  return record.clientName;
}
