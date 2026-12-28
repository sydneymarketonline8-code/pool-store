// Server for the store, its admin page and Stripe checkout.
//
//   Local:  node tools/serve.mjs [port]           -> http://127.0.0.1:5173
//   Hosted: set the environment variables below and run: node tools/serve.mjs
//
// Environment variables (all optional locally):
//   PORT                   Port to listen on (default 5173, or the first argument)
//   HOST                   Interface to listen on (default 127.0.0.1; use 0.0.0.0 on a host)
//   PUBLIC_URL             The store's public address, e.g. https://shop.example.com (required on a host)
//   STORAGE_DIR            Persistent folder for the catalogue, images, orders and admin password
//                          (default: this project folder). On a host, point it at the persistent disk.
//   PROXY_HOPS             Proxies in front that append to X-Forwarded-For (1 = Railway/Render, 2 = Vercel->Railway)
//   ADMIN_PASSWORD         Sets the first admin password if none exists yet (remove after first sign-in)
//   EXTRA_HOSTS            Extra accepted host names, comma-separated
//   STRIPE_SECRET_KEY      sk_test_... while testing, sk_live_... when you go live
//   STRIPE_WEBHOOK_SECRET  whsec_... from the Stripe webhook endpoint (needed to record orders)
//   STRIPE_SHIPPING_RATES  Comma-separated Stripe shipping rate IDs (shr_...) offered at checkout
//   STRIPE_AUTOMATIC_TAX=1 Let Stripe Tax calculate VAT (Stripe Tax must be set up in your account)
import { createServer } from 'node:http';
import { readFile, writeFile, mkdir, readdir, copyFile, stat, cp } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { extname, join, resolve, sep } from 'node:path';
import { buildCatalogue, writeCatalogue } from './build-data.mjs';
import { hasPassword, checkPassword, setPassword, MIN_LENGTH } from './auth.mjs';
import { EU_COUNTRIES, stripeConfig, stripeMode, createCheckoutSession, getSession as getStripeSession, verifyWebhook } from './stripe.mjs';
import { findImages, downloadImage } from './import-images.mjs';
import { loadSiteConfig, renderPage, robotsTxt, sitemapXml } from './seo.mjs';

const root = resolve(process.cwd());
const STORE = resolve(process.env.STORAGE_DIR || root);
const port = +(process.argv[2] || process.env.PORT) || 5173;
const HOST = process.env.HOST || '127.0.0.1';
const PUBLIC_URL = (process.env.PUBLIC_URL || '').replace(/\/+$/, '');
// Number of proxies in front of this server that append to X-Forwarded-For:
// 1 for Railway or Render alone, 2 when Vercel forwards to Railway. 0 = use the socket address.
const PROXY_HOPS = Number(process.env.PROXY_HOPS ?? (process.env.TRUST_PROXY === '1' ? 1 : 0));
const HTTPS = PUBLIC_URL.startsWith('https://');
const CSV = join(STORE, 'data', 'products.csv');
const BACKUPS = join(STORE, 'data', 'backups');
const ORDERS = join(STORE, 'data', 'orders.json');
const REVIEWS = join(STORE, 'data', 'reviews.json');
const IMAGES = join(STORE, 'images');
const CATALOGUE_JS = join(STORE, 'js', 'catalogue.js');
const MAX_CSV = 5 * 1024 * 1024, MAX_IMAGE = 15 * 1024 * 1024;
const types = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript',
  '.json': 'application/json', '.csv': 'text/csv; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.ico': 'image/x-icon',
  '.webm': 'video/webm', '.mp4': 'video/mp4',
};
const IMAGE_NAME = /^[a-z0-9][a-z0-9._-]{0,120}\.(jpe?g|png|webp|gif)$/i;
const BACKUP_NAME = /^products-[\dT-]+\.csv$/;
// First bytes of each allowed image format, so a renamed non-image is refused.
const MAGIC = [[0xff, 0xd8, 0xff], [0x89, 0x50, 0x4e, 0x47], [0x47, 0x49, 0x46, 0x38], [0x52, 0x49, 0x46, 0x46]];
const isImage = b => MAGIC.some(m => m.every((v, i) => b[i] === v)) && (b[0] !== 0x52 || b.slice(8, 12).toString() === 'WEBP');
// Paths the public site never serves: credentials, server code, backups, orders, the raw CSV.
const PRIVATE = [/(^|\/)\./, /^\/tools(\/|$)/, /^\/data(\/|$)/, /^\/node_modules(\/|$)/, /^\/README/i, /^\/package/i];

