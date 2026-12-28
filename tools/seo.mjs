// Server-side SEO: per-page <head> tags, structured data (schema.org), crawlable page content,
// robots.txt and sitemap.xml. The browser app replaces the page content once it loads.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const eur = new Intl.NumberFormat('en-IE', { style: 'currency', currency: 'EUR' });
const money = n => eur.format(n);
const PAGE_TITLES = { about: 'About', contact: 'Contact', terms: 'Terms and conditions', returns: 'Returns and right of withdrawal',
  shipping: 'Shipping and delivery', privacy: 'Privacy policy', imprint: 'Legal notice' };
const NOINDEX = new Set(['cart', 'checkout', 'wishlist', 'compare', 'search', 'order-complete', 'order-received']);

// Reads js/config.js and js/pages.js (browser files) to get the store name, business details and page texts.
export function loadSiteConfig(root) {
  const ctx = { window: {} };
  for (const f of ['js/config.js', 'js/pages.js']) {
    try { vm.runInNewContext(readFileSync(join(root, f), 'utf8'), ctx, { filename: f, timeout: 500 }); } catch { /* optional */ }
  }
  const store = ctx.window.STORE || { name: 'Store', tagline: '' }, fill = ctx.window.fillStorePage;
  const pages = Object.fromEntries(Object.entries(ctx.window.STORE_PAGES || {}).map(([k, v]) => [k, v && fill ? fill(v, store) : v]));
  return { store, pages };
}

const abs = (base, src) => /^https?:\/\//i.test(src) ? src : `${base}/${String(src).replace(/^\/+/, '')}`;
const ld = obj => `<script type="application/ld+json">${JSON.stringify(obj).replace(/</g, '\\u003c')}</script>`;

