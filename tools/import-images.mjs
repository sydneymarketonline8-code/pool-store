// Finds images on a product page and downloads chosen images, for the admin's
// "Images from product links" step. Only the signed-in admin can trigger this.
//
// The server fetches addresses the admin types in, so every connection is checked:
// only http(s), no private, loopback or link-local addresses (also after redirects
// and DNS lookups), size and time limits, and downloaded files must really be images.
import http from 'node:http';
import https from 'node:https';
import { lookup } from 'node:dns';
import { isIP } from 'node:net';
import zlib from 'node:zlib';

const MAX_PAGE = 4 * 1024 * 1024, MAX_IMAGE = 15 * 1024 * 1024, TIMEOUT = 15000, MAX_REDIRECTS = 5;
const STATUS_TEXT = {
  401: 'The site needs a login for this address', 403: 'The site refused (it may block automatic downloads)',
  404: 'Not found on the site (the link may be out of date)', 410: 'No longer on the site',
  429: 'The site is limiting requests. Wait a minute and try again', 503: 'The site is unavailable right now. Try again later',
};
const UA = 'Mozilla/5.0 (compatible; StoreImageImport/1.0)';

function privateIPv4(ip) {
  const [a, b] = ip.split('.').map(Number);
  return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 192 && b === 0) || (a === 198 && (b === 18 || b === 19));
}
export function isPrivateAddress(ip) {
  if (isIP(ip) === 4) return privateIPv4(ip);
  const v = ip.toLowerCase().replace(/^\[|\]$/g, '');
  const mapped = v.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return privateIPv4(mapped[1]);
  if (/^::ffff:/.test(v)) return true; // hex-form mapped addresses: refuse rather than decode
  return v === '::' || v === '::1' || /^f[cd]/.test(v) || /^fe[89ab]/.test(v) || /^ff/.test(v) || /^64:ff9b:/.test(v) || /^2002:/.test(v);
}

// Resolves the host and refuses to connect if any address is private.
function safeLookup(host, opts, cb) {
  lookup(host, { all: true }, (err, addrs) => {
    if (err) return cb(err);
    if (!addrs.length || addrs.some(a => isPrivateAddress(a.address))) return cb(Object.assign(new Error('That address points to a private network'), { code: 'EBLOCKED' }));
    if (opts && opts.all) return cb(null, addrs);
    cb(null, addrs[0].address, addrs[0].family);
  });
}

export function checkUrl(raw) {
  let u;
  try { u = new URL(String(raw).trim()); } catch { throw Object.assign(new Error('Not a valid web address'), { code: 400 }); }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw Object.assign(new Error('Only http and https addresses can be used'), { code: 400 });
  if (u.username || u.password) throw Object.assign(new Error('Addresses with a user name or password are not allowed'), { code: 400 });
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (isIP(host) && isPrivateAddress(host)) throw Object.assign(new Error('That address points to a private network'), { code: 400 });
  if (/^(localhost|.*\.localhost|.*\.local|.*\.internal)$/i.test(host)) throw Object.assign(new Error('That address points to a private network'), { code: 400 });
  return u;
}

function getOnce(u, maxBytes, accept) {
  return new Promise((resolve, reject) => {
    const mod = u.protocol === 'https:' ? https : http;
    const req = mod.get(u, { lookup: safeLookup, timeout: TIMEOUT, headers: { 'User-Agent': UA, Accept: accept, 'Accept-Encoding': 'gzip, deflate, br' } }, res => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) { res.resume(); return resolve({ redirect: new URL(res.headers.location, u) }); }
      if (res.statusCode !== 200) { res.resume(); return reject(Object.assign(new Error(STATUS_TEXT[res.statusCode] || `The site answered with error ${res.statusCode}`), { code: 502 })); }
      const enc = (res.headers['content-encoding'] || '').toLowerCase();
      const stream = enc === 'gzip' ? res.pipe(zlib.createGunzip()) : enc === 'deflate' ? res.pipe(zlib.createInflate()) : enc === 'br' ? res.pipe(zlib.createBrotliDecompress()) : res;
      const chunks = []; let size = 0;
      stream.on('data', c => { size += c.length; if (size > maxBytes) { req.destroy(); reject(Object.assign(new Error(`Larger than ${Math.round(maxBytes / 1048576)} MB`), { code: 413 })); } else chunks.push(c); });
      stream.on('end', () => resolve({ body: Buffer.concat(chunks), type: (res.headers['content-type'] || '').toLowerCase(), url: u }));
      stream.on('error', e => reject(Object.assign(new Error('Could not read the response: ' + e.message), { code: 502 })));
    });
    req.on('timeout', () => req.destroy(Object.assign(new Error('The site took too long to answer'), { code: 504 })));
    req.on('error', e => reject(e.code === 'EBLOCKED' ? Object.assign(e, { code: 400 }) : Object.assign(new Error(e.code === 504 ? e.message : `Could not connect (${e.code || e.message})`), { code: 502 })));
  });
}

async function safeGet(raw, maxBytes, accept) {
  let u = checkUrl(raw);
  for (let i = 0; i <= MAX_REDIRECTS; i++) {
    const r = await getOnce(u, maxBytes, accept);
    if (!r.redirect) return r;
    u = checkUrl(r.redirect.href);
  }
  throw Object.assign(new Error('Too many redirects'), { code: 502 });
}