// ---------- catalogue (kept in memory for checkout prices) ----------
let catalogue = { products: [], categories: [] };
async function initStorage() {
  await mkdir(join(STORE, 'data'), { recursive: true });
  if (STORE !== root) { // first run on a fresh disk: seed it from the project
    if (!existsSync(CSV) && existsSync(join(root, 'data', 'products.csv'))) await copyFile(join(root, 'data', 'products.csv'), CSV);
    if (!existsSync(IMAGES) && existsSync(join(root, 'images'))) await cp(join(root, 'images'), IMAGES, { recursive: true });
  }
  if (existsSync(CSV)) { catalogue = buildCatalogue(readFileSync(CSV, 'utf8'), STORE); writeCatalogue(catalogue, CATALOGUE_JS); }
  // First-time admin password from the host's settings (only used while no password is stored yet).
  if (!hasPassword(STORE) && process.env.ADMIN_PASSWORD) {
    if (process.env.ADMIN_PASSWORD.length >= MIN_LENGTH) { setPassword(process.env.ADMIN_PASSWORD, STORE); console.log('Admin password set from ADMIN_PASSWORD. You can now remove that variable.'); }
    else console.log(`ADMIN_PASSWORD ignored: it must be at least ${MIN_LENGTH} characters.`);
  }
}
const site = loadSiteConfig(root);
const TEMPLATE = readFileSync(join(root, 'index.html'), 'utf8');
const bySlug = slug => catalogue.products.find(p => p.slug === slug);

// ---------- orders ----------
let ordersQueue = Promise.resolve();
async function readOrders() { try { return JSON.parse(await readFile(ORDERS, 'utf8')); } catch { return []; } }
function saveOrder(order) { // serialised so two webhooks can't overwrite each other
  ordersQueue = ordersQueue.then(async () => {
    const list = await readOrders();
    const i = list.findIndex(o => o.id === order.id);
    if (i >= 0) list[i] = { ...list[i], ...order }; else list.unshift(order);
    await writeFile(ORDERS, JSON.stringify(list, null, 1));
  }).catch(e => console.error('Could not save order', order.id, e.message));
  return ordersQueue;
}
function orderFromSession(s) {
  return {
    id: s.id, created: new Date(s.created * 1000).toISOString(), mode: s.livemode ? 'live' : 'test',
    status: s.payment_status, total: s.amount_total, currency: s.currency,
    subtotal: s.amount_subtotal, shipping: s.shipping_cost?.amount_total ?? null, tax: s.total_details?.amount_tax ?? null,
    customer: { name: s.customer_details?.name || '', email: s.customer_details?.email || '', phone: s.customer_details?.phone || '' },
    shippingAddress: s.shipping_details?.address || s.collected_information?.shipping_details?.address || null,
    shippingName: s.shipping_details?.name || s.collected_information?.shipping_details?.name || '',
    items: (s.line_items?.data || []).map(l => ({ name: l.description, quantity: l.quantity, amount: l.amount_total })),
    paymentIntent: typeof s.payment_intent === 'string' ? s.payment_intent : s.payment_intent?.id || '',
  };
}

// ---------- reviews ----------
// Customers send reviews from /review; nothing is shown until the admin approves it.
// Each review is checked against the orders by email (and order reference, if given).
let reviewsQueue = Promise.resolve();
async function readReviews() { try { return JSON.parse(await readFile(REVIEWS, 'utf8')); } catch { return []; } }
function updateReviews(fn) { // serialised, like orders
  const run = reviewsQueue.then(async () => {
    const list = await readReviews();
    const out = await fn(list);
    await mkdir(join(STORE, 'data'), { recursive: true });
    await writeFile(REVIEWS, JSON.stringify(list, null, 1));
    return out;
  });
  reviewsQueue = run.catch(e => console.error('Could not save reviews', e.message));
  return run;
}
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const clean = (v, max) => typeof v === 'string' ? v.replace(/\r\n?/g, '\n').replace(/[^\S\n]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, max) : '';
const oneLine = (v, max) => clean(v, max).replace(/\s+/g, ' ');
function reviewFields(b) {
  const country = String(b.country || '').toUpperCase();
  const r = { name: oneLine(b.name, 60), country: EU_COUNTRIES.includes(country) ? country : '', rating: Number(b.rating),
    text: clean(b.text, 2000), lang: site.langs.includes(b.lang) ? b.lang : 'en' };
  const bad = [];
  if (r.name.length < 2) bad.push('name');
  if (!Number.isInteger(r.rating) || r.rating < 1 || r.rating > 5) bad.push('rating');
  if (r.text.length < 10) bad.push('text');
  return { r, bad };
}
// Which order (if any) belongs to this email: the given reference first, then a paid order, then any other.
async function matchOrder(email, ref) {
  if (!email) return null;
  const mine = (await readOrders()).filter(o => (o.customer?.email || '').toLowerCase() === email && o.status !== 'cancelled');
  const R = ref.toUpperCase();
  return (R && mine.find(o => String(o.ref || '').toUpperCase() === R || String(o.id).toUpperCase() === R)) || mine.find(o => o.status === 'paid') || mine[0] || null;
}
const orderCheck = o => o ? { orderId: o.ref || o.id, orderStatus: o.status, verified: o.status === 'paid' } : { orderId: '', orderStatus: '', verified: false };
const publicReview = r => ({ id: r.id, name: r.name, country: r.country, rating: r.rating, text: r.text, lang: r.lang, date: (r.date || r.created).slice(0, 7) });
const newReviewId = () => 'rv_' + randomBytes(6).toString('hex');