// Shortens text to about n characters at a word boundary, for meta descriptions.
const clip = (s, n) => s.length <= n ? s : s.slice(0, n - 1).replace(/\s+\S*$/, '') + '…';
const EU = ['AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU', 'IE', 'IT', 'LV', 'LT', 'LU', 'MT', 'NL', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE'];
const freeShipping = { '@type': 'OfferShippingDetails', shippingRate: { '@type': 'MonetaryAmount', value: '0', currency: 'EUR' },
  shippingDestination: EU.map(c => ({ '@type': 'DefinedRegion', addressCountry: c })) };
function productLd(p, base, store) {
  const url = `${base}/product/${p.slug}`;
  const ship = store.shipping?.freeEU ? { shippingDetails: freeShipping } : {};
  return {
    '@context': 'https://schema.org', '@type': 'Product', name: p.name, url, sku: p.slug, category: p.group,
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
const breadcrumbLd = (base, items) => ({ '@context': 'https://schema.org', '@type': 'BreadcrumbList',
  itemListElement: items.map(([name, path], i) => ({ '@type': 'ListItem', position: i + 1, name, ...(path ? { item: base + path } : {}) })) });

const productList = (list, base) => `<ul>${list.map(p => `<li><a href="/product/${esc(p.slug)}">${esc(p.name)}</a> – ${p.isRange ? `${money(p.min)} – ${money(p.max)}` : money(p.min)}</li>`).join('')}</ul>`;

// Returns { status, head, content } for a page path.
export function pageMeta(pathname, search, base, catalogue, site) {
  const { store, pages } = site;
  const { products, categories } = catalogue;
  const parts = pathname.split('/').filter(Boolean).map(s => { try { return decodeURIComponent(s); } catch { return s; } });
  const [a, b] = parts;
  const name = store.name;
  const page = Number(new URLSearchParams(search).get('page')) || 1;
  let title, description, robots = 'index,follow', status = 200, canonical = base + pathname, content = '', type = 'website', image = '';
  const lds = [];
  const notFound = () => { status = 404; title = `Page not found – ${name}`; robots = 'noindex'; content = `<h1>Page not found</h1><p><a href="/">Back to home</a></p>`; };

  if (!a) {
    title = `${name} – ${store.tagline}`;
    description = `${store.tagline}. Shop ${products.length} products online with ${store.shipping?.freeEU ? 'free delivery' : 'delivery'} to EU countries.`;
    canonical = base + '/';
    lds.push({ '@context': 'https://schema.org', '@type': 'WebSite', name, url: base + '/',
      potentialAction: { '@type': 'SearchAction', target: `${base}/search?q={search_term_string}`, 'query-input': 'required name=search_term_string' } });
    lds.push({ '@context': 'https://schema.org', '@type': 'Organization', name: store.business?.legalName || name, url: base + '/',
      ...(store.business?.email ? { email: store.business.email } : {}), ...(store.business?.phone ? { telephone: store.business.phone } : {}),
      ...(store.business?.address ? { address: store.business.address } : {}) });
    content = `<h1>${esc(store.tagline)}</h1><h2>Categories</h2><ul>${categories.map(c => `<li><a href="/product-category/${esc(c.slug)}">${esc(c.name)}</a> (${c.count})</li>`).join('')}</ul><h2>Products</h2>${productList(products, base)}`;
  } else if (a === 'product' && b && parts.length === 2) {
    const p = products.find(x => x.slug === b);
    if (!p) notFound();
    else {
      const primary = p.categories.find(c => c !== 'Accessories') || p.categories[0];
      const cat = categories.find(c => c.name === primary);
      title = `${p.name} – ${name}`;
      description = p.short ? clip(p.short, 158) : `${p.name}: ${p.group.toLowerCase()} ${p.isRange ? `from ${money(p.min)}` : `for ${money(p.min)}`}. Order online from ${name}, ${store.shipping?.freeEU ? 'free delivery' : 'delivery'} to EU countries.`;
      type = 'product'; image = p.images[0] ? abs(base, p.images[0]) : '';
      lds.push(productLd(p, base, store));
      lds.push(breadcrumbLd(base, [['Home', '/'], ['Shop', '/shop'], ...(cat ? [[cat.name, `/product-category/${cat.slug}`]] : []), [p.name]]));
      content = `<nav aria-label="Breadcrumb"><a href="/">Home</a> / <a href="/shop">Shop</a>${cat ? ` / <a href="/product-category/${esc(cat.slug)}">${esc(cat.name)}</a>` : ''}</nav>
        <h1>${esc(p.name)}</h1><p>${p.isRange ? `${money(p.min)} – ${money(p.max)}` : money(p.min)}</p><p>${esc(p.group)}</p>
        <p>Categories: ${p.categories.map(c => { const s = categories.find(x => x.name === c); return s ? `<a href="/product-category/${esc(s.slug)}">${esc(c)}</a>` : esc(c); }).join(', ')}</p>
        ${p.short ? `<p>${esc(p.short)}</p>` : ''}${p.options?.length ? `<h2>${esc(p.optionName)}</h2><ul>${p.options.map(o => `<li>${esc(o.label)}: ${money(o.price)}</li>`).join('')}</ul>` : ''}${p.images.map(i => `<img src="${esc(abs(base, i))}" alt="${esc(p.name)}">`).join('')}
        ${p.description ? `<h2>Description</h2>${p.description}` : ''}`;
    }
  } else if (a === 'product-category' && b && parts.length === 2) {
    const c = categories.find(x => x.slug === b);
    if (!c) notFound();
    else {
      const list = products.filter(p => p.categories.includes(c.name));
      title = `${c.name}${page > 1 ? ` – page ${page}` : ''} – ${name}`;
      description = `Shop ${c.count} ${c.name.toLowerCase()} products at ${name}. Prices in euros, ${store.shipping?.freeEU ? 'free delivery' : 'delivery'} to EU countries.`;
      canonical = `${base}/product-category/${c.slug}${page > 1 ? `?page=${page}` : ''}`;
      lds.push(breadcrumbLd(base, [['Home', '/'], ['Shop', '/shop'], [c.name]]));
      lds.push({ '@context': 'https://schema.org', '@type': 'ItemList', name: c.name,
        itemListElement: list.map((p, i) => ({ '@type': 'ListItem', position: i + 1, url: `${base}/product/${p.slug}`, name: p.name })) });
      content = `<h1>${esc(c.name)}</h1>${productList(list, base)}`;
    }
  } else if (a === 'shop' && parts.length === 1) {
    title = `Shop all products${page > 1 ? ` – page ${page}` : ''} – ${name}`;
    description = `All ${products.length} products from ${name}: ${categories.map(c => c.name.toLowerCase()).join(', ')}.`;
    canonical = `${base}/shop${page > 1 ? `?page=${page}` : ''}`;
    content = `<h1>Shop</h1>${productList(products, base)}`;
  } else if (PAGE_TITLES[a] && parts.length === 1) {
    title = `${PAGE_TITLES[a]} – ${name}`;
    const first = pages[a] ? (pages[a].match(/<p>([\s\S]*?)<\/p>/) || [])[1] : '';
    description = first ? clip(first.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim(), 158) : `${PAGE_TITLES[a]} – ${name}.`;
    if (!pages[a] && !['contact', 'imprint'].includes(a)) robots = 'noindex,follow'; // don't index empty pages
    content = `<h1>${esc(PAGE_TITLES[a])}</h1>${pages[a] || ''}`;
  } else if (NOINDEX.has(a) && parts.length === 1) {
    title = `${{ cart: 'Cart', checkout: 'Checkout', wishlist: 'Wishlist', compare: 'Compare', search: 'Search', 'order-complete': 'Order complete', 'order-received': 'Order received' }[a]} – ${name}`;
    robots = 'noindex,follow';
  } else notFound();

  const head = [
    `<title>${esc(title)}</title>`,
    description ? `<meta name="description" content="${esc(description)}">` : '',
    `<meta name="robots" content="${robots}">`,
    status === 200 ? `<link rel="canonical" href="${esc(canonical)}">` : '',
    `<meta property="og:site_name" content="${esc(name)}">`,
    `<meta property="og:type" content="${type}">`,
    `<meta property="og:title" content="${esc(title)}">`,
    description ? `<meta property="og:description" content="${esc(description)}">` : '',
    `<meta property="og:url" content="${esc(canonical)}">`,
    image ? `<meta property="og:image" content="${esc(image)}">` : '',
    `<meta name="twitter:card" content="${image ? 'summary_large_image' : 'summary'}">`,
    ...lds.map(ld),
  ].filter(Boolean).join('\n');
  return { status, head, content };
}

export function renderPage(template, pathname, search, base, catalogue, site) {
  const m = pageMeta(pathname, search, base, catalogue, site);
  const html = template
    .replace(/<title>[\s\S]*?<\/title>\s*<!--SEO-->/, m.head)
    .replace('<!--CONTENT-->', `<div class="wrap page seo-content">${m.content}</div>`);
  return { status: m.status, html };
}

export const robotsTxt = base => `User-agent: *
Allow: /
Disallow: /admin.html
Disallow: /admin/
Disallow: /api/
Disallow: /cart
Disallow: /checkout
Disallow: /wishlist
Disallow: /compare
Disallow: /search
Disallow: /order-complete
Disallow: /order-received

Sitemap: ${base}/sitemap.xml
`;

export function sitemapXml(base, catalogue, site) {
  const today = new Date().toISOString().slice(0, 10);
  const urls = [
    ['/', '1.0'], ['/shop', '0.9'],
    ...catalogue.categories.map(c => [`/product-category/${c.slug}`, '0.8']),
    ...catalogue.products.map(p => [`/product/${p.slug}`, '0.7']),
    ...Object.keys(PAGE_TITLES).filter(k => site.pages[k] || ['contact', 'imprint'].includes(k)).map(k => [`/${k}`, '0.3']),
  ];
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map(([u, pr]) => `  <url><loc>${esc(base + u)}</loc><lastmod>${today}</lastmod><priority>${pr}</priority></url>`).join('\n')}
</urlset>
`;
}
