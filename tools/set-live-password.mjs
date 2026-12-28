// Sets the first admin password on the live Railway server: node tools/set-live-password.mjs
// You type the password (hidden). It is sent to Railway as ADMIN_PASSWORD, the server saves
// its hash on the volume at start-up, and the variable is then deleted from Railway again.
process.noDeprecation = true; // hides Node's generic warning about shell: true (arguments here are fixed)
import { spawn } from 'node:child_process';
import { ask } from './prompt.mjs';
import { MIN_LENGTH } from './auth.mjs';

const SITE = process.env.SITE_URL || 'https://pool-store-ten.vercel.app';
const SERVICE = 'pool-store';
const session = () => fetch(`${SITE}/admin/api/session`, { headers: { 'X-Admin-Request': '1', Origin: SITE } }).then(r => r.json());
const railway = (args, input) => new Promise((res, rej) => {
  // shell: on Windows `railway` is often an npm .cmd wrapper, which spawn can't start directly. Args are fixed strings.
  const p = spawn('railway', args, { shell: process.platform === 'win32', stdio: [input === undefined ? 'ignore' : 'pipe', 'ignore', 'inherit'] });
  if (input !== undefined) p.stdin.end(input);
  p.on('error', rej); p.on('close', code => code === 0 ? res() : rej(new Error(`railway ${args[1]} failed (${code})`)));
});

if (!(await session()).setupRequired) {
  console.log(`An admin password is already set. To change it, sign in at ${SITE}/admin.html and use "Change password".`);
  process.exit(0);
}
console.log(`Set the admin password for ${SITE}/admin.html`);
const pw = await ask(`New password (at least ${MIN_LENGTH} characters): `);
if (pw.length < MIN_LENGTH) { console.error(`Too short. Use at least ${MIN_LENGTH} characters.`); process.exit(1); }
if (pw !== await ask('Type it again: ')) { console.error("The passwords don't match. Nothing was changed."); process.exit(1); }

console.log('Sending to Railway and redeploying (takes 1-3 minutes)...');
await railway(['variable', 'set', 'ADMIN_PASSWORD', '--stdin', '--service', SERVICE], pw);
let saved = false;
for (let i = 0; i < 60 && !saved; i++) {
  await new Promise(r => setTimeout(r, 10000));
  try { saved = !(await session()).setupRequired; } catch {}
  process.stdout.write('.');
}
console.log();
if (!saved) { console.error('The server has not picked it up yet. Check the deploy in Railway, then delete ADMIN_PASSWORD there by hand.'); process.exit(1); }
await railway(['variable', 'delete', 'ADMIN_PASSWORD', '--service', SERVICE]);
console.log(`Done. The password is saved (hashed) on the server and the ADMIN_PASSWORD variable is removed.\nSign in at ${SITE}/admin.html`);