// ---------- sessions & login limits ----------
const COOKIE = 'ps_admin';
const IDLE_MS = 2 * 60 * 60 * 1000, MAX_MS = 12 * 60 * 60 * 1000;
const sessions = new Map(); // token -> { created, seen }
const failures = new Map(); // ip -> { count, until, last }
function newSession() { const t = randomBytes(32).toString('base64url'); sessions.set(t, { created: Date.now(), seen: Date.now() }); return t; }
function getSession(req) {
  const m = (req.headers.cookie || '').match(new RegExp(`(?:^|;\\s*)${COOKIE}=([\\w-]+)`));
  const s = m && sessions.get(m[1]); if (!s) return null;
  const now = Date.now();
  if (now - s.seen > IDLE_MS || now - s.created > MAX_MS) { sessions.delete(m[1]); return null; }
  s.seen = now; return m[1];
}
const cookie = (token, maxAge) => `${COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAge}${HTTPS ? '; Secure' : ''}`;
function lockedFor(ip) { const f = failures.get(ip); return f && f.until > Date.now() ? Math.ceil((f.until - Date.now()) / 1000) : 0; }
function recordFailure(ip) {
  let f = failures.get(ip);
  if (!f || Date.now() - f.last > 15 * 60 * 1000) f = { count: 0, until: 0 }; // forget after 15 quiet minutes
  f.count++; f.last = Date.now();
  // 5 free attempts, then a lock that doubles each time: 30 s, 60 s, 2 min … up to 15 min.
  if (f.count >= 5) f.until = Date.now() + Math.min(15 * 60, 30 * 2 ** (f.count - 5)) * 1000;
  failures.set(ip, f);
}
// Simple per-IP limit for checkout creation.
const hits = new Map();
function tooMany(ip, limit = 20, windowMs = 60000) {
  const now = Date.now(); const h = (hits.get(ip) || []).filter(t => now - t < windowMs); h.push(now); hits.set(ip, h);
  return h.length > limit;
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
// Each trusted proxy appends the address it received from, so the client is PROXY_HOPS entries
// from the end. Entries before that can be forged by the client and are ignored.
const clientIp = req => {
  const xff = (req.headers['x-forwarded-for'] || '').split(',').map(s => s.trim()).filter(Boolean);
  return PROXY_HOPS && xff.length >= PROXY_HOPS ? xff[xff.length - PROXY_HOPS] : req.socket.remoteAddress;
};

const allowedOrigins = new Set([`http://127.0.0.1:${port}`, `http://localhost:${port}`, ...(PUBLIC_URL ? [new URL(PUBLIC_URL).origin] : [])]);
// Requests forwarded by Vercel arrive with the Railway host name, so that host is allowed too.
const allowedHosts = new Set([...[...allowedOrigins].map(o => new URL(o).host),
  ...(process.env.RAILWAY_PUBLIC_DOMAIN ? [process.env.RAILWAY_PUBLIC_DOMAIN] : []),
  ...(process.env.EXTRA_HOSTS || '').split(',').map(s => s.trim()).filter(Boolean)]);
const baseUrl = req => PUBLIC_URL || `http://${req.headers.host}`;
const json = (res, code, obj, headers = {}) => { res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers }); res.end(JSON.stringify(obj)); };
function readBody(req, limit) {
  return new Promise((ok, fail) => {
    const chunks = []; let size = 0;
    req.on('data', c => { size += c.length; if (size > limit) { fail(Object.assign(new Error('Upload too large'), { code: 413 })); req.destroy(); } else chunks.push(c); });
    req.on('end', () => ok(Buffer.concat(chunks)));
    req.on('error', fail);
  });
}
const readJSON = async (req, limit) => JSON.parse((await readBody(req, limit)).toString('utf8') || '{}');
const stamp = () => new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
async function listImages() { try { return (await readdir(IMAGES)).filter(f => IMAGE_NAME.test(f)).sort(); } catch { return []; } }
async function listBackups() { try { return (await readdir(BACKUPS)).filter(f => BACKUP_NAME.test(f)).sort().reverse(); } catch { return []; } }

