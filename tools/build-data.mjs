// Converts data/products.csv into js/catalogue.js (window.CATALOGUE).
// Run directly (`node tools/build-data.mjs`) or import buildCatalogue / writeCatalogue.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve, dirname } from 'node:path';

export function parseCSV(text) {
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some(v => v.trim() !== '')) rows.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell); if (row.some(v => v.trim() !== '')) rows.push(row);
  return rows;
}
export const slug = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

export const REQUIRED = ['product_name', 'broad_product_group', 'site_categories', 'minimum_price_eur', 'maximum_price_eur'];
const fmt = n => '€' + Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// Image columns: `image` (main) and `gallery` (extra images, separated by `;`).
// A WooCommerce export's `Images` column (comma-separated) also works.
// Each entry is a path relative to the site root (e.g. images/table.jpg) or an http(s) URL.
function cleanImage(src, name, warnings, root) {
  src = src.trim(); if (!src) return null;
  if (/^https?:\/\//i.test(src) || (/^[\w./-]+$/.test(src) && !src.includes('..'))) {
    if (!/^https?:/i.test(src) && !existsSync(resolve(root, src))) warnings.push(`${name}: file not found: ${src}`);
    return src.replace(/^\.?\//, '');
  }
  warnings.push(`${name}: ignored unsupported image value: ${src}`); return null;
}

// Product text. `short_description` is plain text. `description` may be plain text
// (blank lines start a new paragraph) or simple HTML. HTML is reduced to a safe allowlist:
// every other tag is removed, all attributes are dropped, and stray < > are escaped,
// so a CSV can't put scripts, styles, links or event handlers on the store.
const ALLOWED = new Set(['p', 'br', 'ul', 'ol', 'li', 'strong', 'b', 'em', 'i', 'h3', 'h4', 'table', 'thead', 'tbody', 'tr', 'th', 'td']);
const VOID = new Set(['br']);
const escText = s => s.replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/&(?!(#\d{1,6}|#x[\da-f]{1,6}|[a-z][a-z\d]{1,31});)/gi, '&amp;');
export function cleanHTML(src) {
  src = String(src || '').trim(); if (!src) return '';
  if (!/<[a-z!\/]/i.test(src)) // plain text
    return src.split(/\r?\n\s*\r?\n/).map(p => p.trim()).filter(Boolean).map(p => '<p>' + escText(p).replace(/\r?\n/g, '<br>') + '</p>').join('');
  src = src.replace(/<!--[\s\S]*?-->/g, '').replace(/<(script|style|template|iframe|object|svg|math|noscript)\b[\s\S]*?<\/\1\s*>/gi, '');
  const out = src.split(/(<[^<>]*>)/).map(part => {
    const m = part.match(/^<(\/?)([a-z][a-z0-9]*)\b[^<>]*>$/i);
    if (!m) return /^<[a-z!\/]/i.test(part) && part.endsWith('>') ? '' : escText(part); // unknown or broken tag: drop; plain '<' text: keep
    const tag = m[2].toLowerCase();
    if (!ALLOWED.has(tag)) return '';
    return VOID.has(tag) ? (m[1] ? '' : '<br>') : `<${m[1]}${tag}>`;
  }).join('');
  return out.replace(/<p>\s*<\/p>/g, '').replace(/\s+/g, ' ').replace(/> </g, '><').trim();
}
const plain = s => String(s || '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;|&#160;/g, ' ').replace(/\s+/g, ' ').trim();

// Buyable options (e.g. sizes): `options` = "label=price; label=price", `option_name` = what the
// options are called (default "Size"). When a product has options, its price range comes from them
// and each option can be bought online at its own price.
function parseOptions(src, name, warnings) {
  const out = [], keys = new Set();
  for (const part of String(src || '').split(';').map(s => s.trim()).filter(Boolean)) {
    const i = part.lastIndexOf('=');
    const label = (i > 0 ? part.slice(0, i) : '').trim().replace(/\s+/g, ' ');
    const price = Number((i > 0 ? part.slice(i + 1) : '').trim().replace(',', '.'));
    if (!label || label.length > 80 || !(price > 0) || price > 1e6) { warnings.push(`${name}: ignored option "${part}" (use label=price, e.g. 2 m=448.50)`); continue; }
    let key = slug(label) || 'option'; const base = key; let n = 2;
    while (keys.has(key)) key = `${base}-${n++}`;
    keys.add(key);
    out.push({ key, label, price: Math.round(price * 100) / 100 });
  }
  return out;
}

// Returns { products, categories, warnings, errors }. Throws only if the header is unusable.
// `root` is the folder image paths are relative to (the storage folder).
export function buildCatalogue(csvText, root = '.') {
  const [head = [], ...body] = parseCSV(csvText.replace(/^\uFEFF/, ''));
  const cols = head.map(h => h.trim());
  const missing = REQUIRED.filter(c => !cols.includes(c));
  if (missing.length) throw new Error('Missing required columns: ' + missing.join(', '));
  const warnings = [], errors = [], seen = new Set();
  const products = [];
  body.forEach((r, i) => {
    const o = Object.fromEntries(cols.map((h, j) => [h, (r[j] ?? '').trim()]));
    const line = i + 2;
    if (!o.product_name) { errors.push(`Row ${line}: no product_name`); return; }
    const min = Number(o.minimum_price_eur), max = Number(o.maximum_price_eur);
    if (!o.minimum_price_eur || !o.maximum_price_eur || isNaN(min) || isNaN(max)) { errors.push(`Row ${line} (${o.product_name}): price is not a number`); return; }
    if (min > max) { errors.push(`Row ${line} (${o.product_name}): minimum price is above maximum`); return; }
    let s = slug(o.product_name) || 'product'; const base = s; let n = 2;
    while (seen.has(s)) s = `${base}-${n++}`;
    if (s !== base) warnings.push(`Row ${line}: duplicate product name "${o.product_name}"`);
    seen.add(s);
    const options = parseOptions(o.options, o.product_name, warnings);
    let lo = min, hi = max;
    if (options.length) {
      lo = Math.min(...options.map(x => x.price)); hi = Math.max(...options.map(x => x.price));
      if (lo !== min || hi !== max) warnings.push(`${o.product_name}: option prices run ${fmt(lo)}–${fmt(hi)}, so the min/max price columns (${fmt(min)}–${fmt(max)}) were ignored`);
    }
    const isRange = options.length ? lo !== hi : o.price_is_variant_range ? o.price_is_variant_range.toLowerCase() === 'yes' : min !== max;
    const images = [...new Set([
      ...(o.image || '').split(';'), ...(o.gallery || '').split(';'), ...(o.Images || '').split(','),
    ].map(x => cleanImage(x, o.product_name, warnings, root)).filter(Boolean))];
    products.push({
      id: products.length + 1, slug: s, name: o.product_name, group: o.broad_product_group,
      categories: o.site_categories.split(';').map(c => c.trim()).filter(Boolean),
      priceLabel: (!options.length && o.displayed_price_eur) || (isRange ? `${fmt(lo)}–${fmt(hi)}` : fmt(lo)),
      min: lo, max: hi, isRange, optionName: options.length ? (o.option_name || 'Size').slice(0, 40) : '', options, currency: o.currency || 'EUR', checked: o.checked_date || '', images,
      short: plain(o.short_description).slice(0, 600), description: cleanHTML(o.description),
    });
  });
  const cats = {};
  products.forEach(p => p.categories.forEach(c => { cats[c] = (cats[c] || 0) + 1; }));
  const categories = Object.entries(cats).map(([name, count]) => ({ name, slug: slug(name), count }));
  return { products, categories, warnings, errors };
}

export function writeCatalogue(result, file = 'js/catalogue.js') {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, '// Generated by tools/build-data.mjs from data/products.csv. Do not edit by hand.\nwindow.CATALOGUE = ' +
    JSON.stringify({ products: result.products, categories: result.categories }, null, 1) + ';\n');
}

if (resolve(process.argv[1] || '') === fileURLToPath(import.meta.url)) {
  const r = buildCatalogue(readFileSync('data/products.csv', 'utf8'));
  writeCatalogue(r);
  console.log(r.products.length + ' products'); console.table(r.categories);
  console.log(`${r.products.filter(p => p.images.length).length} of ${r.products.length} products have images`);
  r.warnings.forEach(w => console.warn('Warning: ' + w));
  r.errors.forEach(w => console.error('Skipped: ' + w));
}
