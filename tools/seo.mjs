// Server-side SEO: per-page <head> tags, structured data (schema.org), crawlable page content,
// language versions (/de/..., /fr/...) with hreflang links, robots.txt and sitemap.xml.
// The browser app replaces the page content once it loads.
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const PAGE_TITLES = { about: 'About', contact: 'Contact', terms: 'Terms and conditions', returns: 'Returns and right of withdrawal',
  shipping: 'Shipping and delivery', privacy: 'Privacy policy', imprint: 'Legal notice' };
const NOINDEX = { cart: 'Cart', checkout: 'Checkout', wishlist: 'Wishlist', compare: 'Compare', search: 'Search', 'order-complete': 'Order complete', 'order-received': 'Order received' };
const EN_PLURALS = { '{n} products': { one: '{n} product', other: '{n} products' } };
// Same hash as js/app.js: a product translation is used only while the English text it was made from is unchanged.
const hash = s => { let h = 2166136261; for (const ch of String(s)) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); };
export const productHash = p => hash([p.name, p.short || '', p.description || ''].join('\n'));

function makeT(lang, i18n) {
  const ui = (i18n && i18n.ui) || {};
  let pr; try { pr = new Intl.PluralRules(lang); } catch { pr = new Intl.PluralRules('en'); }
  return (s, v) => {
    let r = ui[s] != null ? ui[s] : EN_PLURALS[s] != null ? EN_PLURALS[s] : s;
    if (typeof r === 'object') r = r[pr.select(+(v && v.n))] || r.other || s;
    return v ? String(r).replace(/\{(\w+)\}/g, (m, k) => (k in v ? v[k] : m)) : r;
  };
}

// Reads js/config.js, js/pages.js and js/i18n/<code>.js (browser files): store name, business details,
// page texts and translations.
export function loadSiteConfig(root) {
  const ctx = { window: {} };
  for (const f of ['js/config.js', 'js/pages.js']) {
    try { vm.runInNewContext(readFileSync(join(root, f), 'utf8'), ctx, { filename: f, timeout: 500 }); } catch { /* optional */ }
  }
  const store = ctx.window.STORE || { name: 'Store', tagline: '' }, fill = ctx.window.fillStorePage;
  const langs = Object.keys(store.languages || { en: 'English' });
  const i18n = { en: {} };
  for (const code of langs.filter(c => c !== 'en')) {
    const f = join(root, 'js', 'i18n', code + '.js');
    if (!existsSync(f)) { console.warn(`Language ${code}: js/i18n/${code}.js is missing; the language is switched off.`); continue; }
    try {
      const c = { window: {} };
      vm.runInNewContext(readFileSync(f, 'utf8'), c, { filename: f, timeout: 1000 });
      if (c.window.I18N && c.window.I18N.lang === code) i18n[code] = c.window.I18N;
    } catch (e) { console.warn(`Language ${code}: could not read js/i18n/${code}.js (${e.message}); the language is switched off.`); }
  }
  const pages = {};
  for (const code of Object.keys(i18n)) {
    pages[code] = Object.fromEntries(Object.keys(PAGE_TITLES).map(k => {
      const raw = (i18n[code].pages || {})[k] || (ctx.window.STORE_PAGES || {})[k];
      return [k, raw && fill ? fill(raw, store, { lang: code, fb: i18n[code].fill }) : raw || ''];
    }));
  }
  return { store, langs: Object.keys(i18n), i18n, pages };
}

// Splits /de/shop into { lang: 'de', pre: '/de', rest: '/shop' }.
export function splitLang(pathname, site) {
  const m = pathname.match(/^\/([a-z]{2})(?=\/|$)/);
  if (m && m[1] !== 'en' && site.langs.includes(m[1])) return { lang: m[1], pre: '/' + m[1], rest: pathname.slice(3) || '/' };
  return { lang: 'en', pre: '', rest: pathname };
}
const SKIP = /^\/(admin|api|images|css|js)(\/|\.|$)|^\/(favicon|robots|sitemap)/;
// Adds the language prefix to the page's internal links.
const localizeLinks = (html, pre) => !pre ? html : html.replace(/(href=")(\/[^"]*)"/g, (m, a, h) =>
  h.startsWith('//') || SKIP.test(h) || h === pre || h.startsWith(pre + '/') ? m : `${a}${h === '/' ? pre : pre + h}"`);