async function saveCatalogue(csv) {
  const result = buildCatalogue(csv, STORE); // throws on a bad header
  if (!result.products.length) throw Object.assign(new Error('No valid products in this CSV, so nothing was saved'), { code: 400, details: result.errors });
  await mkdir(BACKUPS, { recursive: true });
  let backup = null;
  if (existsSync(CSV)) { backup = `products-${stamp()}.csv`; await copyFile(CSV, join(BACKUPS, backup)); }
  await writeFile(CSV, csv.startsWith('\uFEFF') ? csv : '\uFEFF' + csv, 'utf8');
  writeCatalogue(result, CATALOGUE_JS);
  catalogue = result;
  return { count: result.products.length, categories: result.categories, warnings: result.warnings, skipped: result.errors, backup };
}

// Prices a cart from the catalogue (never from the browser). Returns { lines, total } or { code, body }.
function priceCart(items, expectedTotal) {
  const fail = (code, body) => ({ code, body });
  if (!Array.isArray(items) || !items.length || items.length > 50) return fail(400, { error: 'Your cart is empty.', code: 'empty' });
  const lines = [];
  for (const it of items) {
    const p = bySlug(String(it.slug || ''));
    const q = Number(it.qty);
    if (!p) return fail(409, { error: 'A product in your cart is no longer available. Please review your cart.', code: 'unavailable', refresh: true });
    if (!Number.isInteger(q) || q < 1 || q > 99) return fail(400, { error: 'Invalid quantity.', code: 'quantity' });
    // Products with options are priced per option, taken from the catalogue, never from the browser.
    const opts = p.options || [];
    if (opts.length) {
      const o = opts.find(x => x.key === String(it.option || ''));
      if (!o) return fail(409, { error: `Please choose a ${(p.optionName || 'size').toLowerCase()} for ${p.name}.`, code: 'option', slug: p.slug, refresh: true });
      lines.push({ name: `${p.name} – ${o.label}`, unitAmount: Math.round(o.price * 100), quantity: q, productId: `${p.slug}:${o.key}` });
      continue;
    }
    if (p.isRange) return fail(409, { error: `${p.name} can't be bought online yet. Please contact us to order.`, code: 'not_online', slug: p.slug, refresh: true });
    lines.push({ name: p.name, unitAmount: Math.round(p.min * 100), quantity: q, productId: p.slug });
  }
  const total = lines.reduce((s, l) => s + l.unitAmount * l.quantity, 0);
  if (Number.isInteger(expectedTotal) && expectedTotal !== total) return fail(409, { error: 'Prices have changed since you added these items. Please review your cart.', code: 'prices', refresh: true });
  return { lines, total };
}

