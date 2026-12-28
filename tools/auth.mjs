// Admin password storage and checking. The password itself is never stored:
// only a random salt and a scrypt hash, in .admin/credentials.json (never served).
import { scryptSync, randomBytes, timingSafeEqual } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';

export const CRED_DIR = '.admin';
export const CRED_FILE = join(CRED_DIR, 'credentials.json');
export const MIN_LENGTH = 10;
const PARAMS = { N: 16384, r: 8, p: 1, keylen: 64 };

export function hasPassword(root = '.') { return existsSync(join(root, CRED_FILE)); }

export function setPassword(password, root = '.') {
  if (typeof password !== 'string' || password.length < MIN_LENGTH) throw new Error(`Password must be at least ${MIN_LENGTH} characters`);
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, PARAMS.keylen, PARAMS);
  mkdirSync(join(root, CRED_DIR), { recursive: true });
  writeFileSync(join(root, CRED_FILE), JSON.stringify({
    algo: 'scrypt', ...PARAMS, salt: salt.toString('base64'), hash: hash.toString('base64'), updated: new Date().toISOString(),
  }, null, 2), { mode: 0o600 });
}

export function checkPassword(password, root = '.') {
  if (typeof password !== 'string' || !password || password.length > 1024) return false;
  let c;
  try { c = JSON.parse(readFileSync(join(root, CRED_FILE), 'utf8')); } catch { return false; }
  const expected = Buffer.from(c.hash, 'base64');
  const actual = scryptSync(password, Buffer.from(c.salt, 'base64'), expected.length, { N: c.N, r: c.r, p: c.p });
  return timingSafeEqual(actual, expected);
}
