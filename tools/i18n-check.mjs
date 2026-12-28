// Checks the shop translations in js/i18n/<code>.js.
//
//   node tools/i18n-check.mjs            report missing texts and out-of-date product translations
//   node tools/i18n-check.mjs --keys     print every interface text that needs a translation (JSON)
//   node tools/i18n-check.mjs --products print the English product texts with their hashes (JSON)
//
// A product translation carries the hash ("h") of the English name, short text and description it was
// made from. When the English text changes (for example after a CSV upload), the shop shows English for
// that product until the translation is updated; this report lists those products.
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { productHash } from './seo.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const run = (file, ctx = { window: {} }) => { vm.runInNewContext(readFileSync(file, 'utf8'), ctx, { filename: file }); return ctx.window; };
const cfg = run(join(root, 'js/config.js'));
const STORE = cfg.STORE;
const catFile = [join(process.env.STORAGE_DIR || root, 'js/catalogue.js'), join(root, 'js/catalogue.js')].find(existsSync);
const { products, categories } = run(catFile).CATALOGUE;
const pages = run(join(root, 'js/pages.js')).STORE_PAGES;

// Interface texts: every t('...') in js/app.js, the template's fixed texts and the texts chosen at run time.
const app = readFileSync(join(root, 'js/app.js'), 'utf8');
const keys = new Set();
for (const m of app.matchAll(/\bt\(\s*('(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*")/g)) keys.add(Function('return ' + m[1])());
// Strings inside objects passed to t() at run time.
const block = name => { const m = app.match(new RegExp(`const ${name} = \\{([\\s\\S]*?)\\};`)); return m ? m[1] : ''; };
for (const name of ['ERRORS', 'PAGE_TITLES', 'SIMPLE_TITLES', 'GROUP_TITLES']) {
  for (const m of block(name).matchAll(/:\s*('(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*")/g)) keys.add(Function('return ' + m[1])());
}
for (const k of Object.keys(Function('return ' + (app.match(/const EN_PLURALS = (\{[\s\S]*?\n {2}\});/) || [, '{}'])[1])())) keys.add(k);
['Added to wishlist', 'Removed from wishlist', 'Added to compare', 'Removed from compare', 'Business name', 'Address', 'Email', 'Phone',
  'VAT number', 'Company registration', 'Option', STORE.tagline].forEach(k => keys.add(k));
for (const p of products) { keys.add(p.group); p.categories.forEach(c => keys.add(c)); if (p.optionName) keys.add(p.optionName); }
categories.forEach(c => keys.add(c.name));
const tpl = readFileSync(join(root, 'index.html'), 'utf8').replace(/<(script|style)\b[\s\S]*?<\/\1>/g, '');
for (const m of tpl.matchAll(/>([^<>]+)</g)) { const s = m[1].trim(); if (s && !/^(iPoolGo|EN|0|–|→)$/.test(s) && !s.startsWith('<!--')) keys.add(s); }
for (const m of tpl.matchAll(/\b(?:aria-label|placeholder)="([^"]+)"/g)) keys.add(m[1]);
keys.delete(STORE.name);

if (process.argv.includes('--keys')) { console.log(JSON.stringify([...keys].sort(), null, 1)); process.exit(0); }
if (process.argv.includes('--products')) {
  console.log(JSON.stringify(Object.fromEntries(products.map(p => [p.slug, { h: productHash(p), name: p.name, short: p.short, description: p.description }])), null, 1));
  process.exit(0);
}

let problems = 0;
for (const code of Object.keys(STORE.languages || {}).filter(c => c !== 'en')) {
  const f = join(root, 'js/i18n', code + '.js');
  if (!existsSync(f)) { console.log(`${code}: file js/i18n/${code}.js is missing`); problems++; continue; }
  let I18N;
  try { I18N = run(f).I18N; } catch (e) { console.log(`${code}: ${e.message}`); problems++; continue; }
  const out = [];
  if (!I18N || I18N.lang !== code) out.push(`lang should be '${code}'`);
  const ui = (I18N && I18N.ui) || {};
  const missing = [...keys].filter(k => ui[k] == null);
  if (missing.length) out.push(`${missing.length} interface texts missing: ${missing.slice(0, 8).map(k => JSON.stringify(k)).join(', ')}${missing.length > 8 ? ' …' : ''}`);
  // Placeholders like {n} must survive translation.
  for (const [k, v] of Object.entries(ui)) {
    const need = [...k.matchAll(/\{(\w+)\}/g)].map(m => m[1]).filter(x => !['option', 'Option'].includes(x));
    for (const form of typeof v === 'object' ? Object.values(v) : [v]) {
      const lost = need.filter(x => !String(form).includes(`{${x}}`) && !(x === 'n' && typeof v === 'object'));
      if (lost.length) out.push(`placeholder {${lost.join('}, {')}} missing in ${JSON.stringify(k)}`);
    }
  }
  const pg = Object.keys(pages).filter(k => !(I18N.pages || {})[k]);
  if (pg.length) out.push(`pages not translated: ${pg.join(', ')}`);
  const tr = I18N.products || {};
  const stale = products.filter(p => tr[p.slug] && tr[p.slug].h !== productHash(p)).map(p => p.slug);
  const none = products.filter(p => !tr[p.slug]).map(p => p.slug);
  if (stale.length) out.push(`products out of date (English text changed): ${stale.join(', ')}`);
  if (none.length) out.push(`products not translated: ${none.join(', ')}`);
  if (out.length) { problems += out.length; console.log(`${code}:\n  - ${out.join('\n  - ')}`); } else console.log(`${code}: complete`);
}
console.log(problems ? `\n${problems} problem(s). The shop falls back to English for anything missing.` : '\nAll translations complete.');
process.exitCode = problems ? 1 : 0;