const langUrl = (base, code, rest) => base + (code === 'en' ? rest : '/' + code + (rest === '/' ? '' : rest));

const abs = (base, src) => /^https?:\/\//i.test(src) ? src : `${base}/${String(src).replace(/^\/+/, '')}`;
const ld = obj => `<script type="application/ld+json">${JSON.stringify(obj).replace(/</g, '\\u003c')}</script>`;

// Shortens text to about n characters at a word boundary, for meta descriptions.
const clip = (s, n) => s.length <= n ? s : s.slice(0, n - 1).replace(/\s+\S*$/, '') + '…';
const EU = ['AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU', 'IE', 'IT', 'LV', 'LT', 'LU', 'MT', 'NL', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE'];
const freeShipping = { '@type': 'OfferShippingDetails', shippingRate: { '@type': 'MonetaryAmount', value: '0', currency: 'EUR' },
  shippingDestination: EU.map(c => ({ '@type': 'DefinedRegion', addressCountry: c })) };
function productLd(p, url, base, store, group) {
  const ship = store.shipping?.freeEU ? { shippingDetails: freeShipping } : {};
  return {
    '@context': 'https://schema.org', '@type': 'Product', name: p.name, url, sku: p.slug, category: group,
    ...(p.images.length ? { image: p.images.map(i => abs(base, i)) } : {}),
    ...(p.short || p.description ? { description: (p.short || p.description.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()).slice(0, 5000) } : {}),
    offers: p.isRange
      ? { '@type': 'AggregateOffer', priceCurrency: 'EUR', lowPrice: p.min.toFixed(2), highPrice: p.max.toFixed(2), url,
          ...(p.options?.length ? { offerCount: p.options.length, offers: p.options.map(o => ({ '@type': 'Offer', name: o.label, price: o.price.toFixed(2), priceCurrency: 'EUR', url, ...ship })) } : {}),
          seller: { '@type': 'Organization', name: store.business?.legalName || store.name } }
      : { '@type': 'Offer', priceCurrency: 'EUR', price: p.min.toFixed(2), url, ...ship,
          seller: { '@type': 'Organization', name: store.business?.legalName || store.name } },
  };
}
const breadcrumbLd = (url, items) => ({ '@context': 'https://schema.org', '@type': 'BreadcrumbList',
  itemListElement: items.map(([name, path], i) => ({ '@type': 'ListItem', position: i + 1, name, ...(path ? { item: url(path) } : {}) })) });

// The catalogue in one language: product names and descriptions replaced by up-to-date translations.
function localCatalogue(catalogue, i18n) {
  const tr = (i18n && i18n.products) || {};
  return { ...catalogue, products: catalogue.products.map(p => {
    const x = tr[p.slug];
    return x && x.h === productHash(p) ? { ...p, name: x.name || p.name, short: x.short || p.short, description: x.description || p.description } : p;
  }) };
}

// Returns { status, head, content, lang, pre, t } for a page path.
export function pageMeta(pathname, search, base, catalogue, site) {
  const { store } = site;
  const { lang, pre, rest } = splitLang(pathname, site);
  const t = makeT(lang, site.i18n[lang]);
  const pages = site.pages[lang] || site.pages.en;
  const { products, categories } = localCatalogue(catalogue, site.i18n[lang]);
  let money;
  try { const f = new Intl.NumberFormat(lang === 'en' ? 'en-IE' : lang, { style: 'currency', currency: 'EUR' }); money = n => f.format(n); }
  catch { const f = new Intl.NumberFormat('en-IE', { style: 'currency', currency: 'EUR' }); money = n => f.format(n); }
  const parts = rest.split('/').filter(Boolean).map(s => { try { return decodeURIComponent(s); } catch { return s; } });
  const [a, b] = parts;
  const name = store.name, tagline = t(store.tagline);
  const cName = c => t(c), gName = g => t(g);
  const page = Number(new URLSearchParams(search).get('page')) || 1;
  const url = path => langUrl(base, lang, path);
  const delivery = store.shipping?.freeEU ? t('Free delivery to all EU countries.') : t('Delivery to EU countries.');
  const price = p => p.isRange ? `${money(p.min)} – ${money(p.max)}` : money(p.min);
  const productList = list => `<ul>${list.map(p => `<li><a href="/product/${esc(p.slug)}">${esc(p.name)}</a> – ${price(p)}</li>`).join('')}</ul>`;
  let title, description, robots = 'index,follow', status = 200, canonicalPath = rest, content = '', type = 'website', image = '';
  const lds = [];
  const notFound = () => { status = 404; title = `${t('Page not found')} – ${name}`; robots = 'noindex'; content = `<h1>${t('Page not found')}</h1><p><a href="/">${t('Back to home')}</a></p>`; };

  if (!a) {
    title = `${name} – ${tagline}`;
    description = `${tagline}. ${t('{n} products', { n: products.length })}. ${delivery}`;
    canonicalPath = '/';
    lds.push({ '@context': 'https://schema.org', '@type': 'WebSite', name, url: url('/'), inLanguage: lang,
      potentialAction: { '@type': 'SearchAction', target: `${url('/search')}?q={search_term_string}`, 'query-input': 'required name=search_term_string' } });
    lds.push({ '@context': 'https://schema.org', '@type': 'Organization', name: store.business?.legalName || name, url: base + '/',
      ...(store.business?.email ? { email: store.business.email } : {}), ...(store.business?.phone ? { telephone: store.business.phone } : {}),
      ...(store.business?.address ? { address: store.business.address } : {}) });
    // Keep these questions in step with viewHome() in js/app.js.
    const free = store.shipping?.freeEU;
    const faq = [[t('How much does delivery cost?'), free ? t('Delivery is free to all 27 EU countries. We email you when your order ships.') : t('Delivery to EU countries; shipping is calculated at checkout.')],
      [t('How can I pay?'), t('By card and other online methods through Stripe, or by bank transfer.')],
      [t('Can I return a product?'), t('Yes. You have 14 days to withdraw from your purchase without giving a reason.')],
      [t('Do I need tools to set up a pool?'), t('No special tools are needed. Everything required is included, with step-by-step instructions. An electric pump makes inflating quicker.')],
      [t('Which size should I choose?'), t('Each pool page has a size table with the dimensions and the recommended number of people. Contact us if you are unsure.')]];
    lds.push({ '@context': 'https://schema.org', '@type': 'FAQPage', inLanguage: lang,
      mainEntity: faq.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) });
    content = `<h1>${t('Inflatable pools, built to last')}</h1><p>${t('Rigid Drop Stitch walls and a quick set-up, without any building work.')}${free ? ' ' + t('Free delivery to all 27 EU countries.') : ''}</p><h2>${t('Categories')}</h2><ul>${categories.map(c => `<li><a href="/product-category/${esc(c.slug)}">${esc(cName(c.name))}</a> (${c.count})</li>`).join('')}</ul><h2>${t('Shop all products')}</h2>${productList(products)}<h2>${t('Frequently asked questions')}</h2>${faq.map(([q, a]) => `<h3>${esc(q)}</h3><p>${esc(a)}</p>`).join('')}`;
  } else if (a === 'product' && b && parts.length === 2) {
    const p = products.find(x => x.slug === b);
    if (!p) notFound();
    else {
      const primary = p.categories.find(c => c !== 'Accessories') || p.categories[0];
      const cat = categories.find(c => c.name === primary);
      title = `${p.name} – ${name}`;
      description = p.short ? clip(p.short, 158) : `${p.name}: ${gName(p.group)}, ${p.isRange ? t('from {price}', { price: money(p.min) }) : money(p.min)}. ${delivery}`;
      type = 'product'; image = p.images[0] ? abs(base, p.images[0]) : '';
      lds.push(productLd(p, url(rest), base, store, gName(p.group)));
      lds.push(breadcrumbLd(url, [[t('Home'), '/'], [t('Shop'), '/shop'], ...(cat ? [[cName(cat.name), `/product-category/${cat.slug}`]] : []), [p.name]]));
      const opt = t(p.optionName || 'Option');
      content = `<nav aria-label="${esc(t('Breadcrumb'))}"><a href="/">${t('Home')}</a> / <a href="/shop">${t('Shop')}</a>${cat ? ` / <a href="/product-category/${esc(cat.slug)}">${esc(cName(cat.name))}</a>` : ''}</nav>
        <h1>${esc(p.name)}</h1><p>${price(p)}</p><p>${esc(gName(p.group))}</p>
        <p>${t('Categories')}: ${p.categories.map(c => { const s = categories.find(x => x.name === c); return s ? `<a href="/product-category/${esc(s.slug)}">${esc(cName(c))}</a>` : esc(cName(c)); }).join(', ')}</p>
        ${p.short ? `<p>${esc(p.short)}</p>` : ''}${p.options?.length ? `<h2>${esc(opt)}</h2><ul>${p.options.map(o => `<li>${esc(o.label)}: ${money(o.price)}</li>`).join('')}</ul>` : ''}${p.images.map(i => `<img src="${esc(abs(base, i))}" alt="${esc(p.name)}">`).join('')}
        ${p.description ? `<h2>${t('Description')}</h2>${p.description}` : ''}`;
    }
  } else if (a === 'product-category' && b && parts.length === 2) {
    const c = categories.find(x => x.slug === b);
    if (!c) notFound();
    else {
      const list = products.filter(p => p.categories.includes(c.name));
      title = `${cName(c.name)}${page > 1 ? ` – ${t('Page {n}', { n: page })}` : ''} – ${name}`;
      description = `${cName(c.name)}: ${t('{n} products', { n: c.count })} – ${name}. ${delivery}`;
      canonicalPath = `/product-category/${c.slug}`;
      lds.push(breadcrumbLd(url, [[t('Home'), '/'], [t('Shop'), '/shop'], [cName(c.name)]]));
      lds.push({ '@context': 'https://schema.org', '@type': 'ItemList', name: cName(c.name),
        itemListElement: list.map((p, i) => ({ '@type': 'ListItem', position: i + 1, url: url(`/product/${p.slug}`), name: p.name })) });
      content = `<h1>${esc(cName(c.name))}</h1>${productList(list)}`;
    }
  } else if (a === 'shop' && parts.length === 1) {
    title = `${t('Shop all products')}${page > 1 ? ` – ${t('Page {n}', { n: page })}` : ''} – ${name}`;
    description = `${t('{n} products', { n: products.length })} – ${name}: ${categories.map(c => cName(c.name)).join(', ')}.`;
    content = `<h1>${t('Shop')}</h1>${productList(products)}`;
  } else if (PAGE_TITLES[a] && parts.length === 1) {
    const pt = t(PAGE_TITLES[a]);
    title = `${pt} – ${name}`;
    const first = pages[a] ? (pages[a].match(/<p>([\s\S]*?)<\/p>/) || [])[1] : '';
    description = first ? clip(first.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim(), 158) : `${pt} – ${name}.`;
    if (!pages[a] && !['contact', 'imprint'].includes(a)) robots = 'noindex,follow'; // don't index empty pages
    content = `<h1>${esc(pt)}</h1>${pages[a] || ''}`;
  } else if (NOINDEX[a] && parts.length === 1) {
    title = `${t(NOINDEX[a])} – ${name}`;
    robots = 'noindex,follow';
  } else notFound();

  const query = (canonicalPath.startsWith('/product-category/') || canonicalPath === '/shop') && page > 1 ? `?page=${page}` : '';
  const indexable = status === 200 && robots.startsWith('index');
  const head = [
    `<title>${esc(title)}</title>`,
    description ? `<meta name="description" content="${esc(description)}">` : '',
    `<meta name="robots" content="${robots}">`,
    status === 200 ? `<link rel="canonical" href="${esc(url(canonicalPath) + query)}">` : '',
    ...(indexable && site.langs.length > 1 ? [...site.langs.map(code => `<link rel="alternate" hreflang="${code}" href="${esc(langUrl(base, code, canonicalPath) + query)}">`),
      `<link rel="alternate" hreflang="x-default" href="${esc(langUrl(base, 'en', canonicalPath) + query)}">`] : []),
    `<meta property="og:site_name" content="${esc(name)}">`,
    `<meta property="og:type" content="${type}">`,
    `<meta property="og:title" content="${esc(title)}">`,
    description ? `<meta property="og:description" content="${esc(description)}">` : '',
    `<meta property="og:url" content="${esc(url(canonicalPath) + query)}">`,
    image ? `<meta property="og:image" content="${esc(image)}">` : '',
    `<meta name="twitter:card" content="${image ? 'summary_large_image' : 'summary'}">`,
    ...lds.map(ld),
  ].filter(Boolean).join('\n');
  return { status, head, content, lang, pre, t };
}

