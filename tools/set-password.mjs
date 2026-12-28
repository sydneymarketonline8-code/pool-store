// Sets or changes the admin password: node tools/set-password.mjs
// Typing is hidden in a terminal. You can also pipe it in: echo "pass" | node tools/set-password.mjs
import { join, resolve } from 'node:path';
import { ask } from './prompt.mjs';
import { setPassword, hasPassword, MIN_LENGTH, CRED_FILE } from './auth.mjs';
// On a host, STORAGE_DIR points at the persistent disk (same as for the server).
const STORE_DIR = resolve(process.env.STORAGE_DIR || '.');

console.log(hasPassword(STORE_DIR) ? 'Changing the admin password.' : 'Setting the admin password.');
const pw = await ask(`New password (at least ${MIN_LENGTH} characters): `);
if (pw.length < MIN_LENGTH) { console.error(`Too short. Use at least ${MIN_LENGTH} characters.`); process.exit(1); }
const again = process.stdin.isTTY ? await ask('Type it again: ') : pw;
if (pw !== again) { console.error("The passwords don't match. Nothing was changed."); process.exit(1); }
setPassword(pw, STORE_DIR);
console.log(`Saved (hashed) to ${join(STORE_DIR, CRED_FILE)}. Restart the server if it's running, so existing sessions end.`);
process.exit(0);
