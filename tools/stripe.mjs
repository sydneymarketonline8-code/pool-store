// Minimal Stripe client using the REST API (no npm dependency).
// Keys come from environment variables; nothing secret is stored in the code.
import { createHmac, timingSafeEqual } from 'node:crypto';

export const EU_COUNTRIES = ['AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU', 'IE', 'IT',
  'LV', 'LT', 'LU', 'MT', 'NL', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE'];

export const stripeConfig = () => ({
  secretKey: process.env.STRIPE_SECRET_KEY || '',
  webhookSecret: process.env.STRIPE_WEBHOOK_SECRET || '',
  shippingRates: (process.env.STRIPE_SHIPPING_RATES || '').split(',').map(s => s.trim()).filter(Boolean),
  automaticTax: process.env.STRIPE_AUTOMATIC_TAX === '1',
});
export const stripeMode = key => key.startsWith('sk_live_') || key.startsWith('rk_live_') ? 'live' : key ? 'test' : 'off';

// Flattens { a: { b: [ {c: 1} ] } } into Stripe's form encoding: a[b][0][c]=1
function form(obj, prefix = '', out = new URLSearchParams()) {
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || v === null) continue;
    const name = prefix ? `${prefix}[${k}]` : k;
    if (typeof v === 'object') form(v, name, out); else out.append(name, String(v));
  }
  return out;
}

async function call(method, path, params) {
  const { secretKey } = stripeConfig();
  if (!secretKey) throw new Error('Stripe is not configured');
  const res = await fetch('https://api.stripe.com/v1' + path, {
    method,
    headers: { Authorization: `Bearer ${secretKey}`, 'Content-Type': 'application/x-www-form-urlencoded', 'Stripe-Version': '2024-06-20' },
    body: params ? form(params).toString() : undefined,
  });
  const data = await res.json();
  if (!res.ok) throw Object.assign(new Error(data.error?.message || `Stripe error ${res.status}`), { stripe: data.error });
  return data;
}

// lines: [{ name, unitAmount (cents), quantity, productId }]
// freeShipping: offer a free "EU delivery" line when no Stripe shipping rates are configured.
// Languages Stripe's payment page supports; others use the customer's browser language.
const STRIPE_LOCALES = new Set(['bg', 'cs', 'da', 'de', 'el', 'en', 'es', 'et', 'fi', 'fr', 'hr', 'hu', 'it', 'lt', 'lv', 'nl', 'pl', 'pt', 'ro', 'sk', 'sl', 'sv']);
// baseUrl includes the shop language prefix (e.g. https://shop.example/de) so customers return to their language.
export function createCheckoutSession({ lines, baseUrl, lang = 'en', freeShipping = false }) {
  const cfg = stripeConfig();
  return call('POST', '/checkout/sessions', {
    mode: 'payment',
    locale: STRIPE_LOCALES.has(lang) ? lang : 'auto',
    metadata: { shop_language: lang },
    currency: 'eur',
    line_items: lines.map(l => ({
      quantity: l.quantity,
      price_data: { currency: 'eur', unit_amount: l.unitAmount, product_data: { name: l.name, metadata: { product_id: l.productId } } },
    })),
    shipping_address_collection: { allowed_countries: EU_COUNTRIES },
    shipping_options: cfg.shippingRates.length ? cfg.shippingRates.map(r => ({ shipping_rate: r }))
      : freeShipping ? [{ shipping_rate_data: { type: 'fixed_amount', fixed_amount: { amount: 0, currency: 'eur' }, display_name: 'Free delivery (EU)' } }] : undefined,
    automatic_tax: cfg.automaticTax ? { enabled: true } : undefined,
    phone_number_collection: { enabled: true },
    billing_address_collection: 'required',
    success_url: `${baseUrl}/order-complete?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${baseUrl}/cart`,
  });
}

export const getSession = id => call('GET', `/checkout/sessions/${encodeURIComponent(id)}?expand[]=line_items&expand[]=customer_details`);

// Verifies the Stripe-Signature header (HMAC-SHA256 of "timestamp.body"), rejecting events older than 5 minutes.
export function verifyWebhook(rawBody, header, secret, toleranceSec = 300) {
  if (!secret || !header) return false;
  const parts = Object.fromEntries(header.split(',').map(p => p.split('=')).filter(p => p.length === 2).map(([k, v]) => [k, v]));
  const sigs = header.split(',').filter(p => p.startsWith('v1=')).map(p => p.slice(3));
  const t = Number(parts.t);
  if (!t || !sigs.length || Math.abs(Date.now() / 1000 - t) > toleranceSec) return false;
  const expected = createHmac('sha256', secret).update(`${t}.${rawBody}`).digest();
  return sigs.some(s => { const b = Buffer.from(s, 'hex'); return b.length === expected.length && timingSafeEqual(b, expected); });
}