// Translates the page template's fixed texts (menu, footer, button labels) into one language.
function translateTemplate(template, t, lang) {
  return template
    .replace(/(<(?:script|style)\b[\s\S]*?<\/(?:script|style)>)|>([^<>]+)</g, (m, code, text) => {
      if (code) return m;
      const s = text.trim(); if (!s) return m;
      const r = t(s); return r === s ? m : '>' + text.replace(s, () => r) + '<';
    })
    .replace(/\b(aria-label|placeholder)="([^"]+)"/g, (m, k, v) => `${k}="${esc(t(v.replace(/&amp;/g, '&')))}"`)
    .replace('<html lang="en">', `<html lang="${lang}">`)
    .replace('<script src="/js/config.js"></script>', `<script src="/js/config.js"></script>\n<script src="/js/i18n/${lang}.js"></script>`);
}

export function renderPage(template, pathname, search, base, catalogue, site) {
  const m = pageMeta(pathname, search, base, catalogue, site);
  const tpl0 = m.lang === 'en' ? template : translateTemplate(template, m.t, m.lang);
  // Only languages whose texts loaded are offered in the language menu.
  const tpl = tpl0.replace('id="lang-list"', `id="lang-list" data-langs="${site.langs.join(' ')}"`);
  const html = localizeLinks(tpl.replace('<!--CONTENT-->', () => `<div class="wrap page seo-content">${m.content}</div>`), m.pre)
    .replace(/<title>[\s\S]*?<\/title>\s*<!--SEO-->/, () => m.head);
  return { status: m.status, html };
}