// ---------- public store API ----------
async function storeApi(req, res, path) {
  const ip = clientIp(req);
  if (path === '/api/status' && req.method === 'GET') {
    return json(res, 200, { checkout: stripeMode(stripeConfig().secretKey) });
  }
  if (path === '/api/checkout' && req.method === 'POST') {
    const origin = req.headers.origin;
    if (origin && !allowedOrigins.has(origin)) return json(res, 403, { error: 'Forbidden' });
    if (stripeMode(stripeConfig().secretKey) === 'off') return json(res, 503, { error: "Online payment isn't available yet.", code: 'payment_off' });
    if (tooMany(ip)) return json(res, 429, { error: 'Too many requests. Please wait a minute and try again.', code: 'rate' });
    const { items, expectedTotal, lang } = await readJSON(req, 20000);
    const shopLang = site.langs.includes(lang) ? lang : 'en';
    const priced = priceCart(items, expectedTotal);
    if (priced.code) return json(res, priced.code, priced.body);
    const { lines } = priced;
    try {
      const s = await createCheckoutSession({ lines, baseUrl: baseUrl(req) + (shopLang === 'en' ? '' : '/' + shopLang), lang: shopLang, freeShipping: !!site.store.shipping?.freeEU });
      return json(res, 200, { url: s.url });
    } catch (e) {
      console.error('Stripe checkout error:', e.message);
      return json(res, 502, { error: "We couldn't start the payment. Please try again in a moment.", code: 'payment_failed' });
    }
  }
  // Bank transfer: the order is saved as awaiting payment; the shop sends its bank details afterwards.
  if (path === '/api/bank-order' && req.method === 'POST') {
    const origin = req.headers.origin;
    if (origin && !allowedOrigins.has(origin)) return json(res, 403, { error: 'Forbidden' });
    if (!site.store.bankTransfer?.enabled) return json(res, 503, { error: "Bank transfer isn't available." });
    if (tooMany('bank:' + ip, 20, 10 * 60000)) return json(res, 429, { error: 'Too many attempts from this connection. Please wait a few minutes or contact us.', code: 'rate' });
    const b = await readJSON(req, 20000);
    if (b.website) return json(res, 400, { error: 'Your order could not be placed.', code: 'failed' }); // spam trap: a hidden field people never fill in
    const priced = priceCart(b.items, b.expectedTotal);
    if (priced.code) return json(res, priced.code, priced.body);
    const c = b.customer || {}, a = b.address || {};
    const str = (v, max) => typeof v === 'string' ? v.trim().replace(/\s+/g, ' ').slice(0, max) : '';
    const cust = { name: str(c.name, 100), email: str(c.email, 200).toLowerCase(), phone: str(c.phone, 40) };
    const addr = { line1: str(a.line1, 200), line2: str(a.line2, 200), postal_code: str(a.postal_code, 20), city: str(a.city, 100), country: str(a.country, 2).toUpperCase() };
    const bad = [];
    if (cust.name.length < 2) bad.push('your name');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cust.email)) bad.push('a valid email address');
    if (addr.line1.length < 3) bad.push('your street address');
    if (!addr.postal_code) bad.push('your postcode');
    if (!addr.city) bad.push('your town or city');
    if (!EU_COUNTRIES.includes(addr.country)) bad.push('a delivery country in the EU');
    if (b.terms !== true) bad.push('your agreement to the terms and conditions');
    if (bad.length) return json(res, 400, { error: 'Please enter ' + bad.join(', ') + '.', code: 'details' });
    if (tooMany('bankok:' + ip, 5, 60 * 60000)) return json(res, 429, { error: 'Too many orders from this connection in the last hour. Please contact us to place more orders.', code: 'order_limit' });
    const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', rnd = randomBytes(5);
    const ref = 'BT-' + new Date().toISOString().slice(2, 10).replace(/-/g, '') + '-' + [...rnd].map(x => ALPHA[x % ALPHA.length]).join('');
    const order = { id: ref, ref, created: new Date().toISOString(), mode: 'bank', method: 'bank_transfer', status: 'awaiting_payment',
      total: priced.total, subtotal: priced.total, currency: 'eur', shipping: site.store.shipping?.freeEU ? 0 : null, tax: null, customer: cust,
      shippingAddress: addr, shippingName: cust.name, note: str(b.note, 1000), lang: site.langs.includes(b.lang) ? b.lang : 'en',
      items: priced.lines.map(l => ({ name: l.name, quantity: l.quantity, amount: l.unitAmount * l.quantity })) };
    await saveOrder(order);
    return json(res, 200, { ref, total: order.total, email: cust.email, items: order.items });
  }
  if (path === '/api/reviews' && req.method === 'GET') {
    const list = (await readReviews()).filter(r => r.status === 'approved').sort((a, b) => (b.date || b.created).localeCompare(a.date || a.created));
    return json(res, 200, { reviews: list.slice(0, 12).map(publicReview) });
  }
  if (path === '/api/reviews' && req.method === 'POST') {
    const origin = req.headers.origin;
    if (origin && !allowedOrigins.has(origin)) return json(res, 403, { error: 'Forbidden' });
    if (tooMany('review:' + ip, 5, 60 * 60000)) return json(res, 429, { error: 'Too many requests. Please wait a minute and try again.', code: 'rate' });
    const b = await readJSON(req, 10000);
    if (b.website) return json(res, 200, { ok: true }); // spam trap: a hidden field people never fill in
    const { r, bad } = reviewFields(b);
    const email = oneLine(b.email, 200).toLowerCase();
    if (!EMAIL_RE.test(email)) bad.push('email');
    if (b.consent !== true) bad.push('consent');
    if (bad.length) return json(res, 400, { error: 'Please check your details and try again.', code: 'details', fields: bad });
    const orderRef = oneLine(b.order, 60);
    const check = orderCheck(await matchOrder(email, orderRef));
    const saved = await updateReviews(list => {
      if (list.filter(x => x.status === 'pending').length >= 500) return false; // keep spam from filling the disk
      list.unshift({ id: newReviewId(), created: new Date().toISOString(), status: 'pending', source: 'Review form', ...r, email, orderRef, ...check });
      return true;
    });
    if (!saved) return json(res, 429, { error: 'Too many requests. Please wait a minute and try again.', code: 'rate' });
    return json(res, 200, { ok: true }); // the same answer whether or not an order was found
  }
  if (path === '/api/order' && req.method === 'GET') {
    const id = new URL(req.url, 'http://x').searchParams.get('session_id') || '';
    if (!/^cs_(test|live)_[A-Za-z0-9]+$/.test(id)) return json(res, 400, { error: 'Invalid order reference' });
    try {
      const s = await getStripeSession(id);
      if (s.payment_status === 'paid') saveOrder(orderFromSession(s)); // in case the webhook hasn't arrived yet
      return json(res, 200, {
        paid: s.payment_status === 'paid', status: s.payment_status, total: s.amount_total, currency: s.currency,
        email: s.customer_details?.email || '', items: (s.line_items?.data || []).map(l => ({ name: l.description, quantity: l.quantity })),
      });
    } catch { return json(res, 404, { error: 'Order not found' }); }
  }
  if (path === '/api/stripe/webhook' && req.method === 'POST') {
    const raw = (await readBody(req, 1024 * 1024)).toString('utf8');
    if (!verifyWebhook(raw, req.headers['stripe-signature'], stripeConfig().webhookSecret)) return json(res, 400, { error: 'Invalid signature' });
    const event = JSON.parse(raw);
    if (['checkout.session.completed', 'checkout.session.async_payment_succeeded', 'checkout.session.async_payment_failed'].includes(event.type)) {
      try { await saveOrder(orderFromSession(await getStripeSession(event.data.object.id))); }
      catch (e) { console.error('Webhook: could not load session', e.message); return json(res, 500, { error: 'Retry later' }); }
    }
    return json(res, 200, { received: true });
  }
  return json(res, 404, { error: 'Not found' });
}