// ---------- finding images on a page ----------
const decode = s => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0*39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#x2F;/gi, '/').replace(/&#0*47;/g, '/');
const attr = (tag, name) => { const m = tag.match(new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i')); return m ? decode(m[2] ?? m[3] ?? m[4] ?? '') : ''; };
const SKIP = /(^data:|\.svg(\?|$)|logo|icon|sprite|placeholder|spinner|loader|blank\.|pixel|tracking|avatar|badge|flag|payment|emoji|gravatar|facebook\.com\/tr)/i;
const IMG_EXT = /\.(jpe?g|png|webp|gif)(\?|#|$)/i;

function largestFromSrcset(srcset) {
  let best = '', bestW = -1;
  for (const part of srcset.split(',')) {
    const [u, d = ''] = part.trim().split(/\s+/);
    const w = parseFloat(d) * (d.endsWith('x') ? 1000 : 1) || 0;
    if (u && w >= bestW) { best = u; bestW = w; }
  }
  return best;
}
function jsonLdImages(node, out) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) return node.forEach(n => jsonLdImages(n, out));
  const t = [].concat(node['@type'] || []).join(' ');
  if (/Product|ImageObject/i.test(t) || node.image) {
    for (const im of [].concat(node.image || [])) out.push(typeof im === 'string' ? im : im && (im.contentUrl || im.url));
    if (/ImageObject/i.test(t)) out.push(node.contentUrl || node.url);
  }
  for (const k of ['@graph', 'mainEntity', 'itemListElement', 'offers', 'hasVariant']) jsonLdImages(node[k], out);
}

export function extractImages(html, pageUrl) {
  const found = []; // [url, priority] lower = better
  const add = (u, pr) => { if (u && typeof u === 'string') found.push([u.trim(), pr]); };
  for (const tag of html.match(/<meta\b[^>]*>/gi) || []) {
    const key = (attr(tag, 'property') || attr(tag, 'name')).toLowerCase();
    if (/^(og:image(:secure_url|:url)?|twitter:image(:src)?)$/.test(key)) add(attr(tag, 'content'), 1);
  }
  for (const tag of html.match(/<link\b[^>]*>/gi) || []) if (/image_src/i.test(attr(tag, 'rel'))) add(attr(tag, 'href'), 1);
  for (const m of html.matchAll(/<script\b[^>]*type\s*=\s*["']?application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try { const out = []; jsonLdImages(JSON.parse(m[1].trim()), out); out.forEach(u => add(u, 0)); } catch { /* ignore broken JSON-LD */ }
  }
  // Full-size links around gallery images (WooCommerce, Shopify and most galleries link to the large file).
  for (const tag of html.match(/<a\b[^>]*>/gi) || []) { const h = attr(tag, 'href'); if (IMG_EXT.test(h)) add(h, 2); }
  for (const tag of html.match(/<img\b[^>]*>/gi) || []) {
    for (const a of ['data-large_image', 'data-zoom-image', 'data-full', 'data-src-large']) add(attr(tag, a), 2);
    const ss = attr(tag, 'data-srcset') || attr(tag, 'srcset');
    add(ss ? largestFromSrcset(ss) : '', 3);
    add(attr(tag, 'data-src') || attr(tag, 'data-lazy-src') || attr(tag, 'src'), 4);
  }
  for (const tag of html.match(/<source\b[^>]*>/gi) || []) { const ss = attr(tag, 'srcset'); if (ss) add(largestFromSrcset(ss), 3); }

  const seen = new Map();
  for (const [raw, pr] of found) {
    let u;
    try { u = new URL(raw.startsWith('//') ? pageUrl.protocol + raw : raw, pageUrl); } catch { continue; }
    if (u.protocol !== 'http:' && u.protocol !== 'https:') continue;
    u.hash = '';
    const href = u.href;
    if (SKIP.test(href)) continue;
    if (!seen.has(href) || seen.get(href) > pr) seen.set(href, pr);
  }
  // Drop resized copies (e.g. photo-300x300.jpg) when the original is also listed.
  const all = [...seen.keys()];
  const sizedOf = h => h.replace(/-\d{2,4}x\d{2,4}(?=\.(jpe?g|png|webp|gif)(\?|$))/i, '');
  const list = [...seen.entries()].filter(([h]) => sizedOf(h) === h || !all.includes(sizedOf(h)));
  return list.sort((a, b) => a[1] - b[1]).map(([h]) => h).slice(0, 40);
}

export async function findImages(url) {
  const r = await safeGet(url, MAX_PAGE, 'text/html,application/xhtml+xml,image/*;q=0.8,*/*;q=0.5');
  if (r.type.startsWith('image/')) return { title: '', images: [r.url.href] };
  if (!/html|xml/.test(r.type) && r.type) throw Object.assign(new Error(`Not a web page (${r.type.split(';')[0]})`), { code: 400 });
  const html = r.body.toString('utf8');
  const t = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  return { title: t ? decode(t[1]).replace(/\s+/g, ' ').trim().slice(0, 200) : '', images: extractImages(html, r.url) };
}

// ---------- downloading one image ----------
export function imageType(b) {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'png';
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38) return 'gif';
  if (b.slice(0, 4).toString() === 'RIFF' && b.slice(8, 12).toString() === 'WEBP') return 'webp';
  return null;
}
export async function downloadImage(url) {
  const r = await safeGet(url, MAX_IMAGE, 'image/jpeg,image/png,image/webp,image/gif;q=0.9,*/*;q=0.1');
  const ext = imageType(r.body);
  if (!ext) throw Object.assign(new Error('Not a JPEG, PNG, WebP or GIF image'), { code: 400 });
  return { buf: r.body, ext };
}