const PRIVATE_PAGES = ['cart', 'checkout', 'wishlist', 'compare', 'search', 'order-complete', 'order-received'];
export const robotsTxt = base => `User-agent: *
Allow: /
Disallow: /admin.html
Disallow: /admin/
Disallow: /api/
${PRIVATE_PAGES.map(p => `Disallow: /${p}\nDisallow: /*/${p}`).join('\n')}

Sitemap: ${base}/sitemap.xml
`;

// Every indexable page in every language. Each page's hreflang links are in its <head>.
export function sitemapXml(base, catalogue, site) {
  const today = new Date().toISOString().slice(0, 10);
  const urls = [
    ['/', '1.0'], ['/shop', '0.9'],
    ...catalogue.categories.map(c => [`/product-category/${c.slug}`, '0.8']),
    ...catalogue.products.map(p => [`/product/${p.slug}`, '0.7']),
    ...Object.keys(PAGE_TITLES).filter(k => site.pages.en[k] || ['contact', 'imprint'].includes(k)).map(k => [`/${k}`, '0.3']),
  ];
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.flatMap(([u, pr]) => site.langs.map(code => `  <url><loc>${esc(langUrl(base, code, u))}</loc><lastmod>${today}</lastmod><priority>${pr}</priority></url>`)).join('\n')}
</urlset>
`;
}
