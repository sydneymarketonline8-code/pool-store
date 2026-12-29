// Temporary public preview of the local shop through a Cloudflare quick tunnel (no account needed).
//
//   node tools/preview.mjs           start: prints a https://….trycloudflare.com link
//   node tools/preview.mjs stop      end the preview (the link stops working at once)
//   node tools/preview.mjs lhr       same, but through localhost.run (uses ssh) if Cloudflare's quick tunnels are down
//
// The local shop must already be running (node tools/serve.mjs 5173).
// The preview ends by itself when the laptop sleeps or hibernates, or when this window is closed.
// The admin pages are blocked in the preview, so nobody with the link can sign in or set a password.
// Needs cloudflared: https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/
import http from 'node:http';
import { spawn, execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const TARGET = Number(process.env.PREVIEW_TARGET_PORT || 5173);
const PORT = Number(process.env.PREVIEW_PORT || 5174);
const PIDS = join(tmpdir(), 'shop-preview.pids');
const killTree = pid => { try { process.platform === 'win32' ? execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' }) : process.kill(pid, 'SIGTERM'); } catch {} };

if (process.argv[2] === 'stop') {
  if (!existsSync(PIDS)) { console.log('No preview is running.'); process.exit(0); }
  for (const pid of readFileSync(PIDS, 'utf8').split(/\s+/).filter(Boolean)) killTree(Number(pid));
  rmSync(PIDS, { force: true });
  console.log('Preview stopped. The link no longer works.');
  process.exit(0);
}

const exe = [process.env.CLOUDFLARED, join(process.env.LOCALAPPDATA || '', 'cloudflared', 'cloudflared.exe'), 'cloudflared'].find(p => p && (p === 'cloudflared' || existsSync(p)));

// Check the shop is up before opening a tunnel to it.
await new Promise((ok, fail) => http.get({ host: '127.0.0.1', port: TARGET, path: '/' }, r => { r.resume(); ok(); })
  .on('error', () => fail(new Error(`The shop isn't running on port ${TARGET}. Start it first: node tools/serve.mjs ${TARGET}`))))
  .catch(e => { console.error(e.message); process.exit(1); });

// Small proxy in front of the shop: blocks the admin and tells search engines not to index the preview.
const BLOCK = /^\/(admin(\.html)?|admin\/.*)$/i;
const proxy = http.createServer((req, res) => {
  const path = (req.url || '/').split('?')[0];
  if (BLOCK.test(path)) { res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8', 'X-Robots-Tag': 'noindex' }); return res.end('The admin is not available in the preview.'); }
  const up = http.request({ host: '127.0.0.1', port: TARGET, method: req.method, path: req.url, headers: { ...req.headers, 'x-forwarded-proto': 'https' } }, r => {
    res.writeHead(r.statusCode, { ...r.headers, 'x-robots-tag': 'noindex, nofollow' });
    r.pipe(res);
  });
  up.on('error', () => { if (!res.headersSent) res.writeHead(502); res.end('The local shop is not responding.'); });
  req.pipe(up);
});
await new Promise(r => proxy.listen(PORT, '127.0.0.1', r));

const LHR = process.argv[2] === 'lhr';
const tunnel = LHR
  ? spawn('ssh', ['-T', '-o', 'StrictHostKeyChecking=accept-new', '-o', 'ServerAliveInterval=15', '-o', 'ServerAliveCountMax=2',
      '-o', 'ExitOnForwardFailure=yes', '-R', `80:127.0.0.1:${PORT}`, 'nokey@localhost.run', '--', '--output', 'json'], { windowsHide: true })
  : spawn(exe, ['tunnel', '--no-autoupdate', '--url', `http://127.0.0.1:${PORT}`], { windowsHide: true });
writeFileSync(PIDS, `${process.pid} ${tunnel.pid}`);

let ended = false;
function end(reason) {
  if (ended) return; ended = true;
  console.log(`\nPreview ended: ${reason}. The link no longer works.`);
  killTree(tunnel.pid); proxy.close(); rmSync(PIDS, { force: true });
  setTimeout(() => process.exit(0), 300);
}
let shown = '';
const onLog = d => {
  const m = String(d).match(LHR ? /https:\/\/[a-z0-9.-]+\.lhr\.life/ : /https:\/\/[a-z0-9-]+\.trycloudflare\.com/);
  if (m && m[0] !== shown) {
    console.log(shown ? `\nThe link changed. New preview link: ${m[0]}` : `Preview link: ${m[0]}\nStop it with: node tools/preview.mjs stop`);
    shown = m[0];
  }
};
tunnel.stdout.on('data', onLog); tunnel.stderr.on('data', onLog);
tunnel.on('exit', () => end('the tunnel closed'));
tunnel.on('error', e => { console.error(`Could not start cloudflared (${e.message}). Install it or set CLOUDFLARED to its path.`); end('cloudflared missing'); });

// Sleep check: timers don't run while the laptop sleeps, so a large jump in the clock means it slept.
let last = Date.now();
setInterval(() => { const now = Date.now(); if (now - last > 15000) end('the laptop went to sleep'); last = now; }, 2000);
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK']) process.on(sig, () => end('stopped'));