// ---------- admin API ----------
async function admin(req, res, path) {
  // Same-origin requests from this store only: blocks other websites and DNS-rebinding tricks.
  const origin = req.headers.origin;
  if (!allowedHosts.has(req.headers.host) || (origin && !allowedOrigins.has(origin)) || req.headers['x-admin-request'] !== '1') {
    return json(res, 403, { error: 'Forbidden' });
  }
  const ip = clientIp(req);

  if (path === '/admin/api/session' && req.method === 'GET') {
    return json(res, 200, { authenticated: !!getSession(req), setupRequired: !hasPassword(STORE), minLength: MIN_LENGTH });
  }
  if (path === '/admin/api/login' && req.method === 'POST') {
    if (!hasPassword(STORE)) return json(res, 409, { error: 'No admin password is set yet. Run: node tools/set-password.mjs' });
    const wait = lockedFor(ip);
    if (wait) return json(res, 429, { error: `Too many failed attempts. Try again in ${wait} seconds.`, retryAfter: wait }, { 'Retry-After': String(wait) });
    const { password } = await readJSON(req, 4096);
    if (!checkPassword(password, STORE)) { recordFailure(ip); await sleep(400); return json(res, 401, { error: 'Wrong password' }); }
    failures.delete(ip);
    return json(res, 200, { authenticated: true }, { 'Set-Cookie': cookie(newSession(), MAX_MS / 1000) });
  }
  if (path === '/admin/api/logout' && req.method === 'POST') {
    const t = getSession(req); if (t) sessions.delete(t);
    return json(res, 200, { authenticated: false }, { 'Set-Cookie': cookie('', 0) });
  }

  // --- everything below needs a valid session ---
  if (!getSession(req)) return json(res, 401, { error: 'Please sign in', authRequired: true });

  if (path === '/admin/api/password' && req.method === 'POST') {
    const { current, next } = await readJSON(req, 4096);
    const wait = lockedFor(ip);
    if (wait) return json(res, 429, { error: `Too many failed attempts. Try again in ${wait} seconds.` });
    if (!checkPassword(current, STORE)) { recordFailure(ip); await sleep(400); return json(res, 400, { error: 'Current password is wrong' }); }
    if (typeof next !== 'string' || next.length < MIN_LENGTH) return json(res, 400, { error: `New password must be at least ${MIN_LENGTH} characters` });
    setPassword(next, STORE);
    sessions.clear(); // sign out everywhere, then give this browser a fresh session
    return json(res, 200, { changed: true }, { 'Set-Cookie': cookie(newSession(), MAX_MS / 1000) });
  }
  if (path === '/admin/api/catalogue' && req.method === 'GET') {
    const csv = existsSync(CSV) ? (await readFile(CSV, 'utf8')).replace(/^\uFEFF/, '') : '';
    const cfg = stripeConfig();
    return json(res, 200, { csv, images: await listImages(), backups: await listBackups(),
      payments: { mode: stripeMode(cfg.secretKey), webhook: !!cfg.webhookSecret, shippingRates: cfg.shippingRates.length, automaticTax: cfg.automaticTax } });
  }
  if (path === '/admin/api/catalogue' && req.method === 'POST') {
    const { csv } = await readJSON(req, MAX_CSV);
    if (typeof csv !== 'string' || !csv.trim()) return json(res, 400, { error: 'No CSV sent' });
    return json(res, 200, await saveCatalogue(csv));
  }
  if (path === '/admin/api/orders' && req.method === 'GET') {
    return json(res, 200, { orders: await readOrders() });
  }
  if (path === '/admin/api/orders/status' && req.method === 'POST') {
    const { id, status } = await readJSON(req, 2000);
    if (!['awaiting_payment', 'paid', 'cancelled'].includes(status)) return json(res, 400, { error: 'Invalid status' });
    const o = (await readOrders()).find(x => x.id === id);
    if (!o) return json(res, 404, { error: 'Order not found' });
    if (o.mode !== 'bank') return json(res, 400, { error: 'Only bank transfer orders can be changed here; card payments are managed in Stripe.' });
    await saveOrder({ id, status, statusChanged: new Date().toISOString() });
    return json(res, 200, { id, status });
  }
  if (path === '/admin/api/reviews' && req.method === 'GET') {
    return json(res, 200, { reviews: await readReviews() });
  }
  if (path === '/admin/api/reviews' && req.method === 'POST') { // a review the customer sent another way (email, message…)
    const b = await readJSON(req, 10000);
    const { r, bad } = reviewFields(b);
    const email = oneLine(b.email, 200).toLowerCase();
    if (email && !EMAIL_RE.test(email)) bad.push('email');
    const source = oneLine(b.source, 200);
    if (source.length < 3) bad.push('source');
    const date = /^\d{4}-(0[1-9]|1[0-2])$/.test(b.date || '') ? b.date : '';
    if (bad.length) return json(res, 400, { error: 'Please fill in: ' + bad.join(', '), fields: bad });
    const orderRef = oneLine(b.order, 60);
    const review = { id: newReviewId(), created: new Date().toISOString(), status: 'pending', ...r, ...(date ? { date } : {}), email, orderRef, source, ...orderCheck(await matchOrder(email, orderRef)) };
    await updateReviews(list => { list.unshift(review); });
    return json(res, 200, { review });
  }
  if (path === '/admin/api/reviews/status' && req.method === 'POST') {
    const { id, status } = await readJSON(req, 2000);
    if (!['approved', 'rejected', 'pending'].includes(status)) return json(res, 400, { error: 'Invalid status' });
    const ok = await updateReviews(list => { const r = list.find(x => x.id === id); if (!r) return false; r.status = status; r.statusChanged = new Date().toISOString(); return true; });
    return ok ? json(res, 200, { id, status }) : json(res, 404, { error: 'Review not found' });
  }
  if (path === '/admin/api/reviews/delete' && req.method === 'POST') {
    const { id } = await readJSON(req, 2000);
    const ok = await updateReviews(list => { const i = list.findIndex(x => x.id === id); if (i < 0) return false; list.splice(i, 1); return true; });
    return ok ? json(res, 200, { id, deleted: true }) : json(res, 404, { error: 'Review not found' });
  }
  const img = path.match(/^\/admin\/api\/images\/([^/]+)$/);
  if (img && req.method === 'PUT') {
    const name = img[1];
    if (!IMAGE_NAME.test(name)) return json(res, 400, { error: `Invalid file name: ${name}. Use letters, numbers, - _ . and a .jpg, .png, .webp or .gif extension.` });
    const buf = await readBody(req, MAX_IMAGE);
    if (!isImage(buf)) return json(res, 400, { error: `${name} is not a JPEG, PNG, WebP or GIF image` });
    await mkdir(IMAGES, { recursive: true });
    const existed = existsSync(join(IMAGES, name));
    await writeFile(join(IMAGES, name), buf);
    return json(res, 200, { path: `images/${name}`, bytes: buf.length, replaced: existed });
  }
  // Images from product links: list the images on a page, then save the ones the admin picks.
  if (path === '/admin/api/find-images' && req.method === 'POST') {
    if (tooMany('find:' + ip, 60)) return json(res, 429, { error: 'Too many requests. Wait a minute and try again.' });
    const { url } = await readJSON(req, 10000);
    try { return json(res, 200, await findImages(url)); }
    catch (e) { return json(res, typeof e.code === 'number' ? e.code : 502, { error: e.message }); }
  }
  if (path === '/admin/api/fetch-image' && req.method === 'POST') {
    if (tooMany('fetch:' + ip, 120)) return json(res, 429, { error: 'Too many requests. Wait a minute and try again.' });
    const { url, base } = await readJSON(req, 10000);
    if (!/^[a-z0-9][a-z0-9-]{0,100}$/.test(base || '')) return json(res, 400, { error: 'Invalid product name for the file' });
    let img;
    try { img = await downloadImage(url); }
    catch (e) { return json(res, typeof e.code === 'number' ? e.code : 502, { error: e.message }); }
    await mkdir(IMAGES, { recursive: true });
    const taken = new Set(await listImages());
    let name; for (let n = 1; taken.has(name = `${base}-${n}.${img.ext}`); n++);
    await writeFile(join(IMAGES, name), img.buf);
    return json(res, 200, { path: `images/${name}`, bytes: img.buf.length });
  }
  const bk = path.match(/^\/admin\/api\/backups\/([^/]+)$/);
  if (bk && req.method === 'GET') {
    if (!BACKUP_NAME.test(bk[1]) || !(await listBackups()).includes(bk[1])) return json(res, 404, { error: 'Backup not found' });
    res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${bk[1]}"`, 'Cache-Control': 'no-store' });
    return res.end(await readFile(join(BACKUPS, bk[1])));
  }
  if (path === '/admin/api/restore' && req.method === 'POST') {
    const { name } = await readJSON(req, 10000);
    if (!BACKUP_NAME.test(name || '') || !(await listBackups()).includes(name)) return json(res, 404, { error: 'Backup not found' });
    return json(res, 200, await saveCatalogue(await readFile(join(BACKUPS, name), 'utf8')));
  }
  return json(res, 404, { error: 'Not found' });
}

