(() => {
  'use strict';
  const { products, categories } = window.CATALOGUE;
  const STORE = window.STORE;
  const main = document.getElementById('main');

  // ---------- language ----------
  // English lives at /, other languages at /de/, /fr/, ... Their texts come from js/i18n/<code>.js,
  // which the server adds to the page as window.I18N. Missing texts fall back to English.
  const LANGS = STORE.languages || { en: 'English' };
  const LANG = (() => { const m = location.pathname.match(/^\/([a-z]{2})(?=\/|$)/); return m && m[1] !== 'en' && LANGS[m[1]] ? m[1] : 'en'; })();
  const PRE = LANG === 'en' ? '' : '/' + LANG;
  const I18N = window.I18N && window.I18N.lang === LANG ? window.I18N : {};
  const UI = I18N.ui || {};
  // English plural forms; other languages give theirs as { one, few, many, other } objects.
  const EN_PLURALS = {
    '{n} products': { one: '{n} product', other: '{n} products' },
    'Showing {first}–{last} of {n} results': { one: 'Showing {first}–{last} of {n} result', other: 'Showing {first}–{last} of {n} results' },
    'Open cart, {n} items': { one: 'Open cart, {n} item', other: 'Open cart, {n} items' },
    '{n} options': { one: '{n} option', other: '{n} options' },
    'Please pay within {n} days.': { one: 'Please pay within {n} day.', other: 'Please pay within {n} days.' },
  };
  let pluralOf = n => (n === 1 ? 'one' : 'other');
  try { const pr = new Intl.PluralRules(LANG); pluralOf = n => pr.select(n); } catch { /* old browser */ }
  // t(text, vars) returns the text in the page's language. Translations are trusted HTML
  // from the repository; escape any shop data (product names etc.) before passing it in.
  function t(s, v) {
    let r = UI[s] != null ? UI[s] : EN_PLURALS[s] != null ? EN_PLURALS[s] : s;
    if (typeof r === 'object') r = r[pluralOf(+(v && v.n))] || r.other || s;
    return v ? String(r).replace(/\{(\w+)\}/g, (m, k) => (k in v ? v[k] : m)) : r;
  }
  const lower = s => String(s).toLocaleLowerCase(LANG);
  const tOpt = name => { const o = t(name || 'Option'); return { option: lower(o), Option: o }; };
  // Adds the language prefix to an internal link: /shop -> /de/shop.
  const SKIP = /^\/(admin|api|images|css|js)(\/|\.|$)|^\/(favicon|robots|sitemap)/;
  const L = h => (!PRE || typeof h !== 'string' || !h.startsWith('/') || h.startsWith('//') || h === PRE || h.startsWith(PRE + '/') || h.startsWith(PRE + '?') || SKIP.test(h))
    ? h : h === '/' ? PRE : h.startsWith('/?') ? PRE + h.slice(1) : PRE + h;
  if (PRE) {
    const fix = () => document.querySelectorAll('a[href^="/"]:not([data-lang-link])').forEach(a => { const h = a.getAttribute('href'), n = L(h); if (n !== h) a.setAttribute('href', n); });
    let queued = false;
    new MutationObserver(() => { if (!queued) { queued = true; queueMicrotask(() => { queued = false; fix(); }); } }).observe(document.body, { childList: true, subtree: true });
    fix();
  }
  // A product's translation is used only while its English text is unchanged, so edited prices,
  // sizes or specs never show up in an out-of-date translation.
  const hash = s => { let h = 2166136261; for (const ch of String(s)) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); };
  for (const p of products) {
    const tr = (I18N.products || {})[p.slug];
    if (tr && tr.h === hash([p.name, p.short || '', p.description || ''].join('\n'))) {
      if (tr.name) p.name = tr.name;
      if (tr.short) p.short = tr.short;
      if (tr.description) p.description = tr.description;
    }
  }
  const bySlug = Object.fromEntries(products.map(p => [p.slug, p]));
  const byId = Object.fromEntries(products.map(p => [p.id, p]));
  const groups = [...new Set(products.map(p => p.group))];
  const gName = g => t(g);   // product group, e.g. "Pool cover"
  const cName = c => t(c);   // category, e.g. "Ice Bath"

  // ---------- helpers ----------
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let eur;
  try { eur = new Intl.NumberFormat(LANG === 'en' ? 'en-IE' : LANG, { style: 'currency', currency: 'EUR' }); } catch { eur = new Intl.NumberFormat('en-IE', { style: 'currency', currency: 'EUR' }); }
  const money = n => eur.format(n);
  const FREE = !!(STORE.shipping && STORE.shipping.freeEU);
  const catSlug = name => (categories.find(c => c.name === name) || {}).slug;
  const store = {
    get(k, d) { try { const v = localStorage.getItem('ps_' + k); return v ? JSON.parse(v) : d; } catch { return d; } },
    set(k, v) { try { localStorage.setItem('ps_' + k, JSON.stringify(v)); } catch { /* storage unavailable */ } },
  };
  // In-memory state uses product ids; localStorage keeps product slugs, so a saved cart
  // still points at the right products after the catalogue is re-uploaded.
  const idOf = s => bySlug[s] && bySlug[s].id;
  // Options (e.g. sizes): a product with options is bought per option, at that option's price.
  const opts = p => (p && p.options) || [];
  const optOf = (p, key) => opts(p).find(o => o.key === key);
  const buyable = (p, key) => opts(p).length ? !!optOf(p, key) : !p.isRange;
  const lineKey = (id, opt) => id + '_' + (opt || '');
  const state = {
    cart: store.get('cart_v2', []).map(i => { const p = bySlug[i.slug]; return p && !i.opt && opts(p).length === 1 ? { ...i, opt: opts(p)[0].key } : i; })
      .filter(i => bySlug[i.slug] && i.qty > 0 && buyable(bySlug[i.slug], i.opt))
      .map(i => ({ id: idOf(i.slug), opt: opts(bySlug[i.slug]).length ? i.opt : '', qty: Math.min(99, i.qty | 0) })),
    wishlist: store.get('wishlist_v2', []).map(idOf).filter(Boolean),
    compare: store.get('compare_v2', []).map(idOf).filter(Boolean),
  };
  const save = k => {
    const v = k === 'cart' ? state.cart.map(i => ({ slug: byId[i.id].slug, opt: i.opt, qty: i.qty })) : state[k].map(id => byId[id].slug);
    store.set(k + '_v2', v); updateBadges();
  };
  let checkoutMode = 'unknown'; // 'off' | 'test' | 'live', from /api/status
  fetch('/api/status').then(r => r.json()).then(d => { checkoutMode = d.checkout; if (/^(checkout|cart)$/.test(parseHash().parts[0] || '')) render(); })
    .catch(() => { checkoutMode = 'off'; });

  // Error messages from the server, by code, so they can be shown in the page's language.
  const ERRORS = {
    empty: 'Your cart is empty.',
    unavailable: 'A product in your cart is no longer available. Please review your cart.',
    quantity: 'Invalid quantity.',
    option: 'Please choose a {option} for {name}.',
    not_online: "{name} can't be bought online yet. Please contact us to order.",
    prices: 'Prices have changed since you added these items. Please review your cart.',
    rate: 'Too many requests. Please wait a minute and try again.',
    details: 'Please check your details and try again.',
    order_limit: 'Too many orders from this connection in the last hour. Please contact us to place more orders.',
    payment_off: "Online payment isn't available yet.",
    payment_failed: "We couldn't start the payment. Please try again in a moment.",
    failed: 'Your order could not be placed.',
  };
  const errText = (d, fallback) => {
    if (d && d.code && ERRORS[d.code]) {
      const p = d.slug && bySlug[d.slug];
      return t(ERRORS[d.code], { name: p ? p.name : (d.name || ''), ...tOpt(p && p.optionName) });
    }
    return (d && d.error) || fallback;
  };

  const ICONS = {
    Pool: '<svg viewBox="0 0 48 48" aria-hidden="true"><ellipse cx="24" cy="30" rx="18" ry="7"/><path d="M6 30V20c0-3.9 8-7 18-7s18 3.1 18 7v10"/><path d="M12 24c3 2 6 2 9 0s6-2 9 0 6 2 9 0"/></svg>',
    'Pool with integrated seating': '<svg viewBox="0 0 48 48" aria-hidden="true"><rect x="6" y="14" width="36" height="22" rx="5"/><path d="M10 30h28M12 24c3 2 6 2 9 0s6-2 9 0"/></svg>',
    'Pool cover': '<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M5 28c6-10 32-10 38 0"/><ellipse cx="24" cy="32" rx="18" ry="5"/></svg>',
    'Ice bath': '<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M10 18h28v16a6 6 0 0 1-6 6H16a6 6 0 0 1-6-6z"/><path d="M24 6v8M20 8l8 4M28 8l-8 4"/></svg>',
    'Inflatable furniture': '<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M8 34V22a5 5 0 0 1 10 0v4h12v-4a5 5 0 0 1 10 0v12z"/><path d="M8 34h32"/></svg>',
    'Pool equipment': '<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M16 6v30M32 6v30M16 14h16M16 24h16"/><path d="M10 40c4 2 8 2 12 0s8-2 12 0"/></svg>',
  };
  const placeholder = (p, big) => `<div class="ph" role="img" aria-label="${esc(t('No image available for {name}', { name: p.name }))}"><div>${ICONS[p.group] || ICONS.Pool}${big ? `<span>${t('Image coming soon')}</span>` : ''}</div></div>`;
  const hasImg = p => p.images && p.images.length > 0;
  // Main image, or the placeholder when the CSV has none for this product.
  const thumb = (p, alt = '') => hasImg(p)
    ? `<div class="img-box"><img src="${esc(imgUrl(p.images[0]))}" alt="${esc(alt)}" loading="lazy" data-slug="${p.slug}"></div>`
    : placeholder(p);
  const imgAlt = (p, i, n) => n > 1 ? t('{name}, image {i} of {n}', { name: p.name, i, n }) : p.name;
  function gallery(p) {
    if (!hasImg(p)) return placeholder(p, true);
    const imgs = p.images;
    return `<div class="gallery">
      <div class="img-box main"><img id="gallery-main" src="${esc(imgUrl(imgs[0]))}" alt="${esc(imgAlt(p, 1, imgs.length))}" data-slug="${p.slug}"></div>
      ${imgs.length > 1 ? `<ul class="thumbs" aria-label="${esc(t('Product images'))}">${imgs.map((src, i) => `<li><button type="button" class="thumb" data-gallery="${i}" aria-label="${esc(t('Show image {i} of {n}', { i: i + 1, n: imgs.length }))}" aria-pressed="${i === 0}"><img src="${esc(imgUrl(src))}" alt="" loading="lazy" data-slug="${p.slug}"></button></li>`).join('')}</ul>` : ''}
    </div>`;
  }

  const priceHTML = p => p.isRange
    ? `<span class="price">${money(p.min)} – ${money(p.max)}</span>`
    : `<span class="price">${money(p.min)}</span>`;
  const fromPrice = p => p.isRange ? t('from {price}', { price: money(p.min) }) : money(p.min);

  const wishIcon = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/></svg>';
  const cmpIcon = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4v16M17 4v16M3 8h8M13 16h8"/></svg>';
  const toggles = p => `<button class="toggle-btn wish" data-wish="${p.id}" aria-pressed="${state.wishlist.includes(p.id)}" aria-label="${esc(t('Wishlist: {name}', { name: p.name }))}">${wishIcon}</button>
          <button class="toggle-btn" data-cmp="${p.id}" aria-pressed="${state.compare.includes(p.id)}" aria-label="${esc(t('Compare: {name}', { name: p.name }))}">${cmpIcon}</button>`;

  function card(p) {
    const many = opts(p).length > 1;
    const buy = many ? `<a class="btn sm" href="/product/${p.slug}">${t('Choose {option}', tOpt(p.optionName))}</a>`
      : p.isRange && !opts(p).length ? `<a class="btn sm ghost" href="/product/${p.slug}">${t('View options')}</a>`
      : `<button class="btn sm" data-add="${p.id}"${opts(p).length ? ` data-opt="${opts(p)[0].key}"` : ''}>${t('Add to cart')}</button>`;
    return `<li><article class="card">
      <a class="media" href="/product/${p.slug}" tabindex="-1" aria-hidden="true">${thumb(p)}${many || p.isRange ? `<span class="tag">${t('Options')}</span>` : ''}</a>
      <div class="body">
        <p class="cats">${esc(gName(p.group))}</p>
        <h3><a href="/product/${p.slug}">${esc(p.name)}</a></h3>
        ${priceHTML(p)}
        <div class="actions">
          ${buy}
          ${toggles(p)}
        </div>
      </div></article></li>`;
  }

  const crumbs = items => `<nav class="crumbs wrap" aria-label="${esc(t('Breadcrumb'))}"><ol>${items.map((it, i) =>
    i === items.length - 1 ? `<li aria-current="page">${esc(it[0])}</li>` : `<li><a href="${it[1]}">${esc(it[0])}</a></li>`).join('')}</ol></nav>`;
  const HOME = () => [t('Home'), '/'];

  // Routes use real paths (/product/slug, /de/product/slug) so search engines can index every page.
  function parseHash() {
    let path = location.pathname;
    if (PRE && (path === PRE || path.startsWith(PRE + '/'))) path = path.slice(PRE.length) || '/';
    return { parts: path.split('/').filter(Boolean).map(decodeURIComponent), params: new URLSearchParams(location.search) };
  }
  function navigate(url) { history.pushState({}, '', L(url)); render(); }
  // Old #/ links (bookmarks, shared links) move to the matching real path.
  if (location.hash.startsWith('#/')) history.replaceState({}, '', L(location.hash.slice(1)));
  const imgUrl = src => /^https?:\/\//i.test(src) ? src : '/' + String(src).replace(/^\/+/, '');

  // Page title, description, canonical link and robots tag, kept in step with the server-rendered ones.
  function setHead({ title, description, robots = 'index,follow' }) {
    document.title = title;
    const meta = (sel, attr, val) => { let el = document.head.querySelector(sel); if (!el) { el = document.createElement(sel.startsWith('link') ? 'link' : 'meta'); const m = sel.match(/\[(\w+)="([^"]+)"\]/); el.setAttribute(m[1], m[2]); document.head.append(el); } el.setAttribute(attr, val); };
    if (description) { meta('meta[name="description"]', 'content', description); meta('meta[property="og:description"]', 'content', description); }
    meta('meta[property="og:title"]', 'content', title);
    meta('meta[name="robots"]', 'content', robots);
    const { parts, params } = parseHash();
    const listing = parts[0] === 'product-category' || (parts[0] === 'shop' && parts.length === 1);
    meta('link[rel="canonical"]', 'href', location.origin + location.pathname + (listing && params.get('page') ? '?page=' + params.get('page') : ''));
  }
  const clip = (s, n) => s.length <= n ? s : s.slice(0, n - 1).replace(/\s+\S*$/, '') + '…';
  const deliveryPhrase = () => FREE ? t('Free delivery to all EU countries.') : t('Delivery to EU countries.');
  function headFor(a, b) {
    const name = STORE.name, tagline = t(STORE.tagline);
    if (!a) return { title: `${name} – ${tagline}`, description: `${tagline}. ${deliveryPhrase()}` };
    if (a === 'product') {
      const p = bySlug[b];
      if (!p) return { title: `${t('Page not found')} – ${name}`, robots: 'noindex' };
      return { title: `${p.name} – ${name}`, description: p.short ? clip(p.short, 158) : `${p.name}: ${gName(p.group)}, ${fromPrice(p)}. ${deliveryPhrase()}` };
    }
    if (a === 'product-category') {
      const c = categories.find(x => x.slug === b);
      return c ? { title: `${cName(c.name)} – ${name}`, description: `${cName(c.name)} – ${name}. ${deliveryPhrase()}` } : { title: `${t('Page not found')} – ${name}`, robots: 'noindex' };
    }
    if (a === 'shop') return { title: `${t('Shop all products')} – ${name}`, description: `${name}: ${categories.map(c => cName(c.name)).join(', ')}. ${deliveryPhrase()}` };
    if (PAGE_TITLES[a]) {
      const first = (pageHTML(a).match(/<p>([\s\S]*?)<\/p>/) || [])[1];
      return { title: `${t(PAGE_TITLES[a])} – ${name}`, description: first ? clip(first.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim(), 158) : `${t(PAGE_TITLES[a])} – ${name}.` };
    }
    return { title: document.title, robots: 'noindex,follow' }; // search, cart, checkout, wishlist, compare, order pages
  }
  const setParams = (base, params) => { const s = params.toString(); return base + (s ? '?' + s : ''); };

  // ---------- views ----------
  const TRUST_ICONS = {
    truck: '<path d="M3 6h11v9H3zM14 9h4l3 3v3h-7z"/><circle cx="7" cy="17" r="2"/><circle cx="17" cy="17" r="2"/>',
    card: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18M7 15h4"/>',
    back: '<path d="M9 14 4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/>',
    shield: '<path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z"/><path d="m9 12 2 2 4-4"/>',
  };
  const icon = n => `<svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${TRUST_ICONS[n]}</svg>`;

  // Home page. Banner and feature images are set in js/config.js (home); without them the
  // banner shows a colour gradient and the Drop Stitch section uses a product photo.
  // Review helpers: month and year in the visitor's language, and a star rating read out as "Rating: 4 out of 5".
  const month = d => { const m = /^(\d{4})-(\d{2})/.exec(d || ''); if (!m) return ''; try { return new Intl.DateTimeFormat(LANG === 'en' ? 'en-IE' : LANG, { month: 'long', year: 'numeric' }).format(new Date(+m[1], +m[2] - 1, 1)); } catch { return d; } };
  const stars = n => { n = Math.max(0, Math.min(5, Math.round(+n || 0))); return n ? `<div class="stars" role="img" aria-label="${esc(t('Rating: {n} out of 5', { n }))}"><span aria-hidden="true">${'★'.repeat(n)}<span class="off">${'★'.repeat(5 - n)}</span></span></div>` : ''; };
  function viewHome() {
    const H = STORE.home || {};
    const firstImg = list => { const p = list.find(hasImg); return p ? imgUrl(p.images[0]) : ''; };
    const tiles = categories.filter(c => c.slug !== 'accessories').map(c => {
      const src = firstImg(products.filter(p => p.categories.includes(c.name)));
      return `<a class="cat-tile${src ? ' has-img' : ''}" href="/product-category/${c.slug}">${src ? `<img src="${esc(src)}" alt="" loading="lazy">` : ''}
        <span class="cat-label"><strong>${esc(cName(c.name))}</strong></span></a>`;
    }).join('');
    const featured = products.slice(0, 8);
    const gallery = Array.isArray(H.gallery) ? H.gallery.filter(Boolean) : [];
    const featureImg = H.featureImage ? imgUrl(H.featureImage) : firstImg([bySlug['drop-stitch-inflatable-round-pool'], ...products].filter(Boolean));
    const heroStyle = [H.heroImage && `--hero:url('${imgUrl(H.heroImage)}')`, H.heroImageMobile && `--hero-m:url('${imgUrl(H.heroImageMobile)}')`].filter(Boolean).join(';');
    const trust = [['truck', FREE ? t('Free delivery to all 27 EU countries') : t('Delivery to all EU countries')],
      ['card', t('Pay by card or bank transfer')], ['back', t('14-day right of withdrawal')], ['shield', t('2-year legal guarantee')]];
    const points = [[t('Firm and stable'), t('Inflated walls and seats stay rigid and keep their shape.')],
      [t('Packs small'), t('Let the air out and it folds down to fit in a car boot or cupboard.')],
      [t('Quick to set up'), t('No building work and no special tools: just inflate and fill.')]];
    const steps = [[t('Unpack and inflate'), t('Lay the pool flat on level ground and inflate the walls with an electric pump.')],
      [t('Add filtration'), t('Connect a sand filter to keep the water clean and clear.')],
      [t('Fill and enjoy'), t('Fill with water, cover it between swims and enjoy the summer.')]];
    const faq = [[t('How much does delivery cost?'), FREE ? t('Delivery is free to all 27 EU countries. We email you when your order ships.') : t('Delivery to EU countries; shipping is calculated at checkout.')],
      [t('How can I pay?'), t('By card and other online methods through Stripe, or by bank transfer.')],
      [t('Can I return a product?'), t('Yes. You have 14 days to withdraw from your purchase without giving a reason.')],
      [t('Do I need tools to set up a pool?'), t('No special tools are needed. Everything required is included, with step-by-step instructions. An electric pump makes inflating quicker.')],
      [t('Which size should I choose?'), t('Each pool page has a size table with the dimensions and the recommended number of people. Contact us if you are unsure.')]];
    return `
      <section class="hero hero-banner${H.heroImage ? ' has-img' : ''}"${heroStyle ? ` style="${esc(heroStyle)}"` : ''}><div class="wrap">
        <h1>${t('Inflatable pools, built to last')}</h1>
        <p>${t('Rigid Drop Stitch walls and a quick set-up, without any building work.')}${FREE ? ' ' + t('Free delivery to all 27 EU countries.') : ''}</p>
        <div class="hero-btns"><a class="btn" href="/product-category/pools">${t('View pools')}</a>
        <a class="btn ghost" href="/shop">${t('Shop all products')}</a></div>
      </div></section>
      <section class="trust"><ul class="wrap">${trust.map(([i, s]) => `<li>${icon(i)}<span>${s}</span></li>`).join('')}</ul></section>
      <section class="section"><div class="wrap">
        <div class="section-head"><h2>${t('Shop by category')}</h2></div>
        <div class="cat-tiles">${tiles}</div>
      </div></section>
      <section class="section soft"><div class="wrap">
        <div class="section-head"><h2>${t('Our products')}</h2><a href="/shop">${t('Shop all products')} →</a></div>
        <ul class="grid">${featured.map(card).join('')}</ul>
      </div></section>
      <section class="section"><div class="wrap split">
        ${featureImg ? `<div class="split-img"><img src="${esc(featureImg)}" alt="" loading="lazy"></div>` : ''}
        <div class="split-text">
          <h2>${t('Why Drop Stitch?')}</h2>
          <p>${t('Thousands of fine threads join the two outer layers, so the walls are firm when inflated and pack small when empty.')}</p>
          <ol class="points">${points.map(([h, p]) => `<li><h3>${h}</h3><p>${p}</p></li>`).join('')}</ol>
          <a class="btn" href="/product-category/pools">${t('View pools')}</a>
        </div>
      </div></section>
      <section class="section soft"><div class="wrap">
        <div class="section-head center"><h2>${t('Swimming in three steps')}</h2></div>
        ${H.video ? `<div class="steps-video"><video muted loop playsinline preload="none" aria-hidden="true" tabindex="-1" data-src="${esc(imgUrl(H.video))}"></video></div>` : ''}
        <ol class="steps">${steps.map(([h, p]) => `<li><h3>${h}</h3><p>${p}</p></li>`).join('')}</ol>
      </div></section>
      ${gallery.length ? `<section class="section gallery-sec"><div class="wrap">
        <div class="section-head"><h2 id="gallery-title">${t('Gallery')}</h2><div class="strip-nav">
          <button type="button" class="icon-btn" data-strip="-1" aria-label="${esc(t('Previous photos'))}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 6-6 6 6 6"/></svg></button>
          <button type="button" class="icon-btn" data-strip="1" aria-label="${esc(t('Next photos'))}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg></button>
        </div></div></div>
        <div class="gallery-strip" role="region" aria-labelledby="gallery-title" tabindex="0">${gallery.map(src => `<img src="${esc(imgUrl(src))}" alt="" loading="lazy" decoding="async">`).join('')}</div>
      </section>` : ''}
      <div id="reviews-slot"></div>
      <section class="cta-band"><div class="wrap">
        <div><h2>${t('Ready to dive in?')}</h2><p>${t('Find the right size for your garden.')}${FREE ? ' ' + t('Free delivery to all EU countries.') : ''}</p></div>
        <a class="btn" href="/shop">${t('Shop all products')}</a>
      </div></section>
      <section class="section"><div class="wrap faq">
        <h2>${t('Frequently asked questions')}</h2>
        ${faq.map(([q, a]) => `<details><summary>${q}</summary><p>${a}</p></details>`).join('')}
        <p class="faq-more">${t('See <a href="/shipping">shipping</a> and <a href="/returns">returns</a>.')}</p>
      </div></section>`;
  }

  function filterSort(list, params) {
    const q = lower((params.get('q') || '').trim());
    const gs = params.getAll('group');
    const min = parseFloat(params.get('min')), max = parseFloat(params.get('max'));
    const type = params.get('type');
    let out = list.filter(p =>
      (!q || lower([p.name, p.group, gName(p.group), ...p.categories, ...p.categories.map(cName)].join(' ')).includes(q)) &&
      (!gs.length || gs.includes(p.group)) &&
      (isNaN(min) || p.max >= min) && (isNaN(max) || p.min <= max) &&
      (!type || (type === 'fixed' ? !p.isRange : p.isRange)));
    const sort = params.get('sort') || 'default';
    const cmp = { name: (a, b) => a.name.localeCompare(b.name, LANG), 'price-asc': (a, b) => a.min - b.min, 'price-desc': (a, b) => b.max - a.max }[sort];
    if (cmp) out = [...out].sort(cmp);
    return out;
  }

  function viewShop(base, title, list, params, crumbTrail) {
    const per = STORE.perPageOptions.includes(+params.get('per')) ? +params.get('per') : STORE.defaultPerPage;
    const filtered = filterSort(list, params);
    const pages = Math.max(1, Math.ceil(filtered.length / per));
    const page = Math.min(pages, Math.max(1, parseInt(params.get('page'), 10) || 1));
    const shown = filtered.slice((page - 1) * per, page * per);
    const view = params.get('view') === 'list' ? 'list' : 'grid';
    const withP = (k, v) => { const p = new URLSearchParams(params); v == null ? p.delete(k) : p.set(k, v); if (k !== 'page') p.delete('page'); return setParams(base, p); };
    const pageLink = n => { const p = new URLSearchParams(params); n === 1 ? p.delete('page') : p.set('page', n); return setParams(base, p); };
    const sel = (k, v) => (params.get(k) || '') === v ? ' selected' : '';
    const current = base.startsWith('/product-category/') ? base.split('/')[2] : (base === '/shop' ? 'all' : '');

    const catList = `<li><a href="/shop"${current === 'all' ? ' aria-current="page"' : ''}><span>${t('All products')}</span></a></li>` +
      categories.map(c => `<li><a href="/product-category/${c.slug}"${current === c.slug ? ' aria-current="page"' : ''}><span>${esc(cName(c.name))}</span></a></li>`).join('');
    const groupChecks = groups.map(g => `<label class="check"><input type="checkbox" name="group" value="${esc(g)}"${params.getAll('group').includes(g) ? ' checked' : ''}> ${esc(gName(g))}</label>`).join('');
    const pag = pages > 1 ? `<nav aria-label="${esc(t('Pagination'))}"><ul class="pagination">
        ${page > 1 ? `<li><a href="${pageLink(page - 1)}" aria-label="${esc(t('Previous page'))}">←</a></li>` : ''}
        ${Array.from({ length: pages }, (_, i) => i + 1).map(n => `<li><a href="${pageLink(n)}"${n === page ? ' aria-current="page"' : ''} aria-label="${esc(t('Page {n}', { n }))}">${n}</a></li>`).join('')}
        ${page < pages ? `<li><a href="${pageLink(page + 1)}" aria-label="${esc(t('Next page'))}">→</a></li>` : ''}
      </ul></nav>` : '';

    return `${crumbs(crumbTrail)}
      <div class="wrap"><h1 style="margin-top:1rem">${esc(title)}</h1></div>
      <div class="wrap shop">
        <aside>
          <button class="btn ghost sm filters-toggle" aria-expanded="false" aria-controls="filters">${t('Filters')}</button>
          <form class="filters" id="filters" data-base="${esc(base)}">
            <h2>${t('Categories')}</h2><ul>${catList}</ul>
            <h2>${t('Product type')}</h2>${groupChecks}
            <h2>${t('Price (€)')}</h2>
            <div class="price-inputs">
              <label class="sr-only" for="pmin">${t('Minimum price')}</label><input id="pmin" name="min" type="number" min="0" step="1" placeholder="${esc(t('Min'))}" value="${esc(params.get('min') || '')}">
              <span>–</span>
              <label class="sr-only" for="pmax">${t('Maximum price')}</label><input id="pmax" name="max" type="number" min="0" step="1" placeholder="${esc(t('Max'))}" value="${esc(params.get('max') || '')}">
            </div>
            <h2>${t('Pricing')}</h2>
            <label class="check"><input type="radio" name="type" value=""${!params.get('type') ? ' checked' : ''}> ${t('All')}</label>
            <label class="check"><input type="radio" name="type" value="fixed"${params.get('type') === 'fixed' ? ' checked' : ''}> ${t('Single price')}</label>
            <label class="check"><input type="radio" name="type" value="range"${params.get('type') === 'range' ? ' checked' : ''}> ${t('Has options (price range)')}</label>
            ${params.get('q') ? `<input type="hidden" name="q" value="${esc(params.get('q'))}">` : ''}
            <button class="btn sm" type="submit">${t('Apply filters')}</button>
            <a class="btn ghost sm" href="${base}${params.get('q') ? '?q=' + encodeURIComponent(params.get('q')) : ''}" style="margin-top:.5rem;width:100%">${t('Clear')}</a>
          </form>
        </aside>
        <section aria-labelledby="results-label">
          <div class="toolbar">
            <p class="result-count${filtered.length ? ' sr-only' : ''}" id="results-label">${filtered.length ? esc(title) : t('No products match')}</p>
            <div class="controls">
              <label>${t('Sort')} <select data-param="sort">
                <option value="default"${sel('sort', '')}${sel('sort', 'default')}>${t('Default')}</option>
                <option value="name"${sel('sort', 'name')}>${t('Name A–Z')}</option>
                <option value="price-asc"${sel('sort', 'price-asc')}>${t('Price: low to high')}</option>
                <option value="price-desc"${sel('sort', 'price-desc')}>${t('Price: high to low')}</option>
              </select></label>
              <label>${t('Show')} <select data-param="per">${STORE.perPageOptions.map(n => `<option value="${n}"${n === per ? ' selected' : ''}>${n}</option>`).join('')}</select></label>
              <div class="view-toggle" role="group" aria-label="${esc(t('Layout'))}">
                <button data-href="${withP('view', null)}" aria-pressed="${view === 'grid'}">${t('Grid')}</button>
                <button data-href="${withP('view', 'list')}" aria-pressed="${view === 'list'}">${t('List')}</button>
              </div>
            </div>
          </div>
          ${shown.length ? `<ul class="grid ${view}">${shown.map(card).join('')}</ul>` : `<div class="empty"><p>${t('No products match these filters.')}</p><a class="btn" href="${base}">${t('Clear filters')}</a></div>`}
          ${pag}
        </section>
      </div>`;
  }

  function viewProduct(slug) {
    const p = bySlug[slug];
    if (!p) return viewNotFound();
    const primary = p.categories.find(c => c !== 'Accessories') || p.categories[0];
    const related = products.filter(x => x.id !== p.id && (x.group === p.group || x.categories.includes(primary))).slice(0, 4);
    const os = opts(p), on = tOpt(p.optionName);
    const qtyBox = `<div class="qty"><button type="button" data-step="-1" aria-label="${esc(t('Decrease quantity'))}">−</button><label class="sr-only" for="qty">${t('Quantity')}</label><input id="qty" type="number" min="1" max="99" value="1" inputmode="numeric"><button type="button" data-step="1" aria-label="${esc(t('Increase quantity'))}">+</button></div>`;
    const buy = os.length > 1
      ? `<div class="opt-pick"><label for="opt">${esc(on.Option)}</label>
           <select id="opt" data-opt-select>${os.map(o => `<option value="${o.key}">${esc(o.label)} – ${money(o.price)}</option>`).join('')}</select>
           <p class="opt-price">${t('Price')}: <b id="opt-price">${money(os[0].price)}</b></p></div>
         <div class="buy">${qtyBox}<button class="btn" data-add="${p.id}" data-qty-from="qty" data-opt-from="opt">${t('Add to cart')}</button>`
      : os.length === 1
      ? `<p class="opt-one">${esc(on.Option)}: <b>${esc(os[0].label)}</b></p>
         <div class="buy">${qtyBox}<button class="btn" data-add="${p.id}" data-qty-from="qty" data-opt="${os[0].key}">${t('Add to cart')}</button>`
      : p.isRange
      ? `<p class="notice">${t('This product comes in several options priced from {min} to {max}. Online ordering for this product is coming soon; please <a href="/contact">contact us</a> to order.', { min: money(p.min), max: money(p.max) })}</p>
         <div class="buy"><a class="btn" href="/contact">${t('Contact us to order')}</a>`
      : `<div class="buy">${qtyBox}<button class="btn" data-add="${p.id}" data-qty-from="qty">${t('Add to cart')}</button>`;
    return `${crumbs([HOME(), [t('Shop'), '/shop'], [cName(primary), '/product-category/' + catSlug(primary)], [p.name]])}
      <div class="wrap product">
        <div>${gallery(p)}</div>
        <div>
          <h1>${esc(p.name)}</h1>
          ${priceHTML(p)}
          ${p.short ? `<p class="short-desc">${esc(p.short)}</p>` : ''}
          ${buy}
            ${toggles(p)}
          </div>
          ${FREE ? `<ul class="usps"><li>${t('Free delivery to all EU countries')}</li><li>${t('Pay by card or bank transfer')}</li><li>${t('14-day right of withdrawal')}</li></ul>` : ''}
          <ul class="meta">
            <li><b>${t('Product type')}</b><span>${esc(gName(p.group))}</span></li>
            <li><b>${t('Categories')}</b><span>${p.categories.map(c => `<a href="/product-category/${catSlug(c)}">${esc(cName(c))}</a>`).join(', ')}</span></li>
            <li><b>${t('Price')}</b><span>${p.isRange ? `${money(p.min)} – ${money(p.max)} (${t('depends on {option}', on)})` : money(p.min)}</span></li>
          </ul>
          <div class="accordion">
            <h3><button aria-expanded="true" aria-controls="acc-desc" id="acc-desc-btn">${t('Description')}</button></h3>
            <div class="panel desc" id="acc-desc" role="region" aria-labelledby="acc-desc-btn">${p.description /* cleaned to safe tags when the catalogue is built */ || `<p>${esc(p.name)} – ${esc(gName(p.group))}. ${t('For details about this product, please <a href="/contact">contact us</a>.')}</p>`}</div>
            <h3><button aria-expanded="false" aria-controls="acc-info" id="acc-info-btn">${t('Additional information')}</button></h3>
            <div class="panel" id="acc-info" role="region" aria-labelledby="acc-info-btn" hidden>
              <p>${t('Prices are in euros and include VAT where applicable.')} ${FREE ? t('Free delivery to all 27 EU countries.') : t('Delivery to EU countries; shipping is calculated at checkout.')} ${t('Pay by card or bank transfer.')} ${t('See <a href="/shipping">shipping</a> and <a href="/returns">returns</a>.')}</p>
            </div>
          </div>
        </div>
      </div>
      ${related.length ? `<section class="section soft"><div class="wrap"><h2>${t('Related products')}</h2><ul class="grid">${related.map(card).join('')}</ul></div></section>` : ''}`;
  }

  const cartLines = () => state.cart.map(i => {
    const p = byId[i.id], o = optOf(p, i.opt), unit = o ? o.price : p.min;
    return { ...i, p, o, unit, key: lineKey(i.id, i.opt), line: unit * i.qty };
  });
  const optLine = l => l.o ? `<br><small>${esc(tOpt(l.p.optionName).Option)}: ${esc(l.o.label)}</small>` : '';
  const cartTotal = () => cartLines().reduce((s, l) => s + l.line, 0);
  const cartCount = () => state.cart.reduce((s, i) => s + i.qty, 0);

  function viewCart() {
    const lines = cartLines();
    if (!lines.length) return `${crumbs([HOME(), [t('Cart')]])}<div class="wrap empty"><h1>${t('Your cart is empty')}</h1><a class="btn" href="/shop">${t('Go to shop')}</a></div>`;
    return `${crumbs([HOME(), [t('Cart')]])}
      <div class="wrap"><h1 style="margin-top:1rem">${t('Cart')}</h1></div>
      <div class="wrap cart-layout">
        <div class="table-wrap"><table class="cart-table">
          <thead><tr><th>${t('Product')}</th><th>${t('Price')}</th><th>${t('Quantity')}</th><th>${t('Subtotal')}</th><th><span class="sr-only">${t('Remove')}</span></th></tr></thead>
          <tbody>${lines.map(l => `<tr>
            <td class="item"><div class="item-cell"><div class="mini-thumb">${thumb(l.p)}</div><div><a href="/product/${l.p.slug}">${esc(l.p.name)}</a>${optLine(l)}</div></div></td>
            <td>${money(l.unit)}</td>
            <td><div class="qty"><button type="button" data-cart-step="-1" data-id="${l.key}" aria-label="${esc(t('Decrease quantity of {name}', { name: l.p.name }))}">−</button><label class="sr-only" for="q${l.key}">${esc(t('Quantity of {name}', { name: l.p.name }))}</label><input id="q${l.key}" type="number" min="1" max="99" value="${l.qty}" data-cart-qty="${l.key}"><button type="button" data-cart-step="1" data-id="${l.key}" aria-label="${esc(t('Increase quantity of {name}', { name: l.p.name }))}">+</button></div></td>
            <td><b>${money(l.line)}</b></td>
            <td><button class="link-btn" data-remove="${l.key}">${t('Remove')}<span class="sr-only"> ${esc(l.p.name)}${l.o ? ' ' + esc(l.o.label) : ''}</span></button></td>
          </tr>`).join('')}</tbody></table></div>
        <div class="totals">
          <h2>${t('Cart totals')}</h2>
          <div class="row"><span>${t('Subtotal')}</span><span>${money(cartTotal())}</span></div>
          <div class="row"><span>${FREE ? t('Shipping (EU)') : t('Shipping')}</span><span>${FREE ? t('Free') : t('Calculated at checkout')}</span></div>
          <div class="row total"><span>${t('Total')}</span><span>${money(cartTotal())}</span></div>
          <a class="btn" href="/checkout">${t('Proceed to checkout')}</a>
        </div>
      </div>`;
  }

  function viewCheckout() {
    const lines = cartLines();
    const trail = [HOME(), [t('Cart'), '/cart'], [t('Checkout')]];
    if (!lines.length) return `${crumbs(trail)}<div class="wrap page"><h1>${t('Checkout')}</h1><p>${t('Your cart is empty.')} <a href="/shop">${t('Go to shop')}</a>.</p></div>`;
    const status = {
      unknown: '',
      off: `<p class="notice">${t('Online payment isn\'t available yet. Please <a href="/contact">contact us</a> to place an order.')}</p>`,
      test: `<p class="notice">${t('<b>Test mode:</b> payments go to Stripe\'s test environment. Use a Stripe test card; no real money is taken.')}</p>`,
      live: '',
    }[checkoutMode] || '';
    const canPay = checkoutMode === 'test' || checkoutMode === 'live';
    const bank = !!(STORE.bankTransfer && STORE.bankTransfer.enabled);
    const method = state.payMethod && ((state.payMethod === 'card' && canPay) || (state.payMethod === 'bank' && bank)) ? state.payMethod : canPay || !bank ? 'card' : 'bank';
    const choose = bank ? `<fieldset class="pay-methods"><legend>${t('Payment method')}</legend>
        <label class="check"><input type="radio" name="paymethod" value="card"${method === 'card' ? ' checked' : ''}${canPay ? '' : ' disabled'}> <span>${t('<b>Card and other online payment</b> (Stripe)')}${canPay ? '' : ' – ' + t('not available yet')}</span></label>
        <label class="check"><input type="radio" name="paymethod" value="bank"${method === 'bank' ? ' checked' : ''}> <span>${t('<b>Bank transfer</b>: place your order now and pay by transfer. We\'ll email you our bank details and your payment reference.')}</span></label>
      </fieldset>` : '';
    return `${crumbs(trail)}
      <div class="wrap page">
        <h1>${t('Checkout')}</h1>
        ${method === 'card' ? status : ''}
        <div class="table-wrap" style="margin-top:1.5rem"><table><thead><tr><th>${t('Product')}</th><th>${t('Qty')}</th><th>${t('Subtotal')}</th></tr></thead><tbody>
          ${lines.map(l => `<tr><td>${esc(l.p.name)}${optLine(l)}</td><td>${l.qty}</td><td>${money(l.line)}</td></tr>`).join('')}
          <tr><td colspan="2">${FREE ? t('Shipping to the EU') : t('Shipping')}</td><td>${FREE ? t('Free') : t('Calculated on the next page')}</td></tr>
          <tr><th colspan="2">${t('Subtotal')}</th><th>${money(cartTotal())}</th></tr></tbody></table></div>
        ${choose}
        <div id="pay-card"${method === 'card' ? '' : ' hidden'}>
        <p class="hint" style="margin-top:1rem">${t('You\'ll enter your delivery address and pay on Stripe\'s secure payment page. We deliver to EU countries.')}
          ${t('By paying you agree to our <a href="/terms">terms and conditions</a>; see also our <a href="/returns">returns policy</a> and <a href="/privacy">privacy policy</a>.')}</p>
        <p id="checkout-error" class="notice err" role="alert" hidden></p>
        <div class="buy">
          <a class="btn ghost" href="/cart">${t('Back to cart')}</a>
          <button class="btn" id="pay-btn" type="button"${canPay ? '' : ' disabled'}>${t('Continue to secure payment')}</button>
        </div>
        </div>
        ${bank ? bankForm(method === 'bank') : ''}
      </div>`;
  }

  const EU = ['AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU', 'IE', 'IT', 'LV', 'LT', 'LU', 'MT', 'NL', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE'];
  const countryName = (() => { try { const d = new Intl.DisplayNames([LANG], { type: 'region' }); return c => d.of(c); } catch { return c => c; } })();
  function bankForm(show) {
    const f = (id, label, attrs = '', full = false) => `<div class="field${full ? ' full' : ''}"><label for="bt-${id}">${label}</label><input id="bt-${id}" name="${id}" ${attrs}></div>`;
    const optional = ` <small>(${t('optional')})</small>`;
    const countries = EU.map(c => [c, countryName(c)]).sort((a, b) => a[1].localeCompare(b[1], LANG));
    const days = +STORE.bankTransfer.paymentDays;
    return `<form id="bank-form" class="bank-form" novalidate${show ? '' : ' hidden'}>
      <h2>${t('Your details')}</h2>
      <div class="fields">
        ${f('name', t('Full name'), 'required autocomplete="name" maxlength="100"', true)}
        ${f('email', t('Email'), 'type="email" required autocomplete="email" maxlength="200"')}
        ${f('phone', t('Phone') + optional, 'type="tel" autocomplete="tel" maxlength="40"')}
      </div>
      <h2>${t('Delivery address')}</h2>
      <div class="fields">
        ${f('line1', t('Street and house number'), 'required autocomplete="address-line1" maxlength="200"', true)}
        ${f('line2', t('Apartment, building, etc.') + optional, 'autocomplete="address-line2" maxlength="200"', true)}
        ${f('postal_code', t('Postcode'), 'required autocomplete="postal-code" maxlength="20"')}
        ${f('city', t('Town or city'), 'required autocomplete="address-level2" maxlength="100"')}
        <div class="field full"><label for="bt-country">${t('Country')}</label><select id="bt-country" name="country" required autocomplete="country">
          <option value="">${t('Choose a country')}</option>${countries.map(([c, n]) => `<option value="${c}">${esc(n)}</option>`).join('')}</select></div>
        <div class="field full"><label for="bt-note">${t('Note for your order')}${optional}</label><textarea id="bt-note" name="note" rows="3" maxlength="1000"></textarea></div>
      </div>
      <div class="hp" aria-hidden="true"><label for="bt-website">Leave this empty</label><input id="bt-website" name="website" tabindex="-1" autocomplete="off"></div>
      <p class="hint">${t('After you place the order we\'ll email you our bank details and your payment reference.')}${days ? ' ' + t('Please pay within {n} days.', { n: days }) : ''} ${t('We send your order once the payment has arrived.')}${FREE ? ' ' + t('Delivery is free.') : ' ' + t('Any delivery costs will be confirmed in that email.')}</p>
      <label class="check terms"><input type="checkbox" name="terms" required> <span>${t('I have read and agree to the <a href="/terms">terms and conditions</a> and the <a href="/returns">returns policy</a>. See our <a href="/privacy">privacy policy</a> for how we use your details.')}</span></label>
      <p id="bank-error" class="notice err" role="alert" hidden></p>
      <div class="buy">
        <a class="btn ghost" href="/cart">${t('Back to cart')}</a>
        <button class="btn" type="submit" id="bank-btn">${t('Place order with obligation to pay')}</button>
      </div>
    </form>`;
  }
  const RELOAD = () => ' ' + t('Reload the page to get the latest products and prices.');
  async function placeBankOrder(form) {
    const err = document.getElementById('bank-error'), btn = document.getElementById('bank-btn');
    const v = n => (form.elements[n] && form.elements[n].value || '').trim();
    const missing = [...form.querySelectorAll('[required]')].filter(el => el.type === 'checkbox' ? !el.checked : !el.value.trim());
    if (missing.length || (v('email') && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v('email')))) {
      err.textContent = missing.some(el => el.type === 'checkbox') && missing.length === 1 ? t('Please agree to the terms and conditions to place your order.') : t('Please fill in the highlighted fields.');
      form.querySelectorAll('[required]').forEach(el => el.setAttribute('aria-invalid', String(missing.includes(el) || (el.name === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(el.value.trim())))));
      err.hidden = false; (missing[0] || form.elements.email).focus(); return;
    }
    btn.disabled = true; btn.textContent = t('Placing your order…'); err.hidden = true;
    try {
      const res = await fetch('/api/bank-order', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
        items: state.cart.map(i => ({ slug: byId[i.id].slug, option: i.opt || undefined, qty: i.qty })), expectedTotal: Math.round(cartTotal() * 100),
        customer: { name: v('name'), email: v('email'), phone: v('phone') },
        address: { line1: v('line1'), line2: v('line2'), postal_code: v('postal_code'), city: v('city'), country: v('country') },
        note: v('note'), website: v('website'), terms: form.elements.terms.checked, lang: LANG,
      }) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || !d.ref) throw Object.assign(new Error(errText(d, t("We couldn't place your order. Please try again."))), { refresh: d.refresh });
      try { sessionStorage.setItem('last_bank_order', JSON.stringify(d)); } catch { /* private mode */ }
      state.lastBankOrder = d; state.cart = []; save('cart'); renderDrawer();
      navigate('/order-received');
    } catch (e) {
      err.textContent = e.message + (e.refresh ? RELOAD() : '');
      err.hidden = false; btn.disabled = false; btn.textContent = t('Place order with obligation to pay');
    }
  }
  function viewOrderReceived() {
    let d = state.lastBankOrder;
    const trail = [HOME(), [t('Order received')]];
    if (!d) try { d = JSON.parse(sessionStorage.getItem('last_bank_order') || 'null'); } catch { d = null; }
    if (!d) return `${crumbs(trail)}<div class="wrap page"><h1>${t('Order received')}</h1><p>${t('We couldn\'t find your order details on this device. Your confirmation and our bank details are sent by email. Questions? <a href="/contact">Contact us</a>.')}</p></div>`;
    const bt = STORE.bankTransfer || {}, days = +bt.paymentDays;
    const details = bt.iban ? `<div class="bank-details"><h2>${t('Pay by bank transfer')}</h2><table><tbody>
        ${bt.accountName ? `<tr><th>${t('Account holder')}</th><td>${esc(bt.accountName)}</td></tr>` : ''}
        <tr><th>IBAN</th><td>${esc(bt.iban)}</td></tr>
        ${bt.bic ? `<tr><th>BIC</th><td>${esc(bt.bic)}</td></tr>` : ''}${bt.bankName ? `<tr><th>${t('Bank')}</th><td>${esc(bt.bankName)}</td></tr>` : ''}
        <tr><th>${t('Amount')}</th><td>${money(d.total / 100)}</td></tr><tr><th>${t('Payment reference')}</th><td><b>${esc(d.ref)}</b></td></tr></tbody></table>
        <p class="hint">${t('Please use the payment reference so we can match your transfer.')}${days ? ' ' + t('Please pay within {n} days.', { n: days }) : ''}</p></div>`
      : `<p>${t('We\'ll email our bank details and your payment reference to <b>{email}</b> shortly. Please use the reference <b>{ref}</b> with your transfer.', { email: esc(d.email), ref: esc(d.ref) })}${days ? ' ' + t('Please pay within {n} days.', { n: days }) : ''}</p>`;
    return `${crumbs(trail)}<div class="wrap page"><h1>${t('Thank you for your order')}</h1>
      <p class="notice ok">${t('Your order <b>{ref}</b> has been received and is awaiting payment by bank transfer. We send it as soon as your payment arrives.', { ref: esc(d.ref) })}</p>
      ${details}
      <div class="table-wrap" style="margin-top:1.5rem"><table><thead><tr><th>${t('Product')}</th><th>${t('Qty')}</th><th>${t('Amount')}</th></tr></thead><tbody>
        ${(d.items || []).map(i => `<tr><td>${esc(i.name)}</td><td>${i.quantity}</td><td>${money(i.amount / 100)}</td></tr>`).join('')}
        <tr><th colspan="2">${t('Total')}</th><th>${money(d.total / 100)}</th></tr></tbody></table></div>
      <p class="hint" style="margin-top:1.5rem">${t('Happy with your order? <a href="{url}">Write a review</a> once it has arrived.', { url: '/review?order=' + encodeURIComponent(d.ref) })}</p>
      <p style="margin-top:1rem"><a class="btn" href="/shop">${t('Continue shopping')}</a></p></div>`;
  }

  async function startPayment(btn) {
    const errEl = document.getElementById('checkout-error');
    btn.disabled = true; btn.textContent = t('Opening payment page…'); errEl.hidden = true;
    try {
      const res = await fetch('/api/checkout', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
        items: state.cart.map(i => ({ slug: byId[i.id].slug, option: i.opt || undefined, qty: i.qty })),
        expectedTotal: Math.round(cartTotal() * 100), lang: LANG,
      }) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || !d.url) throw Object.assign(new Error(errText(d, t("We couldn't start the payment. Please try again."))), { refresh: d.refresh });
      location.href = d.url; // Stripe's hosted payment page
    } catch (e) {
      errEl.textContent = e.message + (e.refresh ? RELOAD() : '');
      errEl.hidden = false; btn.disabled = false; btn.textContent = t('Continue to secure payment');
    }
  }

  function viewOrderComplete(params) {
    const id = params.get('session_id') || '';
    setTimeout(async () => {
      const box = document.getElementById('order-box'); if (!box) return;
      try {
        const r = await fetch('/api/order?session_id=' + encodeURIComponent(id)); const d = await r.json();
        if (!r.ok) throw new Error(d.error);
        if (d.paid) { state.cart = []; save('cart'); renderDrawer(); }
        box.innerHTML = d.paid
          ? `<p class="notice ok">${d.email ? t('Thank you! Your payment was received and a confirmation is on its way to <b>{email}</b>.', { email: esc(d.email) }) : t('Thank you! Your payment was received.')}</p>
             <div class="table-wrap"><table><tbody>${d.items.map(i => `<tr><td>${esc(i.name)}</td><td>× ${i.quantity}</td></tr>`).join('')}
             <tr><th>${t('Total paid')}</th><th>${money(d.total / 100)}</th></tr></tbody></table></div>`
          : `<p class="notice">${t('Your payment is being processed (status: {status}). You\'ll receive an email once it\'s confirmed.', { status: esc(d.status) })}</p>`;
      } catch { box.innerHTML = `<p class="notice">${t('We couldn\'t load your order details. If you completed payment you\'ll receive a confirmation email; otherwise <a href="/contact">contact us</a>.')}</p>`; }
    }, 0);
    return `${crumbs([HOME(), [t('Order complete')]])}<div class="wrap page"><h1>${t('Order complete')}</h1><div id="order-box"><p>${t('Loading your order…')}</p></div>
      <p class="hint" style="margin-top:1.5rem">${t('Happy with your order? <a href="{url}">Write a review</a> once it has arrived.', { url: '/review' })}</p>
      <p style="margin-top:1.5rem"><a class="btn" href="/shop">${t('Continue shopping')}</a></p></div>`;
  }

  function viewWishlist() {
    const list = state.wishlist.map(id => byId[id]);
    return `${crumbs([HOME(), [t('Wishlist')]])}<div class="wrap" style="padding:1rem 16px 3rem"><h1>${t('Wishlist')}</h1>
      ${list.length ? `<ul class="grid">${list.map(card).join('')}</ul>` : `<div class="empty"><p>${t('No products in your wishlist yet.')}</p><a class="btn" href="/shop">${t('Go to shop')}</a></div>`}</div>`;
  }

  function viewCompare() {
    const list = state.compare.map(id => byId[id]);
    const trail = [HOME(), [t('Compare')]];
    if (!list.length) return `${crumbs(trail)}<div class="wrap empty"><h1>${t('Compare')}</h1><p>${t('No products selected for comparison.')}</p><a class="btn" href="/shop">${t('Go to shop')}</a></div>`;
    const row = (label, fn) => `<tr><th scope="row">${label}</th>${list.map(p => `<td>${fn(p)}</td>`).join('')}</tr>`;
    return `${crumbs(trail)}<div class="wrap" style="padding:1rem 16px 3rem"><h1>${t('Compare')}</h1>
      <div class="table-wrap"><table>
        <thead><tr><th scope="col"><span class="sr-only">${t('Attribute')}</span></th>${list.map(p => `<th scope="col"><a href="/product/${p.slug}">${esc(p.name)}</a></th>`).join('')}</tr></thead>
        <tbody>
          ${row(t('Price'), priceHTML)}
          ${row(t('Product type'), p => esc(gName(p.group)))}
          ${row(t('Categories'), p => esc(p.categories.map(cName).join(', ')))}
          ${row(t('Options'), p => opts(p).length > 1 ? `${esc(tOpt(p.optionName).Option)}: ${t('{n} options', { n: opts(p).length })}` : p.isRange ? t('Yes (price varies)') : t('No'))}
          ${row('', p => `<button class="link-btn" data-cmp="${p.id}" aria-pressed="true">${t('Remove')}<span class="sr-only"> ${esc(p.name)}</span></button>`)}
        </tbody></table></div></div>`;
  }

  function viewSimple(title, body) {
    return `${crumbs([HOME(), [title]])}<div class="wrap page"><h1>${esc(title)}</h1>${body}</div>`;
  }
  // Information and legal pages. Their text lives in js/pages.js (English) and js/i18n/<code>.js; business details in js/config.js.
  const PAGE_TITLES = { about: 'About', contact: 'Contact', terms: 'Terms and conditions', returns: 'Returns and right of withdrawal',
    shipping: 'Shipping and delivery', privacy: 'Privacy policy', imprint: 'Legal notice' };
  function pageHTML(key) {
    const raw = (I18N.pages || {})[key] || (window.STORE_PAGES || {})[key];
    return raw && window.fillStorePage ? window.fillStorePage(raw, STORE, { lang: LANG, fb: I18N.fill }) : (raw || '');
  }
  function businessBlock() {
    const b = STORE.business || {};
    const rows = [['Business name', b.legalName], ['Address', b.address], ['Email', b.email && `<a href="mailto:${esc(b.email)}">${esc(b.email)}</a>`],
      ['Phone', b.phone], ['VAT number', b.vatNumber], ['Company registration', b.registration]]
      .filter(r => r[1]).map(([k, v]) => `<li><b>${t(k)}</b><span>${k === 'Email' ? v : esc(v)}</span></li>`).join('');
    return rows ? `<ul class="meta">${rows}</ul>` : '';
  }
  function viewInfoPage(key) {
    const body = pageHTML(key);
    const extra = key === 'contact' ? businessBlock() : '';
    return viewSimple(t(PAGE_TITLES[key]), body || extra
      ? `${extra}${body}`
      : `<p>${t('This page is being prepared. For any questions please <a href="/contact">contact us</a>.')}</p>`);
  }
  function viewNotFound() {
    return `<div class="wrap empty"><h1>${t('Page not found')}</h1><a class="btn" href="/">${t('Back to home')}</a></div>`;
  }

  // ---------- reviews ----------
  // Approved reviews come from the server (the admin approves them); the home page fills its slot after rendering.
  let reviewsReq;
  const getReviews = () => reviewsReq || (reviewsReq = fetch('/api/reviews').then(r => r.ok ? r.json() : { reviews: [] }).then(d => d.reviews || []).catch(() => { reviewsReq = null; return []; }));
  function fillReviews() {
    if (!document.getElementById('reviews-slot')) return;
    getReviews().then(list => {
      const slot = document.getElementById('reviews-slot');
      if (!slot || !list.length) return;
      slot.outerHTML = `<section class="section soft"><div class="wrap">
        <div class="section-head"><h2>${t('Customer reviews')}</h2><a href="/review">${t('Write a review')} →</a></div>
        <ul class="reviews">${list.map(r => `<li>${stars(r.rating)}
          <blockquote${r.lang ? ` lang="${esc(r.lang)}"` : ''}><p>${esc(r.text)}</p></blockquote>
          <p class="who"><strong>${esc(r.name)}</strong>${[r.country && countryName(r.country), month(r.date)].filter(Boolean).map(x => ` · ${esc(x)}`).join('')}</p></li>`).join('')}</ul>
        <p class="reviews-note">${t('We only publish reviews from customers who ordered from us.')}</p>
      </div></section>`;
    });
  }
  function viewReview(params) {
    const optional = ` <small>(${t('optional')})</small>`;
    const countries = EU.map(c => [c, countryName(c)]).sort((a, b) => a[1].localeCompare(b[1], LANG));
    const f = (id, label, attrs = '', full = false, hint = '') => `<div class="field${full ? ' full' : ''}"><label for="rv-${id}">${label}</label><input id="rv-${id}" name="${id}" ${attrs}${hint ? ` aria-describedby="rv-${id}-hint"` : ''}>${hint ? `<small class="hint" id="rv-${id}-hint">${hint}</small>` : ''}</div>`;
    return `${crumbs([HOME(), [t('Write a review')]])}<div class="wrap page"><h1>${t('Write a review')}</h1>
      <p>${t('Tell other customers about your purchase. We check every review against our orders before it appears on the site.')}</p>
      <form id="review-form" class="bank-form review-form" novalidate>
        <fieldset class="rating-pick" id="rv-rating"><legend>${t('Your rating')}</legend>
          <div class="stars-input">${[5, 4, 3, 2, 1].map(n => `<input type="radio" id="rv-r${n}" name="rating" value="${n}" required><label for="rv-r${n}" title="${esc(t('Rating: {n} out of 5', { n }))}"><span aria-hidden="true">★</span><span class="sr-only">${t('Rating: {n} out of 5', { n })}</span></label>`).join('')}</div>
        </fieldset>
        <div class="fields">
          ${f('name', t('Name shown with your review'), 'required maxlength="60" autocomplete="name" placeholder="' + esc(t('For example: Anna K.')) + '"')}
          <div class="field"><label for="rv-country">${t('Country')}${optional}</label><select id="rv-country" name="country" autocomplete="country">
            <option value="">${t('Choose a country')}</option>${countries.map(([c, n]) => `<option value="${c}">${esc(n)}</option>`).join('')}</select></div>
          ${f('email', t('Email you ordered with'), 'type="email" required maxlength="200" autocomplete="email"', false, t('Only used to find your order. Never shown.'))}
          ${f('order', t('Order reference') + optional, 'maxlength="60" value="' + esc(params.get('order') || '') + '"')}
          <div class="field full"><label for="rv-text">${t('Your review')}</label><textarea id="rv-text" name="text" rows="6" minlength="10" maxlength="2000" required></textarea></div>
        </div>
        <div class="hp" aria-hidden="true"><label for="rv-website">Leave this empty</label><input id="rv-website" name="website" tabindex="-1" autocomplete="off"></div>
        <label class="check terms"><input type="checkbox" name="consent" required> <span>${t('I agree that my review, the name above and my country may be shown on this website.')} ${t('See our <a href="/privacy">privacy policy</a>.')}</span></label>
        <p id="review-error" class="notice err" role="alert" hidden></p>
        <div class="buy"><button class="btn" type="submit" id="review-btn">${t('Send review')}</button></div>
      </form></div>`;
  }
  async function sendReview(form) {
    const err = document.getElementById('review-error'), btn = document.getElementById('review-btn');
    const v = n => (form.elements[n] && form.elements[n].value || '').trim();
    const rating = (form.querySelector('input[name=rating]:checked') || {}).value;
    const bad = { rating: !rating, name: v('name').length < 2, email: !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v('email')), text: v('text').length < 10, consent: !form.elements.consent.checked };
    ['name', 'email', 'text'].forEach(n => form.elements[n].setAttribute('aria-invalid', String(bad[n])));
    form.querySelector('#rv-rating').classList.toggle('invalid', bad.rating);
    const first = Object.keys(bad).find(k => bad[k]);
    if (first) {
      err.textContent = first === 'rating' ? t('Please choose a rating.') : first === 'text' ? t('Please write at least a sentence about your purchase.') : first === 'consent' ? t('Please agree to your review being shown.') : t('Please fill in the highlighted fields.');
      err.hidden = false; (first === 'rating' ? form.querySelector('#rv-r5') : form.elements[first]).focus(); return;
    }
    btn.disabled = true; btn.textContent = t('Sending…'); err.hidden = true;
    try {
      const res = await fetch('/api/reviews', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
        rating: +rating, name: v('name'), country: v('country'), email: v('email'), order: v('order'), text: v('text'),
        consent: true, website: v('website'), lang: LANG }) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(errText(d, t("We couldn't send your review. Please try again.")));
      form.outerHTML = `<p class="notice ok" role="status" tabindex="-1" id="review-done">${t('Thank you! Your review will appear on the site after we have checked it.')}</p>
        <p><a class="btn" href="/shop">${t('Continue shopping')}</a></p>`;
      document.getElementById('review-done').focus();
    } catch (e) { err.textContent = e.message; err.hidden = false; btn.disabled = false; btn.textContent = t('Send review'); }
  }

  // Home video: load only when it scrolls near, play while visible, never autoplay for reduced motion.
  let videoObserver;
  function lazyVideos() {
    if (videoObserver) videoObserver.disconnect();
    const vids = main.querySelectorAll('video[data-src]');
    if (!vids.length) return;
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const load = v => { if (!v.src) { v.src = v.dataset.src; if (still) { v.controls = true; v.removeAttribute('aria-hidden'); v.removeAttribute('tabindex'); v.preload = 'metadata'; } } };
    if (!('IntersectionObserver' in window)) { vids.forEach(load); return; }
    videoObserver = new IntersectionObserver(entries => entries.forEach(({ target: v, isIntersecting }) => {
      if (isIntersecting) { load(v); if (!still) v.play().catch(() => {}); }
      else if (v.src && !still) v.pause();
    }), { rootMargin: '300px 0px' });
    vids.forEach(v => videoObserver.observe(v));
  }

  // Gallery strip arrows: scroll by most of a screen width.
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-strip]');
    if (!b) return;
    const s = b.closest('section').querySelector('.gallery-strip');
    s.scrollBy({ left: Math.sign(+b.dataset.strip) * s.clientWidth * 0.8, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  });

  // ---------- router ----------
  const SIMPLE_TITLES = { cart: 'Cart', checkout: 'Checkout', wishlist: 'Wishlist', compare: 'Compare', 'order-complete': 'Order complete', 'order-received': 'Order received', review: 'Write a review' };
  function render() {
    const { parts, params } = parseHash();
    let html;
    const [a, b] = parts;
    if (!a) html = viewHome();
    else if (a === 'shop') html = viewShop('/shop', t('Shop'), products, params, [HOME(), [t('Shop')]]);
    else if (a === 'search') {
      const q = params.get('q') || '';
      html = viewShop('/search', q ? t('Search results for “{q}”', { q }) : t('Search'), products, params, [HOME(), [t('Search')]]);
    } else if (a === 'product-category' && b) {
      const c = categories.find(x => x.slug === b);
      html = c ? viewShop('/product-category/' + b, cName(c.name), products.filter(p => p.categories.includes(c.name)), params, [HOME(), [t('Shop'), '/shop'], [cName(c.name)]]) : viewNotFound();
    } else if (a === 'product' && b) html = viewProduct(b);
    else if (a === 'cart') html = viewCart();
    else if (a === 'checkout') html = viewCheckout();
    else if (a === 'wishlist') html = viewWishlist();
    else if (a === 'compare') html = viewCompare();
    else if (a === 'order-complete') html = viewOrderComplete(params);
    else if (a === 'order-received') html = viewOrderReceived();
    else if (a === 'review') html = viewReview(params);
    else if (PAGE_TITLES[a]) html = viewInfoPage(a);
    else html = viewNotFound();
    main.innerHTML = html;
    lazyVideos();
    fillReviews();
    const head = headFor(a, b);
    if (SIMPLE_TITLES[a]) head.title = `${t(SIMPLE_TITLES[a])} – ${STORE.name}`;
    else if (a === 'search') head.title = `${t('Search')} – ${STORE.name}`;
    setHead(head);
    document.getElementById('search-input').value = a === 'search' ? (params.get('q') || '') : '';
    const here = L('/' + parts.join('/'));
    document.querySelectorAll('.site-nav a').forEach(l => {
      const on = l.getAttribute('href') === here;
      l.toggleAttribute('aria-current', on);
      if (on) l.setAttribute('aria-current', 'page');
    });
    updateLangLinks();
    closeMenus();
    if (render.ran) { window.scrollTo(0, 0); main.focus({ preventScroll: true }); }
    render.ran = true;
  }

  // ---------- cart / wishlist / compare actions ----------
  function addToCart(id, qty, opt = '') {
    const p = byId[id]; if (!p || !buyable(p, opt)) return;
    if (!opts(p).length) opt = '';
    qty = Math.max(1, Math.min(99, qty | 0 || 1));
    const line = state.cart.find(i => i.id === id && i.opt === opt);
    line ? (line.qty = Math.min(99, line.qty + qty)) : state.cart.push({ id, opt, qty });
    save('cart'); renderDrawer(); openDrawer();
  }
  function setQty(key, qty) {
    const line = state.cart.find(i => lineKey(i.id, i.opt) === key); if (!line) return;
    qty = parseInt(qty, 10);
    if (!qty || qty < 1) state.cart = state.cart.filter(i => i !== line); else line.qty = Math.min(99, qty);
    save('cart'); renderDrawer(); if (parseHash().parts[0] === 'cart') rerenderKeepFocus();
  }
  function toggleList(k, id) {
    const has = state[k].includes(id);
    state[k] = has ? state[k].filter(x => x !== id) : [...state[k], id];
    save(k);
    document.querySelectorAll(`[data-${k === 'wishlist' ? 'wish' : 'cmp'}="${id}"]`).forEach(b => b.setAttribute('aria-pressed', String(!has)));
    toast(t({ wishlist: has ? 'Removed from wishlist' : 'Added to wishlist', compare: has ? 'Removed from compare' : 'Added to compare' }[k]));
    const page = parseHash().parts[0];
    if ((page === 'wishlist' && k === 'wishlist') || (page === 'compare' && k === 'compare')) rerenderKeepFocus();
  }
  function rerenderKeepFocus() {
    const id = document.activeElement && document.activeElement.id; const y = window.scrollY;
    const prev = render.ran; render.ran = false; render(); render.ran = prev; window.scrollTo(0, y);
    if (id && document.getElementById(id)) document.getElementById(id).focus();
  }
  function updateBadges() {
    const counts = { cart: cartCount(), wishlist: state.wishlist.length, compare: state.compare.length };
    document.querySelectorAll('[data-count]').forEach(b => { const n = counts[b.dataset.count]; b.textContent = n; b.dataset.zero = String(n === 0); });
    document.getElementById('cart-open').setAttribute('aria-label', t('Open cart, {n} items', { n: counts.cart }));
  }

  // ---------- drawer ----------
  const drawer = document.getElementById('cart-drawer');
  const backdrop = document.querySelector('.drawer-backdrop');
  const openBtn = document.getElementById('cart-open');
  function renderDrawer() {
    const lines = cartLines();
    document.getElementById('drawer-body').innerHTML = lines.length ? `
      <ul class="drawer-items">${lines.map(l => `<li>
        <div class="mini-thumb">${thumb(l.p)}</div>
        <div class="info"><a href="/product/${l.p.slug}">${esc(l.p.name)}</a>${optLine(l)}<br>${l.qty} × ${money(l.unit)}</div>
        <button class="icon-btn" data-remove="${l.key}" aria-label="${esc(t('Remove {name}', { name: l.p.name + (l.o ? ' ' + l.o.label : '') }))}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
      </li>`).join('')}</ul>
      <div class="drawer-foot">
        <div class="totals" style="border:0;padding:0"><div class="row total"><span>${t('Subtotal')}</span><span>${money(cartTotal())}</span></div></div>
        <a class="btn ghost" href="/cart">${t('View cart')}</a>
        <a class="btn" href="/checkout">${t('Checkout')}</a>
      </div>` : `<div class="empty"><p>${t('Your cart is empty.')}</p><a class="btn" href="/shop">${t('Go to shop')}</a></div>`;
  }
  function openDrawer() {
    drawer.classList.add('open'); drawer.setAttribute('aria-hidden', 'false'); backdrop.hidden = false;
    openBtn.setAttribute('aria-expanded', 'true'); drawer.focus();
  }
  function closeDrawer() {
    if (!drawer.classList.contains('open')) return;
    drawer.classList.remove('open'); drawer.setAttribute('aria-hidden', 'true'); backdrop.hidden = true;
    openBtn.setAttribute('aria-expanded', 'false'); openBtn.focus();
  }

  // ---------- menus ----------
  const nav = document.getElementById('site-nav');
  const menuBtn = document.querySelector('.menu-toggle');
  const subLi = document.querySelector('.has-sub');
  const subBtn = document.querySelector('.sub-toggle');
  const langBtn = document.getElementById('lang-btn');
  const langList = document.getElementById('lang-list');
  const setLang = o => { if (!langBtn) return; langList.hidden = !o; langBtn.setAttribute('aria-expanded', String(o)); };
  function closeMenus() {
    nav.classList.remove('open'); menuBtn.setAttribute('aria-expanded', 'false'); menuBtn.setAttribute('aria-label', t('Open menu'));
    subLi.classList.remove('open'); subBtn.setAttribute('aria-expanded', 'false');
    setLang(false);
  }
  // Language menu: each entry links to the same page in that language (a full page load, so the
  // new language's texts are loaded).
  function updateLangLinks() {
    if (!langList) return;
    const path = '/' + parseHash().parts.map(encodeURIComponent).join('/');
    langList.querySelectorAll('a[data-lang-link]').forEach(a => {
      const code = a.dataset.langLink;
      a.setAttribute('href', (code === 'en' ? '' : '/' + code) + (path === '/' && code !== 'en' ? '' : path) + location.search);
    });
  }

  let toastTimer;
  function toast(msg) {
    const el = document.querySelector('.toast'); el.textContent = msg; el.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('show'), 2200);
  }

  // ---------- events ----------
  document.addEventListener('click', e => {
    const el = e.target.closest('button, a'); if (!el) return;
    // Internal links change the page without a full reload. Admin, API, file and language links load normally.
    if (el.tagName === 'A') {
      const href = el.getAttribute('href') || '';
      if (href.startsWith('/') && !href.startsWith('//') && !SKIP.test(href) && !el.hasAttribute('data-lang-link') && !el.target && !el.hasAttribute('download')
        && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey && e.button === 0) {
        e.preventDefault(); closeDrawer(); closeMenus(); navigate(href); return;
      }
    }
    if (el.dataset.add) {
      const qtyEl = el.dataset.qtyFrom && document.getElementById(el.dataset.qtyFrom);
      const optEl = el.dataset.optFrom && document.getElementById(el.dataset.optFrom);
      addToCart(+el.dataset.add, qtyEl ? +qtyEl.value : 1, optEl ? optEl.value : (el.dataset.opt || ''));
    } else if (el.dataset.wish) toggleList('wishlist', +el.dataset.wish);
    else if (el.dataset.cmp) toggleList('compare', +el.dataset.cmp);
    else if (el.dataset.remove) { const k = el.dataset.remove; state.cart = state.cart.filter(i => lineKey(i.id, i.opt) !== k); save('cart'); renderDrawer(); toast(t('Removed from cart')); if (parseHash().parts[0] === 'cart') rerenderKeepFocus(); }
    else if (el.dataset.cartStep) { const k = el.dataset.id; const l = state.cart.find(i => lineKey(i.id, i.opt) === k); if (l) setQty(k, l.qty + +el.dataset.cartStep); }
    else if (el.dataset.step) { const q = document.getElementById('qty'); q.value = Math.max(1, Math.min(99, (+q.value || 1) + +el.dataset.step)); }
    else if (el.dataset.gallery) {
      const p = bySlug[parseHash().parts[1]]; const i = +el.dataset.gallery; const img = document.getElementById('gallery-main');
      if (p && img) {
        img.src = imgUrl(p.images[i]); img.alt = imgAlt(p, i + 1, p.images.length);
        document.querySelectorAll('[data-gallery]').forEach(b => b.setAttribute('aria-pressed', String(b === el)));
      }
    }
    else if (el.id === 'pay-btn') startPayment(el);
    else if (el.dataset.href) navigate(el.dataset.href);
    else if (el.classList.contains('filters-toggle')) { const f = document.getElementById('filters'); const o = f.classList.toggle('open'); el.setAttribute('aria-expanded', String(o)); }
    else if (el.matches('.accordion button')) {
      const open = el.getAttribute('aria-expanded') === 'true';
      el.setAttribute('aria-expanded', String(!open)); document.getElementById(el.getAttribute('aria-controls')).hidden = open;
    } else if (el === menuBtn) {
      const o = nav.classList.toggle('open'); menuBtn.setAttribute('aria-expanded', String(o)); menuBtn.setAttribute('aria-label', o ? t('Close menu') : t('Open menu'));
    } else if (el === subBtn) {
      const o = subLi.classList.toggle('open'); subBtn.setAttribute('aria-expanded', String(o));
    } else if (el === langBtn) setLang(langList.hidden);
    else if (el === openBtn) { renderDrawer(); openDrawer(); }
    else if (el.id === 'cart-close') closeDrawer();
    else if (el.tagName === 'A' && drawer.contains(el)) closeDrawer();
  });
  backdrop.addEventListener('click', closeDrawer);
  document.addEventListener('click', e => {
    if (!subLi.contains(e.target)) { subLi.classList.remove('open'); subBtn.setAttribute('aria-expanded', 'false'); }
    if (langBtn && !langBtn.parentNode.contains(e.target)) setLang(false);
  });
  // Desktop: the Shop panel also opens on hover (with a short delay so it doesn't flicker).
  const hoverNav = window.matchMedia('(hover: hover) and (min-width: 761px)');
  let hoverTimer;
  const setMega = o => { clearTimeout(hoverTimer); hoverTimer = setTimeout(() => { subLi.classList.toggle('open', o); subBtn.setAttribute('aria-expanded', String(o)); }, o ? 120 : 220); };
  subLi.addEventListener('mouseenter', () => { if (hoverNav.matches) setMega(true); });
  subLi.addEventListener('mouseleave', () => { if (hoverNav.matches) setMega(false); });
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    if (drawer.classList.contains('open')) closeDrawer();
    else if (langList && !langList.hidden) { setLang(false); langBtn.focus(); }
    else if (subLi.classList.contains('open')) { subLi.classList.remove('open'); subBtn.setAttribute('aria-expanded', 'false'); subBtn.focus(); }
  });
  // Keep keyboard focus inside the open drawer.
  drawer.addEventListener('keydown', e => {
    if (e.key !== 'Tab') return;
    const f = [...drawer.querySelectorAll('a, button')]; if (!f.length) return;
    if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
    else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
  });
  document.addEventListener('change', e => {
    const el = e.target;
    if (el.dataset.param) {
      const { parts, params } = parseHash(); params.set(el.dataset.param, el.value); params.delete('page');
      if (el.dataset.param === 'sort' && el.value === 'default') params.delete('sort');
      navigate(setParams('/' + parts.join('/'), params));
    } else if (el.dataset.cartQty) setQty(el.dataset.cartQty, el.value);
    else if (el.name === 'paymethod') {
      state.payMethod = el.value;
      document.getElementById('pay-card').hidden = el.value !== 'card';
      document.getElementById('bank-form').hidden = el.value !== 'bank';
    }
    else if (el.dataset.optSelect !== undefined) {
      const p = bySlug[parseHash().parts[1]], o = optOf(p, el.value), out = document.getElementById('opt-price');
      if (o && out) out.textContent = money(o.price);
    }
    else if (el.id === 'qty') el.value = Math.max(1, Math.min(99, parseInt(el.value, 10) || 1));
  });
  document.addEventListener('submit', e => {
    if (e.target.id === 'bank-form') { e.preventDefault(); placeBankOrder(e.target); return; }
    if (e.target.id === 'review-form') { e.preventDefault(); sendReview(e.target); return; }
    if (e.target.id === 'search-form') {
      e.preventDefault(); const q = document.getElementById('search-input').value.trim();
      navigate(q ? '/search?q=' + encodeURIComponent(q) : '/shop');
    } else if (e.target.id === 'filters') {
      e.preventDefault();
      const fd = new FormData(e.target); const { params: cur } = parseHash(); const p = new URLSearchParams();
      ['sort', 'per', 'view'].forEach(k => cur.get(k) && p.set(k, cur.get(k)));
      for (const [k, v] of fd) if (v !== '') p.append(k, v);
      navigate(setParams(e.target.dataset.base, p));
    }
  });
  window.addEventListener('popstate', render);
  // A broken image link falls back to the placeholder instead of a broken-image icon.
  document.addEventListener('error', e => {
    const img = e.target;
    if (img instanceof HTMLImageElement && img.closest('.mega-feature')) { img.remove(); return; }
    if (!(img instanceof HTMLImageElement) || !img.dataset.slug) return;
    const p = bySlug[img.dataset.slug]; const box = img.closest('.img-box, .thumb');
    if (!p || !box) return;
    if (box.classList.contains('thumb')) { box.closest('li').remove(); return; }
    box.outerHTML = placeholder(p, box.classList.contains('main'));
  }, true);

  // ---------- init ----------
  document.querySelectorAll('[data-store-name]').forEach(el => { el.textContent = STORE.name; });
  // Shop mega menu: one column per product group, a featured product and the store's promises.
  (function buildMega() {
    const GROUP_TITLES = { 'Pool': 'Inflatable pools', 'Pool with integrated seating': 'Pools with seating', 'Pool cover': 'Pool covers',
      'Pool equipment': 'Pool equipment', 'Ice bath': 'Ice baths', 'Inflatable furniture': 'Inflatable furniture' };
    const ORDER = ['Pool', 'Pool with integrated seating', 'Pool cover', 'Ice bath', 'Pool equipment', 'Inflatable furniture'];
    const gs = [...groups].sort((a, b) => (ORDER.indexOf(a) + 1 || 99) - (ORDER.indexOf(b) + 1 || 99));
    const gLink = g => '/shop?group=' + encodeURIComponent(g).replace(/%20/g, '+');
    const col = g => {
      const list = products.filter(p => p.group === g);
      return `<div class="mega-col"><h3><a href="${gLink(g)}">${esc(GROUP_TITLES[g] ? t(GROUP_TITLES[g]) : gName(g))}</a></h3><ul>` +
        list.slice(0, 5).map(p => `<li><a href="/product/${p.slug}"><span>${esc(p.name)}</span><small>${fromPrice(p)}</small></a></li>`).join('') +
        (list.length > 5 ? `<li><a class="more" href="${gLink(g)}">${t('View all')}</a></li>` : '') + '</ul></div>';
    };
    const feat = products.find(p => p.group === 'Pool with integrated seating' && p.images.length) || products.find(p => p.images.length) || products[0];
    const featHTML = feat ? `<a class="mega-feature" href="/product/${feat.slug}">
        ${feat.images.length ? `<img src="${esc(imgUrl(feat.images[0]))}" alt="" loading="lazy" width="320" height="220">` : ''}
        <span class="feat-tag">${t('Featured')}</span><strong>${esc(feat.name)}</strong><span>${fromPrice(feat)}</span></a>` : '';
    const usps = [FREE ? t('Free delivery to all 27 EU countries') : t('Delivery to all EU countries'), t('Pay by card or bank transfer'), t('14-day right of withdrawal'), t('2-year legal guarantee')];
    document.getElementById('mega').innerHTML = `<div class="wrap mega-inner">
        <div class="mega-cols">${gs.map(col).join('')}</div>
        <aside class="mega-side">${featHTML}<ul class="usps">${usps.map(u => `<li>${u}</li>`).join('')}</ul></aside>
      </div>
      <div class="mega-foot"><div class="wrap"><a href="/shop">${t('Shop all products')} →</a>
        ${categories.map(c => `<a href="/product-category/${c.slug}">${esc(cName(c.name))}</a>`).join('')}</div></div>`;
  })();
  if (langList) {
    const live = (langList.dataset.langs || '').split(' ').filter(Boolean);
    langList.innerHTML = Object.entries(LANGS).filter(([code]) => !live.length || live.includes(code)).map(([code, label]) =>
      `<li><a data-lang-link="${code}" hreflang="${code}" lang="${code}" href="/"${code === LANG ? ' aria-current="true"' : ''}><span class="code">${code.toUpperCase()}</span> ${esc(label)}</a></li>`).join('');
    document.querySelectorAll('[data-lang-code]').forEach(el => { el.textContent = LANG.toUpperCase(); });
  }
  document.getElementById('footer-cats').innerHTML = categories.map(c => `<li><a href="/product-category/${c.slug}">${esc(cName(c.name))}</a></li>`).join('');
  // Chat buttons: a WhatsApp link and a Crisp live chat button (set in STORE.chat).
  // Crisp's script is only loaded after a visitor clicks the chat button, or on later visits once they have used it.
  (function chatButtons() {
    const C = STORE.chat || {};
    const wa = String(C.whatsapp || '').replace(/\D/g, '');
    const crisp = String(C.crispWebsiteId || '').trim();
    if (!wa && !crisp) return;
    const box = document.createElement('div');
    box.className = 'chat-fab';
    if (wa) box.insertAdjacentHTML('beforeend', `<a class="fab fab-wa" href="https://wa.me/${wa}?text=${encodeURIComponent(t('Hello! I have a question about your products.'))}" target="_blank" rel="noopener" aria-label="${esc(t('Chat on WhatsApp'))}" title="${esc(t('Chat on WhatsApp'))}"><svg viewBox="0 0 32 32" aria-hidden="true"><path fill="currentColor" d="M16 3C9 3 3.3 8.6 3.3 15.6c0 2.4.7 4.7 1.9 6.7L3 29l6.9-2.2a12.8 12.8 0 0 0 6.1 1.5c7 0 12.7-5.7 12.7-12.7S23 3 16 3Zm0 23.1c-2 0-3.9-.5-5.5-1.5l-.4-.2-4.1 1.3 1.3-4-.3-.4a10.4 10.4 0 0 1-1.6-5.6C5.4 9.9 10.2 5.2 16 5.2s10.5 4.7 10.5 10.5S21.8 26.1 16 26.1Zm5.8-7.8c-.3-.2-1.9-.9-2.2-1-.3-.1-.5-.2-.7.2-.2.3-.8 1-1 1.2-.2.2-.4.2-.7.1-.3-.2-1.3-.5-2.5-1.6-.9-.8-1.5-1.8-1.7-2.1-.2-.3 0-.5.1-.6l.5-.6.3-.5c.1-.2 0-.4 0-.5l-1-2.4c-.3-.6-.5-.5-.7-.5h-.6c-.2 0-.5.1-.8.4-.3.3-1 1-1 2.5s1.1 2.9 1.2 3.1c.2.2 2.1 3.2 5 4.5.7.3 1.3.5 1.7.6.7.2 1.4.2 1.9.1.6-.1 1.9-.8 2.1-1.5.3-.7.3-1.3.2-1.5l-.6-.3Z"/></svg></a>`);
    if (crisp) box.insertAdjacentHTML('beforeend', `<button type="button" class="fab fab-chat" aria-label="${esc(t('Live chat'))}" title="${esc(t('Live chat'))}"><svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M4 4h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-5 4v-4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Zm3 6.5a1.5 1.5 0 1 0 0 .01Zm5 0a1.5 1.5 0 1 0 0 .01Zm5 0a1.5 1.5 0 1 0 0 .01Z"/></svg></button>`);
    document.body.appendChild(box);
    const loadCrisp = open => {
      if (window.CRISP_WEBSITE_ID) { if (open) window.$crisp.push(['do', 'chat:open']); return; }
      window.$crisp = [];
      window.CRISP_WEBSITE_ID = crisp;
      window.CRISP_RUNTIME_CONFIG = { locale: LANG };
      window.$crisp.push(['on', 'session:loaded', () => box.classList.add('crisp-on')]);
      if (open) window.$crisp.push(['do', 'chat:open']);
      const s = document.createElement('script');
      s.src = 'https://client.crisp.chat/l.js'; s.async = true;
      document.head.appendChild(s);
      try { localStorage.setItem('crisp-used', '1'); } catch {}
    };
    const btn = box.querySelector('.fab-chat');
    if (btn) btn.addEventListener('click', () => { btn.classList.add('loading'); loadCrisp(true); });
    try { if (crisp && localStorage.getItem('crisp-used')) loadCrisp(false); } catch {}
  })();
  updateBadges(); renderDrawer(); render();
})();
