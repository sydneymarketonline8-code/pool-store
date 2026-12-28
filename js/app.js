(() => {
  'use strict';
  const { products, categories } = window.CATALOGUE;
  const STORE = window.STORE;
  const main = document.getElementById('main');
  const bySlug = Object.fromEntries(products.map(p => [p.slug, p]));
  const byId = Object.fromEntries(products.map(p => [p.id, p]));
  const groups = [...new Set(products.map(p => p.group))];

  // ---------- helpers ----------
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const eur = new Intl.NumberFormat('en-IE', { style: 'currency', currency: 'EUR' });
  const money = n => eur.format(n);
  const FREE = !!(STORE.shipping && STORE.shipping.freeEU);
  const shipText = FREE ? 'Free' : 'Calculated at checkout';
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

  const ICONS = {
    Pool: '<svg viewBox="0 0 48 48" aria-hidden="true"><ellipse cx="24" cy="30" rx="18" ry="7"/><path d="M6 30V20c0-3.9 8-7 18-7s18 3.1 18 7v10"/><path d="M12 24c3 2 6 2 9 0s6-2 9 0 6 2 9 0"/></svg>',
    'Pool with integrated seating': '<svg viewBox="0 0 48 48" aria-hidden="true"><rect x="6" y="14" width="36" height="22" rx="5"/><path d="M10 30h28M12 24c3 2 6 2 9 0s6-2 9 0"/></svg>',
    'Pool cover': '<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M5 28c6-10 32-10 38 0"/><ellipse cx="24" cy="32" rx="18" ry="5"/></svg>',
    'Ice bath': '<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M10 18h28v16a6 6 0 0 1-6 6H16a6 6 0 0 1-6-6z"/><path d="M24 6v8M20 8l8 4M28 8l-8 4"/></svg>',
    'Inflatable furniture': '<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M8 34V22a5 5 0 0 1 10 0v4h12v-4a5 5 0 0 1 10 0v12z"/><path d="M8 34h32"/></svg>',
    'Pool equipment': '<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M16 6v30M32 6v30M16 14h16M16 24h16"/><path d="M10 40c4 2 8 2 12 0s8-2 12 0"/></svg>',
  };
  const placeholder = (p, big) => `<div class="ph" role="img" aria-label="No image available for ${esc(p.name)}"><div>${ICONS[p.group] || ICONS.Pool}${big ? '<span>Image coming soon</span>' : ''}</div></div>`;
  const hasImg = p => p.images && p.images.length > 0;
  // Main image, or the placeholder when the CSV has none for this product.
  const thumb = (p, alt = '') => hasImg(p)
    ? `<div class="img-box"><img src="${esc(imgUrl(p.images[0]))}" alt="${esc(alt)}" loading="lazy" data-slug="${p.slug}"></div>`
    : placeholder(p);
  function gallery(p) {
    if (!hasImg(p)) return placeholder(p, true);
    const imgs = p.images;
    return `<div class="gallery">
      <div class="img-box main"><img id="gallery-main" src="${esc(imgUrl(imgs[0]))}" alt="${esc(p.name)}${imgs.length > 1 ? ', image 1 of ' + imgs.length : ''}" data-slug="${p.slug}"></div>
      ${imgs.length > 1 ? `<ul class="thumbs" aria-label="Product images">${imgs.map((src, i) => `<li><button type="button" class="thumb" data-gallery="${i}" aria-label="Show image ${i + 1} of ${imgs.length}" aria-pressed="${i === 0}"><img src="${esc(imgUrl(src))}" alt="" loading="lazy" data-slug="${p.slug}"></button></li>`).join('')}</ul>` : ''}
    </div>`;
  }

  const priceHTML = p => p.isRange
    ? `<span class="price">${money(p.min)} – ${money(p.max)}</span>`
    : `<span class="price">${money(p.min)}</span>`;

  const wishIcon = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/></svg>';
  const cmpIcon = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4v16M17 4v16M3 8h8M13 16h8"/></svg>';

  function card(p) {
    const inWish = state.wishlist.includes(p.id), inCmp = state.compare.includes(p.id);
    const many = opts(p).length > 1;
    const buy = many ? `<a class="btn sm" href="/product/${p.slug}">Choose ${esc(p.optionName.toLowerCase())}</a>`
      : p.isRange && !opts(p).length ? `<a class="btn sm ghost" href="/product/${p.slug}">View options</a>`
      : `<button class="btn sm" data-add="${p.id}"${opts(p).length ? ` data-opt="${opts(p)[0].key}"` : ''}>Add to cart</button>`;
    return `<li><article class="card">
      <a class="media" href="/product/${p.slug}" tabindex="-1" aria-hidden="true">${thumb(p)}${many || p.isRange ? '<span class="tag">Options</span>' : ''}</a>
      <div class="body">
        <p class="cats">${esc(p.group)}</p>
        <h3><a href="/product/${p.slug}">${esc(p.name)}</a></h3>
        ${priceHTML(p)}
        <div class="actions">
          ${buy}
          <button class="toggle-btn wish" data-wish="${p.id}" aria-pressed="${inWish}" aria-label="Wishlist: ${esc(p.name)}">${wishIcon}</button>
          <button class="toggle-btn" data-cmp="${p.id}" aria-pressed="${inCmp}" aria-label="Compare: ${esc(p.name)}">${cmpIcon}</button>
        </div>
      </div></article></li>`;
  }

  const crumbs = items => `<nav class="crumbs wrap" aria-label="Breadcrumb"><ol>${items.map((it, i) =>
    i === items.length - 1 ? `<li aria-current="page">${esc(it[0])}</li>` : `<li><a href="${it[1]}">${esc(it[0])}</a></li>`).join('')}</ol></nav>`;

  // Routes use real paths (/product/slug) so search engines can index every page.
  function parseHash() {
    return { parts: location.pathname.split('/').filter(Boolean).map(decodeURIComponent), params: new URLSearchParams(location.search) };
  }
  function navigate(url) { history.pushState({}, '', url); render(); }
  // Old #/ links (bookmarks, shared links) move to the matching real path.
  if (location.hash.startsWith('#/')) history.replaceState({}, '', location.hash.slice(1));
  const imgUrl = src => /^https?:\/\//i.test(src) ? src : '/' + String(src).replace(/^\/+/, '');

  // Page title, description, canonical link and robots tag, kept in step with the server-rendered ones.
  function setHead({ title, description, robots = 'index,follow' }) {
    document.title = title;
    const meta = (sel, attr, val) => { let el = document.head.querySelector(sel); if (!el) { el = document.createElement(sel.startsWith('link') ? 'link' : 'meta'); const m = sel.match(/\[(\w+)="([^"]+)"\]/); el.setAttribute(m[1], m[2]); document.head.append(el); } el.setAttribute(attr, val); };
    if (description) { meta('meta[name="description"]', 'content', description); meta('meta[property="og:description"]', 'content', description); }
    meta('meta[property="og:title"]', 'content', title);
    meta('meta[name="robots"]', 'content', robots);
    meta('link[rel="canonical"]', 'href', location.origin + location.pathname + (location.pathname.startsWith('/product-category/') || location.pathname === '/shop' ? (new URLSearchParams(location.search).get('page') ? '?page=' + new URLSearchParams(location.search).get('page') : '') : ''));
  }
  function headFor(a, b, params) {
    const name = STORE.name;
    if (!a) return { title: `${name} – ${STORE.tagline}`, description: `${STORE.tagline}. Shop ${products.length} products online with ${FREE ? 'free delivery' : 'delivery'} to EU countries.` };
    if (a === 'product') {
      const p = bySlug[b];
      if (!p) return { title: `Page not found – ${name}`, robots: 'noindex' };
      return { title: `${p.name} – ${name}`, description: p.short ? (p.short.length <= 158 ? p.short : p.short.slice(0, 157).replace(/\s+\S*$/, '') + '…') : `${p.name}: ${p.group.toLowerCase()} ${p.isRange ? `from ${money(p.min)}` : `for ${money(p.min)}`}. Order online from ${name}, ${FREE ? 'free delivery' : 'delivery'} to EU countries.` };
    }
    if (a === 'product-category') {
      const c = categories.find(x => x.slug === b);
      return c ? { title: `${c.name} – ${name}`, description: `Shop ${c.count} ${c.name.toLowerCase()} products at ${name}. Prices in euros, ${FREE ? 'free delivery' : 'delivery'} to EU countries.` } : { title: `Page not found – ${name}`, robots: 'noindex' };
    }
    if (a === 'shop') return { title: `Shop all products – ${name}`, description: `All ${products.length} products from ${name}: ${categories.map(c => c.name.toLowerCase()).join(', ')}.` };
    if (PAGE_TITLES[a]) return { title: `${PAGE_TITLES[a]} – ${name}`, description: `${PAGE_TITLES[a]} – ${name}.` };
    return { title: document.title, robots: 'noindex,follow' }; // search, cart, checkout, wishlist, compare, order pages
  }
  const setParams = (base, params) => { const s = params.toString(); return base + (s ? '?' + s : ''); };

  // ---------- views ----------
  function viewHome() {
    document.title = STORE.name;
    const tiles = categories.filter(c => c.slug !== 'accessories')
      .map(c => `<a class="cat-tile" href="/product-category/${c.slug}"><strong>${esc(c.name)}</strong><span>${c.count} product${c.count === 1 ? '' : 's'}</span></a>`).join('');
    const pools = products.filter(p => p.categories.includes('Pools'));
    const furniture = products.filter(p => p.categories.includes('Inflatable Furniture'));
    return `
      <section class="hero"><div class="wrap">
        <h1>${esc(STORE.tagline)}</h1>
        <p>Browse ${products.length} products across ${categories.length} categories, with prices in euros.</p>
        <a class="btn" href="/shop">Shop all products</a>
        <a class="btn ghost" href="/product-category/pools">View pools</a>
      </div></section>
      <section class="section"><div class="wrap">
        <div class="section-head"><h2>Shop by category</h2></div>
        <div class="cat-tiles">${tiles}</div>
      </div></section>
      <section class="section soft"><div class="wrap">
        <div class="section-head"><h2>Pools</h2><a href="/product-category/pools">See all pools</a></div>
        <ul class="grid">${pools.map(card).join('')}</ul>
      </div></section>
      <section class="section"><div class="wrap">
        <div class="section-head"><h2>Inflatable furniture</h2><a href="/product-category/inflatable-furniture">See all furniture</a></div>
        <ul class="grid">${furniture.map(card).join('')}</ul>
      </div></section>`;
  }

  function filterSort(list, params) {
    const q = (params.get('q') || '').trim().toLowerCase();
    const gs = params.getAll('group');
    const min = parseFloat(params.get('min')), max = parseFloat(params.get('max'));
    const type = params.get('type');
    let out = list.filter(p =>
      (!q || (p.name + ' ' + p.group + ' ' + p.categories.join(' ')).toLowerCase().includes(q)) &&
      (!gs.length || gs.includes(p.group)) &&
      (isNaN(min) || p.max >= min) && (isNaN(max) || p.min <= max) &&
      (!type || (type === 'fixed' ? !p.isRange : p.isRange)));
    const sort = params.get('sort') || 'default';
    const cmp = { name: (a, b) => a.name.localeCompare(b.name), 'price-asc': (a, b) => a.min - b.min, 'price-desc': (a, b) => b.max - a.max }[sort];
    if (cmp) out = [...out].sort(cmp);
    return out;
  }

  function viewShop(base, title, list, params, crumbTrail) {
    document.title = `${title} – ${STORE.name}`;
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

    const catList = `<li><a href="/shop"${current === 'all' ? ' aria-current="page"' : ''}><span>All products</span><span>${products.length}</span></a></li>` +
      categories.map(c => `<li><a href="/product-category/${c.slug}"${current === c.slug ? ' aria-current="page"' : ''}><span>${esc(c.name)}</span><span>${c.count}</span></a></li>`).join('');
    const groupChecks = groups.map(g => `<label class="check"><input type="checkbox" name="group" value="${esc(g)}"${params.getAll('group').includes(g) ? ' checked' : ''}> ${esc(g)}</label>`).join('');
    const first = (page - 1) * per + 1, last = Math.min(page * per, filtered.length);
    const pag = pages > 1 ? `<nav aria-label="Pagination"><ul class="pagination">
        ${page > 1 ? `<li><a href="${pageLink(page - 1)}" aria-label="Previous page">←</a></li>` : ''}
        ${Array.from({ length: pages }, (_, i) => i + 1).map(n => `<li><a href="${pageLink(n)}"${n === page ? ' aria-current="page"' : ''} aria-label="Page ${n}">${n}</a></li>`).join('')}
        ${page < pages ? `<li><a href="${pageLink(page + 1)}" aria-label="Next page">→</a></li>` : ''}
      </ul></nav>` : '';

    return `${crumbs(crumbTrail)}
      <div class="wrap"><h1 style="margin-top:1rem">${esc(title)}</h1></div>
      <div class="wrap shop">
        <aside>
          <button class="btn ghost sm filters-toggle" aria-expanded="false" aria-controls="filters">Filters</button>
          <form class="filters" id="filters" data-base="${esc(base)}">
            <h2>Categories</h2><ul>${catList}</ul>
            <h2>Product type</h2>${groupChecks}
            <h2>Price (€)</h2>
            <div class="price-inputs">
              <label class="sr-only" for="pmin">Minimum price</label><input id="pmin" name="min" type="number" min="0" step="1" placeholder="Min" value="${esc(params.get('min') || '')}">
              <span>–</span>
              <label class="sr-only" for="pmax">Maximum price</label><input id="pmax" name="max" type="number" min="0" step="1" placeholder="Max" value="${esc(params.get('max') || '')}">
            </div>
            <h2>Pricing</h2>
            <label class="check"><input type="radio" name="type" value=""${!params.get('type') ? ' checked' : ''}> All</label>
            <label class="check"><input type="radio" name="type" value="fixed"${params.get('type') === 'fixed' ? ' checked' : ''}> Single price</label>
            <label class="check"><input type="radio" name="type" value="range"${params.get('type') === 'range' ? ' checked' : ''}> Has options (price range)</label>
            ${params.get('q') ? `<input type="hidden" name="q" value="${esc(params.get('q'))}">` : ''}
            <button class="btn sm" type="submit">Apply filters</button>
            <a class="btn ghost sm" href="${base}${params.get('q') ? '?q=' + encodeURIComponent(params.get('q')) : ''}" style="margin-top:.5rem;width:100%">Clear</a>
          </form>
        </aside>
        <section aria-labelledby="results-label">
          <div class="toolbar">
            <p class="result-count" id="results-label">${filtered.length ? `Showing ${first}–${last} of ${filtered.length} result${filtered.length === 1 ? '' : 's'}` : 'No products match'}</p>
            <div class="controls">
              <label>Sort <select data-param="sort">
                <option value="default"${sel('sort', '')}${sel('sort', 'default')}>Default</option>
                <option value="name"${sel('sort', 'name')}>Name A–Z</option>
                <option value="price-asc"${sel('sort', 'price-asc')}>Price: low to high</option>
                <option value="price-desc"${sel('sort', 'price-desc')}>Price: high to low</option>
              </select></label>
              <label>Show <select data-param="per">${STORE.perPageOptions.map(n => `<option value="${n}"${n === per ? ' selected' : ''}>${n}</option>`).join('')}</select></label>
              <div class="view-toggle" role="group" aria-label="Layout">
                <button data-href="${withP('view', null)}" aria-pressed="${view === 'grid'}">Grid</button>
                <button data-href="${withP('view', 'list')}" aria-pressed="${view === 'list'}">List</button>
              </div>
            </div>
          </div>
          ${shown.length ? `<ul class="grid ${view}">${shown.map(card).join('')}</ul>` : `<div class="empty"><p>No products match these filters.</p><a class="btn" href="${base}">Clear filters</a></div>`}
          ${pag}
        </section>
      </div>`;
  }

  function viewProduct(slug) {
    const p = bySlug[slug];
    if (!p) return viewNotFound();
    document.title = `${p.name} – ${STORE.name}`;
    const primary = p.categories.find(c => c !== 'Accessories') || p.categories[0];
    const related = products.filter(x => x.id !== p.id && (x.group === p.group || x.categories.includes(primary))).slice(0, 4);
    const inWish = state.wishlist.includes(p.id), inCmp = state.compare.includes(p.id);
    const os = opts(p);
    const qtyBox = `<div class="qty"><button type="button" data-step="-1" aria-label="Decrease quantity">−</button><label class="sr-only" for="qty">Quantity</label><input id="qty" type="number" min="1" max="99" value="1" inputmode="numeric"><button type="button" data-step="1" aria-label="Increase quantity">+</button></div>`;
    const buy = os.length > 1
      ? `<div class="opt-pick"><label for="opt">${esc(p.optionName)}</label>
           <select id="opt" data-opt-select>${os.map(o => `<option value="${o.key}">${esc(o.label)} – ${money(o.price)}</option>`).join('')}</select>
           <p class="opt-price">Price: <b id="opt-price">${money(os[0].price)}</b></p></div>
         <div class="buy">${qtyBox}<button class="btn" data-add="${p.id}" data-qty-from="qty" data-opt-from="opt">Add to cart</button>`
      : os.length === 1
      ? `<p class="opt-one">${esc(p.optionName)}: <b>${esc(os[0].label)}</b></p>
         <div class="buy">${qtyBox}<button class="btn" data-add="${p.id}" data-qty-from="qty" data-opt="${os[0].key}">Add to cart</button>`
      : p.isRange
      ? `<p class="notice">This product comes in several options priced from ${money(p.min)} to ${money(p.max)}. Online ordering for this product is coming soon; please <a href="/contact">contact us</a> to order.</p>
         <div class="buy"><a class="btn" href="/contact">Contact us to order</a>`
      : `<div class="buy">
           <div class="qty"><button type="button" data-step="-1" aria-label="Decrease quantity">−</button><label class="sr-only" for="qty">Quantity</label><input id="qty" type="number" min="1" max="99" value="1" inputmode="numeric"><button type="button" data-step="1" aria-label="Increase quantity">+</button></div>
           <button class="btn" data-add="${p.id}" data-qty-from="qty">Add to cart</button>`;
    return `${crumbs([['Home', '/'], ['Shop', '/shop'], [primary, '/product-category/' + catSlug(primary)], [p.name]])}
      <div class="wrap product">
        <div>${gallery(p)}</div>
        <div>
          <h1>${esc(p.name)}</h1>
          ${priceHTML(p)}
          ${p.short ? `<p class="short-desc">${esc(p.short)}</p>` : ''}
          ${buy}
            <button class="toggle-btn wish" data-wish="${p.id}" aria-pressed="${inWish}" aria-label="Wishlist: ${esc(p.name)}">${wishIcon}</button>
            <button class="toggle-btn" data-cmp="${p.id}" aria-pressed="${inCmp}" aria-label="Compare: ${esc(p.name)}">${cmpIcon}</button>
          </div>
          ${FREE ? '<ul class="usps"><li>Free delivery to all EU countries</li><li>Pay by card or bank transfer</li><li>14-day right of withdrawal</li></ul>' : ''}
          <ul class="meta">
            <li><b>Product type</b><span>${esc(p.group)}</span></li>
            <li><b>Categories</b><span>${p.categories.map(c => `<a href="/product-category/${catSlug(c)}">${esc(c)}</a>`).join(', ')}</span></li>
            <li><b>Price</b><span>${esc(p.priceLabel)}${p.isRange ? ` (depends on ${esc((p.optionName || 'option').toLowerCase())})` : ''}</span></li>
          </ul>
          <div class="accordion">
            <h3><button aria-expanded="true" aria-controls="acc-desc" id="acc-desc-btn">Description</button></h3>
            <div class="panel desc" id="acc-desc" role="region" aria-labelledby="acc-desc-btn">${p.description /* cleaned to safe tags when the catalogue is built */ || `<p>${esc(p.name)} – ${esc(p.group.toLowerCase())}. For details about this product, please <a href="/contact">contact us</a>.</p>`}</div>
            <h3><button aria-expanded="false" aria-controls="acc-info" id="acc-info-btn">Additional information</button></h3>
            <div class="panel" id="acc-info" role="region" aria-labelledby="acc-info-btn" hidden>
              <p>Prices are in euros (${esc(p.currency)}). ${FREE ? 'Free delivery to all 27 EU countries.' : 'Delivery to EU countries; shipping is calculated at checkout.'} Pay by card or bank transfer. See <a href="/shipping">shipping</a> and <a href="/returns">returns</a>.</p>
            </div>
          </div>
        </div>
      </div>
      ${related.length ? `<section class="section soft"><div class="wrap"><h2>Related products</h2><ul class="grid">${related.map(card).join('')}</ul></div></section>` : ''}`;
  }

  const cartLines = () => state.cart.map(i => {
    const p = byId[i.id], o = optOf(p, i.opt), unit = o ? o.price : p.min;
    return { ...i, p, o, unit, key: lineKey(i.id, i.opt), line: unit * i.qty };
  });
  const optLine = l => l.o ? `<br><small>${esc(l.p.optionName)}: ${esc(l.o.label)}</small>` : '';
  const cartTotal = () => cartLines().reduce((s, l) => s + l.line, 0);
  const cartCount = () => state.cart.reduce((s, i) => s + i.qty, 0);

  function viewCart() {
    document.title = `Cart – ${STORE.name}`;
    const lines = cartLines();
    if (!lines.length) return `${crumbs([['Home', '/'], ['Cart']])}<div class="wrap empty"><h1>Your cart is empty</h1><a class="btn" href="/shop">Go to shop</a></div>`;
    return `${crumbs([['Home', '/'], ['Cart']])}
      <div class="wrap"><h1 style="margin-top:1rem">Cart</h1></div>
      <div class="wrap cart-layout">
        <div class="table-wrap"><table class="cart-table">
          <thead><tr><th>Product</th><th>Price</th><th>Quantity</th><th>Subtotal</th><th><span class="sr-only">Remove</span></th></tr></thead>
          <tbody>${lines.map(l => `<tr>
            <td class="item"><div class="item-cell"><div class="mini-thumb">${thumb(l.p)}</div><div><a href="/product/${l.p.slug}">${esc(l.p.name)}</a>${optLine(l)}</div></div></td>
            <td>${money(l.unit)}</td>
            <td><div class="qty"><button type="button" data-cart-step="-1" data-id="${l.key}" aria-label="Decrease quantity of ${esc(l.p.name)}">−</button><label class="sr-only" for="q${l.key}">Quantity of ${esc(l.p.name)}</label><input id="q${l.key}" type="number" min="1" max="99" value="${l.qty}" data-cart-qty="${l.key}"><button type="button" data-cart-step="1" data-id="${l.key}" aria-label="Increase quantity of ${esc(l.p.name)}">+</button></div></td>
            <td><b>${money(l.line)}</b></td>
            <td><button class="link-btn" data-remove="${l.key}">Remove<span class="sr-only"> ${esc(l.p.name)}${l.o ? ' ' + esc(l.o.label) : ''}</span></button></td>
          </tr>`).join('')}</tbody></table></div>
        <div class="totals">
          <h2>Cart totals</h2>
          <div class="row"><span>Subtotal</span><span>${money(cartTotal())}</span></div>
          <div class="row"><span>Shipping${FREE ? ' (EU)' : ''}</span><span>${shipText}</span></div>
          <div class="row total"><span>Total</span><span>${money(cartTotal())}</span></div>
          <a class="btn" href="/checkout">Proceed to checkout</a>
        </div>
      </div>`;
  }

  function viewCheckout() {
    document.title = `Checkout – ${STORE.name}`;
    const lines = cartLines();
    if (!lines.length) return `${crumbs([['Home', '/'], ['Cart', '/cart'], ['Checkout']])}<div class="wrap page"><h1>Checkout</h1><p>Your cart is empty. <a href="/shop">Go to shop</a>.</p></div>`;
    const status = {
      unknown: '',
      off: `<p class="notice">Online payment isn't available yet. Please <a href="/contact">contact us</a> to place an order.</p>`,
      test: `<p class="notice"><b>Test mode:</b> payments go to Stripe's test environment. Use a Stripe test card; no real money is taken.</p>`,
      live: '',
    }[checkoutMode] || '';
    const canPay = checkoutMode === 'test' || checkoutMode === 'live';
    const bank = !!(STORE.bankTransfer && STORE.bankTransfer.enabled);
    const method = state.payMethod && ((state.payMethod === 'card' && canPay) || (state.payMethod === 'bank' && bank)) ? state.payMethod : canPay || !bank ? 'card' : 'bank';
    const choose = bank ? `<fieldset class="pay-methods"><legend>Payment method</legend>
        <label class="check"><input type="radio" name="paymethod" value="card"${method === 'card' ? ' checked' : ''}${canPay ? '' : ' disabled'}> <span><b>Card and other online payment</b> (Stripe)${canPay ? '' : ' – not available yet'}</span></label>
        <label class="check"><input type="radio" name="paymethod" value="bank"${method === 'bank' ? ' checked' : ''}> <span><b>Bank transfer</b>: place your order now and pay by transfer. We'll email you our bank details and your payment reference.</span></label>
      </fieldset>` : '';
    return `${crumbs([['Home', '/'], ['Cart', '/cart'], ['Checkout']])}
      <div class="wrap page">
        <h1>Checkout</h1>
        ${method === 'card' ? status : ''}
        <div class="table-wrap" style="margin-top:1.5rem"><table><thead><tr><th>Product</th><th>Qty</th><th>Subtotal</th></tr></thead><tbody>
          ${lines.map(l => `<tr><td>${esc(l.p.name)}${optLine(l)}</td><td>${l.qty}</td><td>${money(l.line)}</td></tr>`).join('')}
          <tr><td colspan="2">Shipping${FREE ? ' to the EU' : ''}</td><td>${FREE ? 'Free' : 'Calculated on the next page'}</td></tr>
          <tr><th colspan="2">Subtotal</th><th>${money(cartTotal())}</th></tr></tbody></table></div>
        ${choose}
        <div id="pay-card"${method === 'card' ? '' : ' hidden'}>
        <p class="hint" style="margin-top:1rem">You'll enter your delivery address and pay on Stripe's secure payment page. We deliver to EU countries.
          By paying you agree to our <a href="/terms">terms and conditions</a>; see also our <a href="/returns">returns policy</a> and <a href="/privacy">privacy policy</a>.</p>
        <p id="checkout-error" class="notice err" role="alert" hidden></p>
        <div class="buy">
          <a class="btn ghost" href="/cart">Back to cart</a>
          <button class="btn" id="pay-btn" type="button"${canPay ? '' : ' disabled'}>Continue to secure payment</button>
        </div>
        </div>
        ${bank ? bankForm(method === 'bank') : ''}
      </div>`;
  }

  const EU = ['AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU', 'IE', 'IT', 'LV', 'LT', 'LU', 'MT', 'NL', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE'];
  const countryName = (() => { try { const d = new Intl.DisplayNames(['en'], { type: 'region' }); return c => d.of(c); } catch { return c => c; } })();
  function bankForm(show) {
    const f = (id, label, attrs = '', full = false) => `<div class="field${full ? ' full' : ''}"><label for="bt-${id}">${label}</label><input id="bt-${id}" name="${id}" ${attrs}></div>`;
    const countries = EU.map(c => [c, countryName(c)]).sort((a, b) => a[1].localeCompare(b[1]));
    return `<form id="bank-form" class="bank-form" novalidate${show ? '' : ' hidden'}>
      <h2>Your details</h2>
      <div class="fields">
        ${f('name', 'Full name', 'required autocomplete="name" maxlength="100"', true)}
        ${f('email', 'Email', 'type="email" required autocomplete="email" maxlength="200"')}
        ${f('phone', 'Phone <small>(optional)</small>', 'type="tel" autocomplete="tel" maxlength="40"')}
      </div>
      <h2>Delivery address</h2>
      <div class="fields">
        ${f('line1', 'Street and house number', 'required autocomplete="address-line1" maxlength="200"', true)}
        ${f('line2', 'Apartment, building, etc. <small>(optional)</small>', 'autocomplete="address-line2" maxlength="200"', true)}
        ${f('postal_code', 'Postcode', 'required autocomplete="postal-code" maxlength="20"')}
        ${f('city', 'Town or city', 'required autocomplete="address-level2" maxlength="100"')}
        <div class="field full"><label for="bt-country">Country</label><select id="bt-country" name="country" required autocomplete="country">
          <option value="">Choose a country</option>${countries.map(([c, n]) => `<option value="${c}">${esc(n)}</option>`).join('')}</select></div>
        <div class="field full"><label for="bt-note">Note for your order <small>(optional)</small></label><textarea id="bt-note" name="note" rows="3" maxlength="1000"></textarea></div>
      </div>
      <div class="hp" aria-hidden="true"><label for="bt-website">Leave this empty</label><input id="bt-website" name="website" tabindex="-1" autocomplete="off"></div>
      <p class="hint">After you place the order we'll email you our bank details and your payment reference.${STORE.bankTransfer.paymentDays ? ` Please pay within ${+STORE.bankTransfer.paymentDays} days.` : ''} We send your order once the payment has arrived.${FREE ? ' Delivery is free.' : ' Any delivery costs will be confirmed in that email.'}</p>
      <label class="check terms"><input type="checkbox" name="terms" required> <span>I have read and agree to the <a href="/terms">terms and conditions</a> and the <a href="/returns">returns policy</a>. See our <a href="/privacy">privacy policy</a> for how we use your details.</span></label>
      <p id="bank-error" class="notice err" role="alert" hidden></p>
      <div class="buy">
        <a class="btn ghost" href="/cart">Back to cart</a>
        <button class="btn" type="submit" id="bank-btn">Place order with obligation to pay</button>
      </div>
    </form>`;
  }
  async function placeBankOrder(form) {
    const err = document.getElementById('bank-error'), btn = document.getElementById('bank-btn');
    const v = n => (form.elements[n] && form.elements[n].value || '').trim();
    const missing = [...form.querySelectorAll('[required]')].filter(el => el.type === 'checkbox' ? !el.checked : !el.value.trim());
    if (missing.length || (v('email') && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v('email')))) {
      err.textContent = missing.some(el => el.type === 'checkbox') && missing.length === 1 ? 'Please agree to the terms and conditions to place your order.' : 'Please fill in the highlighted fields.';
      form.querySelectorAll('[required]').forEach(el => el.setAttribute('aria-invalid', String(missing.includes(el) || (el.name === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(el.value.trim())))));
      err.hidden = false; (missing[0] || form.elements.email).focus(); return;
    }
    btn.disabled = true; btn.textContent = 'Placing your order…'; err.hidden = true;
    try {
      const res = await fetch('/api/bank-order', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
        items: state.cart.map(i => ({ slug: byId[i.id].slug, option: i.opt || undefined, qty: i.qty })), expectedTotal: Math.round(cartTotal() * 100),
        customer: { name: v('name'), email: v('email'), phone: v('phone') },
        address: { line1: v('line1'), line2: v('line2'), postal_code: v('postal_code'), city: v('city'), country: v('country') },
        note: v('note'), website: v('website'), terms: form.elements.terms.checked,
      }) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || !d.ref) throw Object.assign(new Error(d.error || "We couldn't place your order. Please try again."), { refresh: d.refresh });
      try { sessionStorage.setItem('last_bank_order', JSON.stringify(d)); } catch { /* private mode */ }
      state.lastBankOrder = d; state.cart = []; save('cart'); renderDrawer();
      navigate('/order-received');
    } catch (e) {
      err.textContent = e.message + (e.refresh ? ' Reload the page to get the latest products and prices.' : '');
      err.hidden = false; btn.disabled = false; btn.textContent = 'Place order with obligation to pay';
    }
  }
  function viewOrderReceived() {
    document.title = `Order received – ${STORE.name}`;
    let d = state.lastBankOrder;
    if (!d) try { d = JSON.parse(sessionStorage.getItem('last_bank_order') || 'null'); } catch { d = null; }
    if (!d) return `${crumbs([['Home', '/'], ['Order received']])}<div class="wrap page"><h1>Order received</h1><p>We couldn't find your order details on this device. Your confirmation and our bank details are sent by email. Questions? <a href="/contact">Contact us</a>.</p></div>`;
    const bt = STORE.bankTransfer || {};
    const details = bt.iban ? `<div class="bank-details"><h2>Pay by bank transfer</h2><table><tbody>
        ${bt.accountName ? `<tr><th>Account holder</th><td>${esc(bt.accountName)}</td></tr>` : ''}
        <tr><th>IBAN</th><td>${esc(bt.iban)}</td></tr>
        ${bt.bic ? `<tr><th>BIC</th><td>${esc(bt.bic)}</td></tr>` : ''}${bt.bankName ? `<tr><th>Bank</th><td>${esc(bt.bankName)}</td></tr>` : ''}
        <tr><th>Amount</th><td>${money(d.total / 100)}</td></tr><tr><th>Payment reference</th><td><b>${esc(d.ref)}</b></td></tr></tbody></table>
        <p class="hint">Please use the payment reference so we can match your transfer${bt.paymentDays ? `, and pay within ${+bt.paymentDays} days` : ''}.</p></div>`
      : `<p>We'll email our bank details and your payment reference to <b>${esc(d.email)}</b> shortly. Please use the reference <b>${esc(d.ref)}</b> with your transfer${bt.paymentDays ? ` and pay within ${+bt.paymentDays} days` : ''}.</p>`;
    return `${crumbs([['Home', '/'], ['Order received']])}<div class="wrap page"><h1>Thank you for your order</h1>
      <p class="notice ok">Your order <b>${esc(d.ref)}</b> has been received and is awaiting payment by bank transfer. We send it as soon as your payment arrives.</p>
      ${details}
      <div class="table-wrap" style="margin-top:1.5rem"><table><thead><tr><th>Product</th><th>Qty</th><th>Amount</th></tr></thead><tbody>
        ${(d.items || []).map(i => `<tr><td>${esc(i.name)}</td><td>${i.quantity}</td><td>${money(i.amount / 100)}</td></tr>`).join('')}
        <tr><th colspan="2">Total</th><th>${money(d.total / 100)}</th></tr></tbody></table></div>
      <p style="margin-top:1.5rem"><a class="btn" href="/shop">Continue shopping</a></p></div>`;
  }

  async function startPayment(btn) {
    const errEl = document.getElementById('checkout-error');
    btn.disabled = true; btn.textContent = 'Opening payment page…'; errEl.hidden = true;
    try {
      const res = await fetch('/api/checkout', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
        items: state.cart.map(i => ({ slug: byId[i.id].slug, option: i.opt || undefined, qty: i.qty })),
        expectedTotal: Math.round(cartTotal() * 100),
      }) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || !d.url) throw Object.assign(new Error(d.error || "We couldn't start the payment. Please try again."), { refresh: d.refresh });
      location.href = d.url; // Stripe's hosted payment page
    } catch (e) {
      errEl.textContent = e.message + (e.refresh ? ' Reload the page to get the latest products and prices.' : '');
      errEl.hidden = false; btn.disabled = false; btn.textContent = 'Continue to secure payment';
    }
  }

  function viewOrderComplete(params) {
    document.title = `Thank you – ${STORE.name}`;
    const id = params.get('session_id') || '';
    setTimeout(async () => {
      const box = document.getElementById('order-box'); if (!box) return;
      try {
        const r = await fetch('/api/order?session_id=' + encodeURIComponent(id)); const d = await r.json();
        if (!r.ok) throw new Error(d.error);
        if (d.paid) { state.cart = []; save('cart'); renderDrawer(); }
        box.innerHTML = d.paid
          ? `<p class="notice ok">Thank you! Your payment was received${d.email ? ` and a confirmation is on its way to <b>${esc(d.email)}</b>` : ''}.</p>
             <div class="table-wrap"><table><tbody>${d.items.map(i => `<tr><td>${esc(i.name)}</td><td>× ${i.quantity}</td></tr>`).join('')}
             <tr><th>Total paid</th><th>${money(d.total / 100)}</th></tr></tbody></table></div>`
          : `<p class="notice">Your payment is being processed (status: ${esc(d.status)}). You'll receive an email once it's confirmed.</p>`;
      } catch { box.innerHTML = `<p class="notice">We couldn't load your order details. If you completed payment you'll receive a confirmation email; otherwise <a href="/contact">contact us</a>.</p>`; }
    }, 0);
    return `${crumbs([['Home', '/'], ['Order complete']])}<div class="wrap page"><h1>Order complete</h1><div id="order-box"><p>Loading your order…</p></div>
      <p style="margin-top:1.5rem"><a class="btn" href="/shop">Continue shopping</a></p></div>`;
  }

  function viewWishlist() {
    document.title = `Wishlist – ${STORE.name}`;
    const list = state.wishlist.map(id => byId[id]);
    return `${crumbs([['Home', '/'], ['Wishlist']])}<div class="wrap" style="padding:1rem 16px 3rem"><h1>Wishlist</h1>
      ${list.length ? `<ul class="grid">${list.map(card).join('')}</ul>` : '<div class="empty"><p>No products in your wishlist yet.</p><a class="btn" href="/shop">Go to shop</a></div>'}</div>`;
  }

  function viewCompare() {
    document.title = `Compare – ${STORE.name}`;
    const list = state.compare.map(id => byId[id]);
    if (!list.length) return `${crumbs([['Home', '/'], ['Compare']])}<div class="wrap empty"><h1>Compare</h1><p>No products selected for comparison.</p><a class="btn" href="/shop">Go to shop</a></div>`;
    const row = (label, fn) => `<tr><th scope="row">${label}</th>${list.map(p => `<td>${fn(p)}</td>`).join('')}</tr>`;
    return `${crumbs([['Home', '/'], ['Compare']])}<div class="wrap" style="padding:1rem 16px 3rem"><h1>Compare</h1>
      <div class="table-wrap"><table>
        <thead><tr><th scope="col"><span class="sr-only">Attribute</span></th>${list.map(p => `<th scope="col"><a href="/product/${p.slug}">${esc(p.name)}</a></th>`).join('')}</tr></thead>
        <tbody>
          ${row('Price', priceHTML)}
          ${row('Product type', p => esc(p.group))}
          ${row('Categories', p => esc(p.categories.join(', ')))}
          ${row('Options', p => opts(p).length > 1 ? `${opts(p).length} ${esc(p.optionName.toLowerCase())}s` : p.isRange ? 'Yes (price varies)' : 'No')}
          ${row('', p => `<button class="link-btn" data-cmp="${p.id}" aria-pressed="true">Remove<span class="sr-only"> ${esc(p.name)}</span></button>`)}
        </tbody></table></div></div>`;
  }

  function viewSimple(title, body) {
    document.title = `${title} – ${STORE.name}`;
    return `${crumbs([['Home', '/'], [title]])}<div class="wrap page"><h1>${esc(title)}</h1>${body}</div>`;
  }
  // Information and legal pages. Their text lives in js/pages.js; business details in js/config.js.
  const PAGE_TITLES = { about: 'About', contact: 'Contact', terms: 'Terms and conditions', returns: 'Returns and right of withdrawal',
    shipping: 'Shipping and delivery', privacy: 'Privacy policy', imprint: 'Legal notice' };
  function businessBlock() {
    const b = STORE.business || {};
    const rows = [['Business name', b.legalName], ['Address', b.address], ['Email', b.email && `<a href="mailto:${esc(b.email)}">${esc(b.email)}</a>`],
      ['Phone', b.phone], ['VAT number', b.vatNumber], ['Company registration', b.registration]]
      .filter(r => r[1]).map(([k, v]) => `<li><b>${k}</b><span>${k === 'Email' ? v : esc(v)}</span></li>`).join('');
    return rows ? `<ul class="meta">${rows}</ul>` : '';
  }
  function viewInfoPage(key) {
    const raw = (window.STORE_PAGES || {})[key];
    const body = raw && window.fillStorePage ? window.fillStorePage(raw, STORE) : raw;
    const extra = key === 'contact' ? businessBlock() : '';
    return viewSimple(PAGE_TITLES[key], body || extra
      ? `${extra}${body || ''}`
      : `<p>This page is being prepared. For any questions please <a href="/contact">contact us</a>.</p>`);
  }
  function viewNotFound() {
    document.title = `Page not found – ${STORE.name}`;
    return `<div class="wrap empty"><h1>Page not found</h1><a class="btn" href="/">Back to home</a></div>`;
  }

  // ---------- router ----------
  function render() {
    const { parts, params } = parseHash();
    let html;
    const [a, b] = parts;
    if (!a) html = viewHome();
    else if (a === 'shop') html = viewShop('/shop', 'Shop', products, params, [['Home', '/'], ['Shop']]);
    else if (a === 'search') {
      const q = params.get('q') || '';
      html = viewShop('/search', q ? `Search results for “${q}”` : 'Search', products, params, [['Home', '/'], ['Search']]);
    } else if (a === 'product-category' && b) {
      const c = categories.find(x => x.slug === b);
      html = c ? viewShop('/product-category/' + b, c.name, products.filter(p => p.categories.includes(c.name)), params, [['Home', '/'], ['Shop', '/shop'], [c.name]]) : viewNotFound();
    } else if (a === 'product' && b) html = viewProduct(b);
    else if (a === 'cart') html = viewCart();
    else if (a === 'checkout') html = viewCheckout();
    else if (a === 'wishlist') html = viewWishlist();
    else if (a === 'compare') html = viewCompare();
    else if (a === 'order-complete') html = viewOrderComplete(params);
    else if (a === 'order-received') html = viewOrderReceived();
    else if (PAGE_TITLES[a]) html = viewInfoPage(a);
    else html = viewNotFound();
    main.innerHTML = html;
    setHead(headFor(a, b, params));
    document.getElementById('search-input').value = a === 'search' ? (params.get('q') || '') : '';
    document.querySelectorAll('.site-nav a').forEach(l => {
      const h = l.getAttribute('href');
      l.toggleAttribute('aria-current', h === '/' + parts.join('/') || (h === '/' && !a));
      if (l.hasAttribute('aria-current')) l.setAttribute('aria-current', 'page');
    });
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
  function toggleList(k, id, label) {
    const has = state[k].includes(id);
    state[k] = has ? state[k].filter(x => x !== id) : [...state[k], id];
    save(k);
    document.querySelectorAll(`[data-${k === 'wishlist' ? 'wish' : 'cmp'}="${id}"]`).forEach(b => b.setAttribute('aria-pressed', String(!has)));
    toast(`${has ? 'Removed from' : 'Added to'} ${label}`);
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
    document.getElementById('cart-open').setAttribute('aria-label', `Open cart, ${counts.cart} item${counts.cart === 1 ? '' : 's'}`);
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
        <button class="icon-btn" data-remove="${l.key}" aria-label="Remove ${esc(l.p.name)}${l.o ? ' ' + esc(l.o.label) : ''}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
      </li>`).join('')}</ul>
      <div class="drawer-foot">
        <div class="totals" style="border:0;padding:0"><div class="row total"><span>Subtotal</span><span>${money(cartTotal())}</span></div></div>
        <a class="btn ghost" href="/cart">View cart</a>
        <a class="btn" href="/checkout">Checkout</a>
      </div>` : '<div class="empty"><p>Your cart is empty.</p><a class="btn" href="/shop">Go to shop</a></div>';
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
  function closeMenus() {
    nav.classList.remove('open'); menuBtn.setAttribute('aria-expanded', 'false'); menuBtn.setAttribute('aria-label', 'Open menu');
    subLi.classList.remove('open'); subBtn.setAttribute('aria-expanded', 'false');
  }

  let toastTimer;
  function toast(msg) {
    const t = document.querySelector('.toast'); t.textContent = msg; t.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 2200);
  }

  // ---------- events ----------
  document.addEventListener('click', e => {
    const t = e.target.closest('button, a'); if (!t) return;
    // Internal links change the page without a full reload. Admin, API and file links load normally.
    if (t.tagName === 'A') {
      const href = t.getAttribute('href') || '';
      if (href.startsWith('/') && !href.startsWith('//') && !/^\/(admin|api|images|css|js)(\/|\.|$)/.test(href) && !t.target && !t.hasAttribute('download')
        && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey && e.button === 0) {
        e.preventDefault(); closeDrawer(); closeMenus(); navigate(href); return;
      }
    }
    if (t.dataset.add) {
      const qtyEl = t.dataset.qtyFrom && document.getElementById(t.dataset.qtyFrom);
      const optEl = t.dataset.optFrom && document.getElementById(t.dataset.optFrom);
      addToCart(+t.dataset.add, qtyEl ? +qtyEl.value : 1, optEl ? optEl.value : (t.dataset.opt || ''));
    } else if (t.dataset.wish) toggleList('wishlist', +t.dataset.wish, 'wishlist');
    else if (t.dataset.cmp) toggleList('compare', +t.dataset.cmp, 'compare');
    else if (t.dataset.remove) { const k = t.dataset.remove; state.cart = state.cart.filter(i => lineKey(i.id, i.opt) !== k); save('cart'); renderDrawer(); toast('Removed from cart'); if (parseHash().parts[0] === 'cart') rerenderKeepFocus(); }
    else if (t.dataset.cartStep) { const k = t.dataset.id; const l = state.cart.find(i => lineKey(i.id, i.opt) === k); if (l) setQty(k, l.qty + +t.dataset.cartStep); }
    else if (t.dataset.step) { const q = document.getElementById('qty'); q.value = Math.max(1, Math.min(99, (+q.value || 1) + +t.dataset.step)); }
    else if (t.dataset.gallery) {
      const p = bySlug[parseHash().parts[1]]; const i = +t.dataset.gallery; const main = document.getElementById('gallery-main');
      if (p && main) {
        main.src = imgUrl(p.images[i]); main.alt = `${p.name}, image ${i + 1} of ${p.images.length}`;
        document.querySelectorAll('[data-gallery]').forEach(b => b.setAttribute('aria-pressed', String(b === t)));
      }
    }
    else if (t.id === 'pay-btn') startPayment(t);
    else if (t.dataset.href) navigate(t.dataset.href);
    else if (t.classList.contains('filters-toggle')) { const f = document.getElementById('filters'); const o = f.classList.toggle('open'); t.setAttribute('aria-expanded', String(o)); }
    else if (t.matches('.accordion button')) {
      const open = t.getAttribute('aria-expanded') === 'true';
      t.setAttribute('aria-expanded', String(!open)); document.getElementById(t.getAttribute('aria-controls')).hidden = open;
    } else if (t === menuBtn) {
      const o = nav.classList.toggle('open'); menuBtn.setAttribute('aria-expanded', String(o)); menuBtn.setAttribute('aria-label', o ? 'Close menu' : 'Open menu');
    } else if (t === subBtn) {
      const o = subLi.classList.toggle('open'); subBtn.setAttribute('aria-expanded', String(o));
    } else if (t === openBtn) { renderDrawer(); openDrawer(); }
    else if (t.id === 'cart-close') closeDrawer();
    else if (t.tagName === 'A' && drawer.contains(t)) closeDrawer();
  });
  backdrop.addEventListener('click', closeDrawer);
  document.addEventListener('click', e => { if (!subLi.contains(e.target)) { subLi.classList.remove('open'); subBtn.setAttribute('aria-expanded', 'false'); } });
  // Desktop: the Shop panel also opens on hover (with a short delay so it doesn't flicker).
  const hoverNav = window.matchMedia('(hover: hover) and (min-width: 761px)');
  let hoverTimer;
  const setMega = o => { clearTimeout(hoverTimer); hoverTimer = setTimeout(() => { subLi.classList.toggle('open', o); subBtn.setAttribute('aria-expanded', String(o)); }, o ? 120 : 220); };
  subLi.addEventListener('mouseenter', () => { if (hoverNav.matches) setMega(true); });
  subLi.addEventListener('mouseleave', () => { if (hoverNav.matches) setMega(false); });
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    if (drawer.classList.contains('open')) closeDrawer();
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
    const t = e.target;
    if (t.dataset.param) {
      const { parts, params } = parseHash(); params.set(t.dataset.param, t.value); params.delete('page');
      if (t.dataset.param === 'sort' && t.value === 'default') params.delete('sort');
      navigate(setParams('/' + parts.join('/'), params));
    } else if (t.dataset.cartQty) setQty(t.dataset.cartQty, t.value);
    else if (t.name === 'paymethod') {
      state.payMethod = t.value;
      document.getElementById('pay-card').hidden = t.value !== 'card';
      document.getElementById('bank-form').hidden = t.value !== 'bank';
    }
    else if (t.dataset.optSelect !== undefined) {
      const p = bySlug[parseHash().parts[1]], o = optOf(p, t.value), el = document.getElementById('opt-price');
      if (o && el) el.textContent = money(o.price);
    }
    else if (t.id === 'qty') t.value = Math.max(1, Math.min(99, parseInt(t.value, 10) || 1));
  });
  document.addEventListener('submit', e => {
    if (e.target.id === 'bank-form') { e.preventDefault(); placeBankOrder(e.target); return; }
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
    const from = p => p.isRange ? 'from ' + money(p.min) : money(p.min);
    const col = g => {
      const list = products.filter(p => p.group === g);
      return `<div class="mega-col"><h3><a href="${gLink(g)}">${esc(GROUP_TITLES[g] || g)} <span class="count">${list.length}</span></a></h3><ul>` +
        list.slice(0, 5).map(p => `<li><a href="/product/${p.slug}"><span>${esc(p.name)}</span><small>${from(p)}</small></a></li>`).join('') +
        (list.length > 5 ? `<li><a class="more" href="${gLink(g)}">View all ${list.length}</a></li>` : '') + '</ul></div>';
    };
    const feat = products.find(p => p.group === 'Pool with integrated seating' && p.images.length) || products.find(p => p.images.length) || products[0];
    const featHTML = feat ? `<a class="mega-feature" href="/product/${feat.slug}">
        ${feat.images.length ? `<img src="${esc(imgUrl(feat.images[0]))}" alt="" loading="lazy" width="320" height="220">` : ''}
        <span class="feat-tag">Featured</span><strong>${esc(feat.name)}</strong><span>${from(feat)}</span></a>` : '';
    const usps = [FREE ? 'Free delivery to all 27 EU countries' : 'Delivery to all EU countries', 'Pay by card or bank transfer', '14-day right of withdrawal', '2-year legal guarantee'];
    document.getElementById('mega').innerHTML = `<div class="wrap mega-inner">
        <div class="mega-cols">${gs.map(col).join('')}</div>
        <aside class="mega-side">${featHTML}<ul class="usps">${usps.map(u => `<li>${esc(u)}</li>`).join('')}</ul></aside>
      </div>
      <div class="mega-foot"><div class="wrap"><a href="/shop">Shop all ${products.length} products →</a>
        ${categories.map(c => `<a href="/product-category/${c.slug}">${esc(c.name)}</a>`).join('')}</div></div>`;
  })();
  document.getElementById('footer-cats').innerHTML = categories.map(c => `<li><a href="/product-category/${c.slug}">${esc(c.name)}</a></li>`).join('');
  updateBadges(); renderDrawer(); render();
})();