// ---------- static files ----------
const securityHeaders = {
  'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin', 'X-Frame-Options': 'DENY',
  ...(HTTPS ? { 'Strict-Transport-Security': 'max-age=31536000' } : {}),
};
async function serveStatic(req, res, path) {
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); return res.end(); }
  if (PRIVATE.some(r => r.test(path.replace(/\\/g, '/')))) { res.writeHead(404); return res.end('Not found'); }
  const base = PUBLIC_URL || `http://${req.headers.host}`;
  if (path === '/robots.txt') { res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=3600' }); return res.end(robotsTxt(base)); }
  if (path === '/sitemap.xml') { res.writeHead(200, { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=3600' }); return res.end(sitemapXml(base, catalogue, site)); }
  // Store pages (no file extension): the app's HTML with this page's title, description,
  // structured data and readable content filled in for search engines and link previews.
  if (path === '/' || path === '/index.html' || !extname(path)) {
    const url = new URL(req.url, 'http://x');
    const { status, html } = renderPage(TEMPLATE, path === '/index.html' ? '/' : path, url.search, base, catalogue, site);
    res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache', ...securityHeaders });
    return res.end(req.method === 'HEAD' ? undefined : html);
  }
  // Files that live in storage: the generated catalogue and uploaded images.
  const dir = path === '/js/catalogue.js' || path.startsWith('/images/') ? STORE : root;
  const file = resolve(dir, '.' + path);
  if (file !== dir && !file.startsWith(dir + sep)) { res.writeHead(403); return res.end('Forbidden'); }
  if ((await stat(file).catch(() => null))?.isDirectory()) { res.writeHead(404); return res.end('Not found'); }
  const body = await readFile(file);
  const headers = { 'Content-Type': types[extname(file).toLowerCase()] || 'application/octet-stream',
    'Cache-Control': path.startsWith('/images/') ? 'public, max-age=86400' : 'no-cache', ...securityHeaders };
  if (file.endsWith('admin.html')) headers['Cache-Control'] = 'no-store';
  res.writeHead(200, headers);
  res.end(req.method === 'HEAD' ? undefined : body);
}

await initStorage();
createServer(async (req, res) => {
  try {
    const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (path.startsWith('/admin/api/')) return await admin(req, res, path);
    if (path.startsWith('/api/')) return await storeApi(req, res, path);
    return await serveStatic(req, res, path);
  } catch (e) {
    if (res.headersSent) return res.end();
    if (e.code === 'ENOENT') { res.writeHead(404); return res.end('Not found'); }
    const known = e.code === 413 || e.code === 400 || e instanceof SyntaxError || /column/.test(e.message);
    if (!known) console.error(e);
    json(res, e.code === 413 ? 413 : known ? 400 : 500, known ? { error: e.message, details: e.details } : { error: 'Server error' });
  }
}).listen(port, HOST, () => {
  const local = `http://${HOST === '0.0.0.0' ? '127.0.0.1' : HOST}:${port}`;
  console.log(`Store: ${PUBLIC_URL || local}\nAdmin: ${PUBLIC_URL || local}/admin.html`);
  console.log(`Payments: ${{ off: 'not set up (no STRIPE_SECRET_KEY)', test: 'Stripe TEST mode', live: 'Stripe LIVE mode' }[stripeMode(stripeConfig().secretKey)]}`);
  if (stripeConfig().secretKey && !stripeConfig().webhookSecret) console.log('Warning: STRIPE_WEBHOOK_SECRET is not set, so orders are only recorded when customers return to the store.');
  if (!hasPassword(STORE)) console.log('No admin password set yet. Run: node tools/set-password.mjs');
  if (HOST !== '127.0.0.1' && !PUBLIC_URL) console.log('Warning: set PUBLIC_URL when the server is reachable from other machines.');
});
