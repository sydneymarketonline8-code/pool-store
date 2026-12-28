(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const slug = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const key = name => String(name).trim().toLowerCase();
  const eur = n => '€' + Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const kb = n => n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.ceil(n / 1024) + ' KB';

  const REQUIRED = ['product_name', 'broad_product_group', 'site_categories', 'minimum_price_eur', 'maximum_price_eur'];
  const STANDARD = ['product_name', 'broad_product_group', 'site_categories', 'displayed_price_eur', 'minimum_price_eur', 'maximum_price_eur',
    'price_is_variant_range', 'option_name', 'options', 'currency', 'short_description', 'description', 'image', 'gallery', 'product_url', 'source_catalog_page', 'checked_date'];
  const PRICE_DERIVED = ['displayed_price_eur', 'price_is_variant_range'];
  const MAX_IMAGE = 15 * 1024 * 1024;
  const IMG_TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' };

  const state = { current: { cols: [], rows: [] }, files: [], backups: [], upload: null, uploadName: '', images: [], filter: 'all', busy: false,
    links: new Map(), linkItems: [], linksBusy: false };
  const splitList = s => (s || '').split(';').map(x => x.trim()).filter(Boolean);
  const linksOf = r => (r.product_url || '').split(/[;\s]+/).map(x => x.trim()).filter(Boolean);
  const isExternal = u => /^https?:\/\//i.test(u);

  // ---------- CSV ----------
  function parseCSV(text) {
    const rows = []; let row = [], cell = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) { if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c; }
      else if (c === '"') q = true;
      else if (c === ',') { row.push(cell); cell = ''; }
      else if (c === '\n' || c === '\r') {
        if (c === '\r' && text[i + 1] === '\n') i++;
        row.push(cell); cell = ''; if (row.some(v => v.trim() !== '')) rows.push(row); row = [];
      } else cell += c;
    }
    row.push(cell); if (row.some(v => v.trim() !== '')) rows.push(row);
    return rows;
  }
  function toTable(text) {
    const [head = [], ...body] = parseCSV(text.replace(/^\uFEFF/, ''));
    const cols = head.map(h => h.trim());
    return { cols, rows: body.map(r => Object.fromEntries(cols.map((c, i) => [c, (r[i] ?? '').trim()]))) };
  }
  const cell = v => /[",\r\n]|^\s|\s$/.test(v) ? '"' + String(v).replace(/"/g, '""') + '"' : String(v);
  const toCSV = (cols, rows) => [cols.map(cell).join(','), ...rows.map(r => cols.map(c => cell(r[c] ?? '')).join(','))].join('\n') + '\n';
  function download(name, text) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['\uFEFF' + text], { type: 'text/csv;charset=utf-8' }));
    a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  // ---------- API ----------
  async function api(path, opts = {}) {
    const res = await fetch(path, { ...opts, headers: { 'X-Admin-Request': '1', ...(opts.headers || {}) } });
    const data = await res.json().catch(() => ({ error: `Server returned ${res.status}` }));
    if (res.status === 401 && data.authRequired) { showLogin('Your session ended. Please sign in again.'); }
    if (!res.ok) throw Object.assign(new Error(data.error || `Server returned ${res.status}`), { details: data.details, status: res.status });
    return data;
  }

  // ---------- sign in ----------
  function showLogin(message = '', setup = false) {
    $('app').hidden = true; $('login').hidden = false;
    $('logout').hidden = true; $('open-password').hidden = true;
    $('setup-msg').hidden = !setup; $('login-form').hidden = setup;
    $('login-error').textContent = message;
    document.title = 'Sign in – Catalogue admin';
    if (!setup) setTimeout(() => $('login-password').focus(), 0);
  }
  function showApp() {
    $('login').hidden = true; $('app').hidden = false;
    $('logout').hidden = false; $('open-password').hidden = false;
    $('login-password').value = ''; document.title = 'Catalogue admin';
  }
  async function init() {
    try {
      const s = await api('/admin/api/session');
      $('pw-hint').textContent = `(at least ${s.minLength} characters)`; state.minLength = s.minLength;
      if (s.setupRequired) return showLogin('', true);
      if (!s.authenticated) return showLogin();
      showApp(); await loadCurrent();
    } catch (e) {
      $('server-error').hidden = false;
      $('server-error').innerHTML = `Can't reach the admin server (${esc(e.message)}). Start it with <code>node tools/serve.mjs</code> and open this page from <code>http://127.0.0.1:5173/admin.html</code>.`;
    }
  }
  $('login-form').addEventListener('submit', async e => {
    e.preventDefault();
    const pw = $('login-password').value;
    if (!pw) { $('login-error').textContent = 'Enter the password.'; return; }
    const btn = $('login-submit'); btn.disabled = true; $('login-error').textContent = '';
    try {
      await api('/admin/api/login', { method: 'POST', body: JSON.stringify({ password: pw }), headers: { 'Content-Type': 'application/json' } });
      showApp(); await loadCurrent(); $('main').focus();
    } catch (err) {
      $('login-error').textContent = err.message; $('login-password').select();
    } finally { btn.disabled = false; }
  });
  $('logout').addEventListener('click', async () => {
    try { await api('/admin/api/logout', { method: 'POST' }); } catch { /* signed out anyway */ }
    state.upload = null; state.images.forEach(i => URL.revokeObjectURL(i.url)); state.images = [];
    showLogin('You have signed out.');
  });
  const dlg = $('password-dialog');
  $('open-password').addEventListener('click', () => { $('password-form').reset(); $('pw-error').textContent = ''; dlg.showModal(); $('pw-current').focus(); });
  $('pw-cancel').addEventListener('click', () => dlg.close());
  $('password-form').addEventListener('submit', async e => {
    e.preventDefault();
    const current = $('pw-current').value, next = $('pw-next').value;
    if (next.length < (state.minLength || 10)) { $('pw-error').textContent = `The new password must be at least ${state.minLength || 10} characters.`; return; }
    if (next !== $('pw-again').value) { $('pw-error').textContent = "The new passwords don't match."; return; }
    try {
      await api('/admin/api/password', { method: 'POST', body: JSON.stringify({ current, next }), headers: { 'Content-Type': 'application/json' } });
      dlg.close(); toast('Password changed. Other browsers have been signed out.');
    } catch (err) { $('pw-error').textContent = err.message; }
  });
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-reveal]'); if (!b) return;
    const input = $(b.dataset.reveal); const show = input.type === 'password';
    input.type = show ? 'text' : 'password'; b.textContent = show ? 'Hide' : 'Show'; b.setAttribute('aria-pressed', String(show));
  });

  async function loadCurrent() {
    try {
      const d = await api('/admin/api/catalogue');
      state.current = toTable(d.csv || ''); state.files = d.images; state.backups = d.backups; state.payments = d.payments;
      $('server-error').hidden = true;
      renderChecklist(); loadOrders(); loadReviews();
    } catch (e) {
      if (e.status === 401) return;
      $('server-error').hidden = false;
      $('server-error').innerHTML = `Can't reach the admin server (${esc(e.message)}). Start it with <code>node tools/serve.mjs</code> and open this page from <code>http://127.0.0.1:5173/admin.html</code>.`;
    }
    renderStats(); renderBackups(); render(); renderLinks();
  }

  // ---------- launch checklist ----------
  function renderChecklist() {
    const pay = state.payments || { mode: 'off' };
    const biz = (window.STORE && window.STORE.business) || {};
    const pages = window.STORE_PAGES || {};
    const missingBiz = [['legalName', 'business name'], ['address', 'address'], ['email', 'email'], ['vatNumber', 'VAT number']].filter(([k]) => !biz[k]).map(([, l]) => l);
    const legal = { terms: 'Terms and conditions', returns: 'Returns and right of withdrawal', shipping: 'Shipping and delivery', privacy: 'Privacy policy', imprint: 'Legal notice' };
    const missingPages = Object.entries(legal).filter(([k]) => !pages[k]).map(([, l]) => l);
    const ranged = state.current.rows.filter(r => r.minimum_price_eur !== r.maximum_price_eur && !(r.options || '').trim()).length;
    const noImg = state.current.rows.filter(r => !r.image && !r.gallery && !r.Images).length;
    const items = [
      [pay.mode === 'live' ? 'done' : pay.mode === 'test' ? 'warn' : 'todo', 'Stripe payments',
        pay.mode === 'live' ? 'Live: real payments are taken.' : pay.mode === 'test' ? 'Test mode: no real money is taken. Switch STRIPE_SECRET_KEY to your sk_live_ key to go live.' : 'Not set up. Set STRIPE_SECRET_KEY on the server (start with your sk_test_ key).'],
      [pay.webhook ? 'done' : 'todo', 'Order recording (Stripe webhook)', pay.webhook ? 'Paid orders are saved to the Orders list below.' : 'Set STRIPE_WEBHOOK_SECRET so every paid order is recorded, even if the customer closes the page.'],
      [pay.shippingRates || (window.STORE.shipping && window.STORE.shipping.freeEU) ? 'done' : 'todo', 'Shipping costs', pay.shippingRates ? `${pay.shippingRates} Stripe shipping option(s) offered at checkout.` : window.STORE.shipping && window.STORE.shipping.freeEU ? 'Free delivery to all EU countries (set in js/config.js), shown in the shop and at checkout.' : 'No shipping rates set, so checkout charges no delivery. Create shipping rates in Stripe and set STRIPE_SHIPPING_RATES, or set shipping.freeEU in js/config.js.'],
      [pay.automaticTax ? 'done' : 'warn', 'VAT', pay.automaticTax ? 'Stripe Tax calculates VAT at checkout.' : 'Prices are charged as listed. Check with your accountant whether they include VAT, or enable Stripe Tax (STRIPE_AUTOMATIC_TAX=1).'],
      [missingBiz.length ? 'todo' : 'done', 'Business details', missingBiz.length ? `Missing in js/config.js: ${missingBiz.join(', ')}.` : 'Shown on the Contact and Legal notice pages.'],
      [missingPages.length ? 'todo' : 'done', 'Legal pages', missingPages.length ? `Still empty in js/pages.js: ${missingPages.join(', ')}.` : 'All written.'],
      ...(window.STORE && window.STORE.bankTransfer && window.STORE.bankTransfer.enabled ? [[window.STORE.bankTransfer.iban ? 'done' : 'warn', 'Bank transfer',
        window.STORE.bankTransfer.iban ? 'Offered at checkout; your bank details are shown to the customer after ordering.' : 'Offered at checkout. Your bank details aren\'t in js/config.js yet, so use "Email bank details" on each order below, or add them to show them automatically.']] : []),
      [location.protocol === 'https:' ? 'done' : 'warn', 'HTTPS', location.protocol === 'https:' ? 'This admin is served over HTTPS.' : "You're on HTTP, which is fine on this computer. The public store must use HTTPS."],
      [noImg ? 'warn' : 'done', 'Product images', noImg ? `${noImg} product(s) have no image.` : 'Every product has an image.'],
      [ranged ? 'warn' : 'done', 'Products with options', ranged ? `${ranged} product(s) have a price range but no options, so they can't be bought online. Add an options column, e.g. 2 m=448.50; 3 m=487.50.` : 'Every product can be bought online.'],
    ];
    $('pay-mode').className = 'status ' + pay.mode;
    $('pay-mode').textContent = { live: 'Live payments', test: 'Test payments', off: 'Payments off' }[pay.mode];
    $('checklist').innerHTML = items.map(([s, t, d]) => `<li class="${s}"><span class="mark" aria-hidden="true">${s === 'done' ? '✓' : '!'}</span>
      <div><b>${esc(t)}</b><span class="sr-only"> (${s === 'done' ? 'done' : s === 'warn' ? 'check' : 'to do'})</span><small>${esc(d)}</small></div></li>`).join('');
  }

  // ---------- orders ----------
  async function loadOrders() {
    try { state.orders = (await api('/admin/api/orders')).orders; } catch (e) { if (e.status !== 401) $('orders').innerHTML = `<p class="notice err">Couldn't load orders: ${esc(e.message)}</p>`; return; }
    const o = state.orders;
    const fmtMoney = (c, cur) => c == null ? '–' : new Intl.NumberFormat('en-IE', { style: 'currency', currency: (cur || 'eur').toUpperCase() }).format(c / 100);
    const addr = a => a ? [a.line1, a.line2, `${a.postal_code || ''} ${a.city || ''}`.trim(), a.country].filter(Boolean).map(esc).join(', ') : '–';
    $('orders').innerHTML = o.length ? `<div class="table-wrap"><table class="admin-table">
      <thead><tr><th>Date</th><th>Customer</th><th>Items</th><th>Total</th><th>Status</th><th>Delivery address</th></tr></thead>
      <tbody>${o.map(x => `<tr>
        <td>${esc(new Date(x.created).toLocaleString())}${x.mode === 'test' ? '<br><span class="status test">Test</span>' : ''}${x.mode === 'bank' ? `<br><small>Bank transfer</small><br><b>${esc(x.ref)}</b>` : ''}</td>
        <td>${esc(x.customer.name)}<br><small>${esc(x.customer.email)}${x.customer.phone ? '<br>' + esc(x.customer.phone) : ''}${x.lang && x.lang !== 'en' ? '<br>Language: ' + esc(x.lang.toUpperCase()) : ''}</small></td>
        <td><ul class="order-items">${x.items.map(i => `<li>${i.quantity} × ${esc(i.name)}</li>`).join('')}</ul></td>
        <td>${fmtMoney(x.total, x.currency)}${x.shipping ? `<br><small>incl. ${fmtMoney(x.shipping, x.currency)} shipping</small>` : ''}</td>
        <td><span class="status ${x.status === 'paid' ? 'new' : x.status === 'awaiting_payment' ? 'test' : 'removed'}">${esc(STATUS_LABEL[x.status] || x.status)}</span>${x.mode === 'bank' ? bankActions(x) : ''}</td>
        <td>${esc(x.shippingName)}${x.shippingName ? '<br>' : ''}<small>${addr(x.shippingAddress)}</small>${x.note ? `<br><small><b>Note:</b> ${esc(x.note)}</small>` : ''}</td></tr>`).join('')}</tbody></table></div>`
      : '<p>No orders yet. Paid orders appear here, and Stripe also emails you about each payment (turn this on under Settings → Notifications in Stripe).</p>';
  }
  const STATUS_LABEL = { paid: 'Paid', awaiting_payment: 'Awaiting transfer', cancelled: 'Cancelled', unpaid: 'Unpaid' };
  const fmtEur = c => c == null ? '' : new Intl.NumberFormat('en-IE', { style: 'currency', currency: 'EUR' }).format(c / 100);
  // A ready-to-send email with the bank details (from js/config.js, or placeholders to fill in).
  function bankMailto(x) {
    const bt = (window.STORE && window.STORE.bankTransfer) || {}, shop = (window.STORE && window.STORE.name) || 'our shop';
    const lines = [
      `Hello ${x.customer.name},`, '', `Thank you for your order ${x.ref} at ${shop}.`, '',
      'Items:', ...x.items.map(i => `  ${i.quantity} x ${i.name}: ${fmtEur(i.amount)}`), '',
      `Total to pay: ${fmtEur(x.total)}`, '', 'Please transfer the amount to:',
      `  Account holder: ${bt.accountName || '[account holder]'}`, `  IBAN: ${bt.iban || '[IBAN]'}`, `  BIC: ${bt.bic || '[BIC]'}`,
      ...(bt.bankName ? [`  Bank: ${bt.bankName}`] : []), `  Payment reference: ${x.ref}`, '',
      bt.paymentDays ? `Please pay within ${bt.paymentDays} days. We send your order as soon as the payment arrives.` : 'We send your order as soon as the payment arrives.',
      '', 'Kind regards,', shop,
    ];
    return 'mailto:' + encodeURIComponent(x.customer.email) + '?subject=' + encodeURIComponent(`Your order ${x.ref}: bank transfer details`) + '&body=' + encodeURIComponent(lines.join('\n'));
  }
  const bankActions = x => `<div class="order-actions"><a class="btn ghost sm" href="${esc(bankMailto(x))}">Email bank details</a>
    ${x.status !== 'paid' ? `<button class="btn ghost sm" type="button" data-order-status="paid" data-order="${esc(x.id)}">Mark paid</button>` : ''}
    ${x.status === 'awaiting_payment' ? `<button class="btn ghost sm" type="button" data-order-status="cancelled" data-order="${esc(x.id)}">Cancel</button>` : ''}
    ${x.status !== 'awaiting_payment' ? `<button class="link-btn" type="button" data-order-status="awaiting_payment" data-order="${esc(x.id)}">Set back to awaiting</button>` : ''}</div>`;
  document.addEventListener('click', async e => {
    const b = e.target.closest('[data-order-status]'); if (!b) return;
    const st = b.dataset.orderStatus, id = b.dataset.order;
    if (st === 'cancelled' && !confirm(`Cancel order ${id}?`)) return;
    b.disabled = true;
    try { await api('/admin/api/orders/status', { method: 'POST', body: JSON.stringify({ id, status: st }), headers: { 'Content-Type': 'application/json' } }); toast(`${id}: ${STATUS_LABEL[st]}`); await loadOrders(); }
    catch (err) { b.disabled = false; toast('Could not update the order: ' + err.message); }
  });
  function ordersCSV() {
    const cols = ['date', 'mode', 'reference', 'status', 'name', 'email', 'phone', 'items', 'total_eur', 'shipping_eur', 'ship_to', 'address', 'stripe_session'];
    const rows = (state.orders || []).map(x => ({
      date: x.created, mode: x.mode, reference: x.ref || '', status: x.status, name: x.customer.name, email: x.customer.email, phone: x.customer.phone, language: x.lang || '',
      items: x.items.map(i => `${i.quantity} x ${i.name}`).join('; '), total_eur: x.total != null ? (x.total / 100).toFixed(2) : '',
      shipping_eur: x.shipping != null ? (x.shipping / 100).toFixed(2) : '', ship_to: x.shippingName,
      address: x.shippingAddress ? [x.shippingAddress.line1, x.shippingAddress.line2, x.shippingAddress.postal_code, x.shippingAddress.city, x.shippingAddress.country].filter(Boolean).join(', ') : '',
      stripe_session: x.id,
    }));
    download('orders.csv', toCSV(cols, rows));
  }
  $('orders-refresh').addEventListener('click', loadOrders);
  $('orders-csv').addEventListener('click', ordersCSV);

  // ---------- reviews ----------
  const EU = ['AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU', 'IE', 'IT', 'LV', 'LT', 'LU', 'MT', 'NL', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE'];
  const region = (() => { try { const d = new Intl.DisplayNames(['en'], { type: 'region' }); return c => d.of(c); } catch { return c => c; } })();
  const REVIEW_LABEL = { pending: 'Waiting for approval', approved: 'Shown on the site', rejected: 'Rejected' };
  state.reviewFilter = '';
  const starsTxt = n => `<span class="review-stars" aria-label="${n} out of 5">${'★'.repeat(n)}<span class="off">${'★'.repeat(5 - n)}</span></span>`;
  function orderCheckHTML(r) {
    if (r.verified) return `<span class="status new">Paid order found</span><br><small>${esc(r.orderId)}</small>`;
    if (r.orderId) return `<span class="status test">Order found, not paid (${esc(STATUS_LABEL[r.orderStatus] || r.orderStatus)})</span><br><small>${esc(r.orderId)}</small>`;
    return `<span class="status removed">No matching order</span>`;
  }
  async function loadReviews() {
    try { state.reviews = (await api('/admin/api/reviews')).reviews; } catch (e) { if (e.status !== 401) $('reviews').innerHTML = `<p class="notice err">Couldn't load reviews: ${esc(e.message)}</p>`; return; }
    renderReviews();
  }
  function renderReviews() {
    const all = state.reviews || [];
    const count = s => all.filter(r => r.status === s).length;
    if (!state.reviewFilter) state.reviewFilter = count('pending') ? 'pending' : 'all';
    const pend = count('pending');
    $('reviews-pending').hidden = !pend; $('reviews-pending').textContent = `${pend} waiting`;
    $('reviews-chips').innerHTML = all.length ? [['pending', 'Waiting'], ['approved', 'Shown'], ['rejected', 'Rejected'], ['all', 'All']].map(([k, l]) =>
      `<button class="chip" type="button" data-review-filter="${k}" aria-pressed="${state.reviewFilter === k}">${l} ${k === 'all' ? all.length : count(k)}</button>`).join('') : '';
    const list = all.filter(r => state.reviewFilter === 'all' || r.status === state.reviewFilter);
    $('reviews').innerHTML = !all.length ? '<p>No reviews yet. Share your review page with customers after their order has arrived, or add a review they sent you below.</p>'
      : !list.length ? '<p>Nothing here.</p>'
      : `<div class="table-wrap"><table class="admin-table">
        <thead><tr><th>Received</th><th>Review</th><th>Order check</th><th>Status</th></tr></thead>
        <tbody>${list.map(r => `<tr>
          <td>${esc(new Date(r.created).toLocaleString())}<br><small>${esc(r.source || '')}</small></td>
          <td>${starsTxt(r.rating)}<p class="review-text"${r.lang ? ` lang="${esc(r.lang)}"` : ''}>${esc(r.text)}</p>
            <small><b>${esc(r.name)}</b>${r.country ? ' · ' + esc(region(r.country)) : ''} · ${esc((r.lang || 'en').toUpperCase())}${r.date ? ' · ' + esc(r.date) : ''}</small></td>
          <td>${orderCheckHTML(r)}${r.email ? `<br><small>${esc(r.email)}</small>` : ''}${r.orderRef ? `<br><small>Entered: ${esc(r.orderRef)}</small>` : ''}</td>
          <td><span class="status ${r.status === 'approved' ? 'new' : r.status === 'pending' ? 'test' : 'removed'}">${REVIEW_LABEL[r.status]}</span>
            <div class="order-actions">
              ${r.status !== 'approved' ? `<button class="btn sm" type="button" data-review-status="approved" data-review="${esc(r.id)}">Approve</button>` : `<button class="btn ghost sm" type="button" data-review-status="pending" data-review="${esc(r.id)}">Unpublish</button>`}
              ${r.status === 'pending' ? `<button class="btn ghost sm" type="button" data-review-status="rejected" data-review="${esc(r.id)}">Reject</button>` : ''}
              ${r.status === 'rejected' ? `<button class="link-btn" type="button" data-review-status="pending" data-review="${esc(r.id)}">Back to waiting</button>` : ''}
              <button class="link-btn" type="button" data-review-delete="${esc(r.id)}">Delete</button>
            </div></td></tr>`).join('')}</tbody></table></div>`;
  }
  document.addEventListener('click', async e => {
    const f = e.target.closest('[data-review-filter]');
    if (f) { state.reviewFilter = f.dataset.reviewFilter; renderReviews(); document.querySelector(`[data-review-filter="${state.reviewFilter}"]`)?.focus(); return; }
    const b = e.target.closest('[data-review-status], [data-review-delete]'); if (!b) return;
    const id = b.dataset.review || b.dataset.reviewDelete, r = (state.reviews || []).find(x => x.id === id); if (!r) return;
    const del = 'reviewDelete' in b.dataset, st = b.dataset.reviewStatus;
    if (del && !confirm(`Delete the review by ${r.name}? This can't be undone.`)) return;
    if (st === 'approved' && !r.verified && !confirm(r.orderId
      ? `The order ${r.orderId} for this review hasn't been paid yet. Only approve the review if you're sure this person bought from you. Approve it?`
      : "No order was found for this review. The home page says reviews come only from customers who ordered from you, so only approve it if you're sure this person bought from you. Approve it?")) return;
    b.disabled = true;
    try {
      if (del) await api('/admin/api/reviews/delete', { method: 'POST', body: JSON.stringify({ id }), headers: { 'Content-Type': 'application/json' } });
      else await api('/admin/api/reviews/status', { method: 'POST', body: JSON.stringify({ id, status: st }), headers: { 'Content-Type': 'application/json' } });
      toast(del ? 'Review deleted' : st === 'approved' ? 'Review approved: it is now on the home page' : `Review: ${REVIEW_LABEL[st]}`);
      await loadReviews();
    } catch (err) { b.disabled = false; toast('Could not update the review: ' + err.message); }
  });
  $('ra-country').innerHTML = '<option value="">–</option>' + EU.map(c => [c, region(c)]).sort((a, b) => a[1].localeCompare(b[1])).map(([c, n]) => `<option value="${c}">${esc(n)}</option>`).join('');
  $('ra-lang').innerHTML = Object.entries((window.STORE && window.STORE.languages) || { en: 'English' }).map(([c, n]) => `<option value="${c}">${esc(n)}</option>`).join('');
  $('review-add').addEventListener('submit', async e => {
    e.preventDefault();
    const form = e.target, data = Object.fromEntries(new FormData(form)), err = $('ra-error');
    data.rating = +data.rating; err.textContent = '';
    const missing = [!data.name.trim() && 'name', data.text.trim().length < 10 && 'review text (at least 10 characters)', data.source.trim().length < 3 && 'where it came from'].filter(Boolean);
    if (missing.length) { err.textContent = 'Please fill in: ' + missing.join(', ') + '.'; return; }
    const btn = form.querySelector('button[type=submit]'); btn.disabled = true;
    try {
      await api('/admin/api/reviews', { method: 'POST', body: JSON.stringify(data), headers: { 'Content-Type': 'application/json' } });
      form.reset(); toast('Review added. Approve it to show it on the home page.');
      state.reviewFilter = 'pending'; await loadReviews();
    } catch (x) { err.textContent = x.message; } finally { btn.disabled = false; }
  });
  $('reviews-refresh').addEventListener('click', loadReviews);

  // ---------- validation & plan ----------
  function validate(r) {
    const errors = [], warns = [];
    if (!r.product_name) errors.push('No product name');
    const min = Number(r.minimum_price_eur), max = Number(r.maximum_price_eur);
    if (r.minimum_price_eur === '' || r.minimum_price_eur == null || isNaN(min)) errors.push('Minimum price is not a number');
    if (r.maximum_price_eur === '' || r.maximum_price_eur == null || isNaN(max)) errors.push('Maximum price is not a number');
    if (!isNaN(min) && !isNaN(max) && min > max) errors.push('Minimum price is above maximum');
    if (!r.broad_product_group) warns.push('No product type');
    if (!r.site_categories) warns.push('No categories');
    if (r.options && r.options.split(';').map(s => s.trim()).filter(Boolean).some(s => !/^.+=\s*\d+([.,]\d{1,2})?\s*$/.test(s))) warns.push('options should look like: 2 m=448.50; 3 m=487.50');
    if (linksOf(r).some(u => !/^https?:\/\/[^\s]+$/i.test(u))) warns.push('product_url should be a full link starting with https://');
    return { errors, warns };
  }
  const outCols = () => {
    const all = new Set([...state.current.cols, ...(state.upload ? state.upload.cols : []), 'image', 'gallery']);
    return [...STANDARD.filter(c => all.has(c)), ...[...all].filter(c => c && !STANDARD.includes(c))];
  };
  const mode = () => document.querySelector('[name=mode]:checked').value;
  const imgMode = () => document.querySelector('[name=imgmode]:checked').value;

  // Works out the resulting catalogue rows (before images) and each row's status.
  function plan() {
    const cur = state.current.rows, curMap = new Map(cur.map(r => [key(r.product_name), r]));
    const cols = outCols();
    const same = (a, b) => cols.every(c => (a[c] ?? '') === (b[c] ?? ''));
    const changedCols = (a, b) => cols.filter(c => (a[c] ?? '') !== (b[c] ?? ''));
    let rows = [], removed = [];
    if (!state.upload) rows = cur.map(r => ({ row: { ...r }, status: 'unchanged', changes: [] }));
    else if (mode() === 'merge') {
      const out = new Map(cur.map(r => [key(r.product_name), { row: { ...r }, status: 'unchanged', changes: [] }]));
      const seen = new Set();
      for (const u of state.upload.rows) {
        const k = key(u.product_name);
        if (k && seen.has(k)) { rows.push({ row: u, status: 'error', changes: [], dup: true }); continue; }
        seen.add(k);
        const ex = out.get(k);
        if (ex && k) {
          const merged = { ...ex.row };
          for (const c of state.upload.cols) if (u[c] !== '') merged[c] = u[c];
          const priceChanged = ['minimum_price_eur', 'maximum_price_eur'].some(c => u[c] !== '' && u[c] !== ex.row[c]);
          if (priceChanged) PRICE_DERIVED.forEach(c => { if (!u[c]) merged[c] = ''; });
          const ch = changedCols(ex.row, merged);
          ex.row = merged; ex.status = ch.length ? 'updated' : 'unchanged'; ex.changes = ch;
        } else out.set(k || Symbol(), { row: { ...u }, status: 'new', changes: [] });
      }
      rows = [...out.values(), ...rows];
    } else {
      const seen = new Set();
      for (const u of state.upload.rows) {
        const k = key(u.product_name);
        if (k && seen.has(k)) { rows.push({ row: u, status: 'error', changes: [], dup: true }); continue; }
        seen.add(k);
        const ex = curMap.get(k);
        const r = { ...u };
        if (ex) { if (!state.upload.cols.includes('image')) { r.image = ex.image || ''; r.gallery = ex.gallery || ''; } }
        rows.push({ row: r, status: !ex ? 'new' : same(ex, r) ? 'unchanged' : 'updated', changes: ex ? changedCols(ex, r) : [] });
      }
      const keep = new Set(state.upload.rows.map(u => key(u.product_name)));
      removed = cur.filter(r => !keep.has(key(r.product_name)));
    }
    rows.forEach(p => {
      const v = validate(p.row); p.errors = v.errors; p.warns = v.warns;
      if (p.dup) p.errors.push('Duplicate product name in this file; only the first is used');
      if (p.errors.length) p.status = 'error';
      p.slug = slug(p.row.product_name || '');
    });
    return { rows, removed, cols };
  }

  // ---------- image matching ----------
  function matchImage(fileName, products) {
    const base = slug(fileName.replace(/\.[^.]+$/, ''));
    const m = base.match(/^(.*?)[-_]?(\d{1,3})$/);
    const candidates = [[base, 0], ...(m && m[1] ? [[m[1], +m[2]]] : [])];
    for (const [b, n] of candidates) {
      const exact = products.find(p => p.slug === b);
      if (exact) return { key: key(exact.row.product_name), order: n };
    }
    const b = candidates[candidates.length - 1][0];
    const fuzzy = products.filter(p => p.slug && (p.slug.startsWith(b) || b.startsWith(p.slug)) && Math.min(b.length, p.slug.length) >= 6)
      .sort((x, y) => Math.abs(x.slug.length - b.length) - Math.abs(y.slug.length - b.length));
    return fuzzy.length ? { key: key(fuzzy[0].row.product_name), order: candidates[candidates.length - 1][1], fuzzy: true } : { key: '', order: 0 };
  }
  function addImages(fileList) {
    const products = plan().rows.filter(p => p.status !== 'error');
    const rejected = [];
    for (const f of fileList) {
      if (!IMG_TYPES[f.type]) { rejected.push(`${f.name}: not a JPEG, PNG, WebP or GIF`); continue; }
      if (f.size > MAX_IMAGE) { rejected.push(`${f.name}: larger than 15 MB`); continue; }
      if (state.images.some(i => i.file.name === f.name && i.file.size === f.size)) continue;
      const m = matchImage(f.name, products);
      state.images.push({ id: crypto.randomUUID(), file: f, url: URL.createObjectURL(f), key: m.key, order: m.order, fuzzy: !!m.fuzzy, role: 'auto' });
    }
    if (rejected.length) toast(`${rejected.length} file${rejected.length === 1 ? '' : 's'} skipped: ${rejected[0]}${rejected.length > 1 ? '…' : ''}`);
    render();
  }
  // Groups images per product: [{ key, main: img|null, gallery: [img] }]
  function imageGroups() {
    const g = new Map();
    for (const im of state.images) {
      if (!im.key) continue;
      if (!g.has(im.key)) g.set(im.key, []);
      g.get(im.key).push(im);
    }
    const out = new Map();
    for (const [k, list] of g) {
      list.sort((a, b) => a.order - b.order || a.file.name.localeCompare(b.file.name));
      let main = list.find(i => i.role === 'main') || list.find(i => i.role === 'auto') || null;
      out.set(k, { main, gallery: list.filter(i => i !== main) });
    }
    return out;
  }
  // Applies uploaded image paths (or preview placeholders) to a row.
  function applyImages(row, grp, pathOf) {
    const main = grp.main && pathOf(grp.main), gal = grp.gallery.map(pathOf).filter(Boolean);
    const split = s => (s || '').split(';').map(x => x.trim()).filter(Boolean);
    if (imgMode() === 'replace') {
      const all = [main, ...gal].filter(Boolean);
      row.image = all[0] || ''; row.gallery = all.slice(1).join('; ');
    } else {
      const add = [main, ...gal].filter(Boolean);
      if (!row.image) row.image = add.shift() || '';
      row.gallery = [...new Set([...split(row.gallery), ...add])].join('; ');
    }
  }

  // ---------- render ----------
  function renderStats() {
    const rows = state.current.rows;
    const cats = new Set(rows.flatMap(r => (r.site_categories || '').split(';').map(s => s.trim()).filter(Boolean)));
    $('stat-products').textContent = rows.length;
    $('stat-images').textContent = rows.filter(r => r.image || r.gallery || r.Images).length;
    $('stat-files').textContent = state.files.length;
    $('stat-cats').textContent = cats.size;
  }
  function renderBackups() {
    $('backups').innerHTML = state.backups.length ? state.backups.slice(0, 20).map(b => `<li><span>${esc(b.replace(/^products-/, '').replace(/\.csv$/, '').replace('T', ' '))}</span>
      <span><button class="btn ghost sm" data-backup-dl="${esc(b)}">Download</button> <button class="btn ghost sm" data-restore="${esc(b)}">Restore</button></span></li>`).join('')
      : '<li>No backups yet.</li>';
  }

  function render() {
    const p = plan();
    const groups = imageGroups();
    // CSV preview
    $('csv-preview').hidden = !state.upload;
    if (state.upload) {
      const counts = { all: p.rows.length + p.removed.length, new: 0, updated: 0, unchanged: 0, removed: p.removed.length, error: 0 };
      p.rows.forEach(r => counts[r.status]++);
      const labels = { all: 'All', new: 'New', updated: 'Updated', unchanged: 'Unchanged', removed: 'Removed', error: 'Errors' };
      $('csv-chips').innerHTML = Object.keys(labels).filter(k => k === 'all' || counts[k]).map(k =>
        `<button class="chip" type="button" data-filter="${k}" aria-pressed="${state.filter === k}">${labels[k]} ${counts[k]}</button>`).join('');
      const list = [...p.rows, ...p.removed.map(r => ({ row: r, status: 'removed', errors: [], warns: [], changes: [] }))]
        .filter(r => state.filter === 'all' || r.status === state.filter);
      $('csv-rows').innerHTML = list.map(r => {
        const grp = groups.get(key(r.row.product_name));
        const imgCount = [r.row.image, ...(r.row.gallery || '').split(';')].filter(x => x && x.trim()).length + (grp ? (grp.main ? 1 : 0) + grp.gallery.length : 0);
        const price = r.row.minimum_price_eur === r.row.maximum_price_eur ? (isNaN(+r.row.minimum_price_eur) ? esc(r.row.minimum_price_eur) : eur(r.row.minimum_price_eur))
          : `${isNaN(+r.row.minimum_price_eur) ? esc(r.row.minimum_price_eur) : eur(r.row.minimum_price_eur)}–${isNaN(+r.row.maximum_price_eur) ? esc(r.row.maximum_price_eur) : eur(r.row.maximum_price_eur)}`;
        const issues = [...r.errors.map(e => `<li>${esc(e)}</li>`)].join('');
        const warns = [...r.warns, ...(r.changes.length ? ['Changed: ' + r.changes.join(', ')] : [])].map(e => `<li>${esc(e)}</li>`).join('');
        return `<tr class="${r.status === 'updated' ? 'changed' : ''}">
          <td><span class="status ${r.status}">${r.status === 'error' ? 'Error' : r.status[0].toUpperCase() + r.status.slice(1)}</span></td>
          <td>${esc(r.row.product_name || '(no name)')}</td><td>${esc(r.row.broad_product_group)}</td><td>${esc(r.row.site_categories)}</td>
          <td>${price}</td><td>${imgCount || '–'}</td>
          <td>${issues ? `<ul class="issues">${issues}</ul>` : ''}${warns ? `<ul class="issues warn">${warns}</ul>` : ''}</td></tr>`;
      }).join('') || '<tr><td colspan="7">No rows for this filter.</td></tr>';
    }
    // Image table
    $('img-preview').hidden = !state.images.length;
    if (state.images.length) {
      const products = p.rows.filter(r => r.status !== 'error').sort((a, b) => a.row.product_name.localeCompare(b.row.product_name));
      const matched = state.images.filter(i => i.key).length;
      $('img-summary').textContent = `${state.images.length} image${state.images.length === 1 ? '' : 's'}, ${matched} matched to products${state.images.length - matched ? `, ${state.images.length - matched} not matched (choose a product or they won't be used)` : ''}.`;
      $('img-rows').innerHTML = state.images.map(im => {
        const grp = groups.get(im.key);
        const role = !im.key ? '–' : grp && grp.main === im ? 'Main image' : 'Gallery';
        return `<tr>
          <td><img class="img-thumb" src="${im.url}" alt=""></td>
          <td>${esc(im.file.name)}<br><small>${kb(im.file.size)}</small>${im.fuzzy ? '<br><small class="issues warn">Close match: please check</small>' : ''}</td>
          <td><label class="sr-only" for="ip-${im.id}">Product for ${esc(im.file.name)}</label>
            <select id="ip-${im.id}" data-img-product="${im.id}"><option value="">Don't use</option>${products.map(r => `<option value="${esc(key(r.row.product_name))}"${key(r.row.product_name) === im.key ? ' selected' : ''}>${esc(r.row.product_name)}</option>`).join('')}</select></td>
          <td><label class="sr-only" for="ir-${im.id}">Use ${esc(im.file.name)} as</label>
            <select id="ir-${im.id}" data-img-role="${im.id}"${im.key ? '' : ' disabled'}>
              <option value="auto"${im.role === 'auto' ? ' selected' : ''}>Automatic (${role})</option>
              <option value="main"${im.role === 'main' ? ' selected' : ''}>Main image</option>
              <option value="gallery"${im.role === 'gallery' ? ' selected' : ''}>Gallery image</option>
            </select></td></tr>`;
      }).join('');
    }
    // Publish summary
    const changes = p.rows.filter(r => r.status === 'new' || r.status === 'updated').length + p.removed.length;
    const imgs = state.images.filter(i => i.key).length;
    const errs = p.rows.filter(r => r.status === 'error').length;
    const valid = p.rows.filter(r => r.status !== 'error').length;
    const parts = [];
    if (state.upload) parts.push(`${valid} products after publishing (${p.rows.filter(r => r.status === 'new').length} new, ${p.rows.filter(r => r.status === 'updated').length} updated${p.removed.length ? `, ${p.removed.length} removed` : ''})`);
    if (imgs) parts.push(`${imgs} image${imgs === 1 ? '' : 's'} to upload for ${groups.size} product${groups.size === 1 ? '' : 's'}`);
    if (errs) parts.push(`${errs} row${errs === 1 ? '' : 's'} with errors will be skipped`);
    $('pub-summary').textContent = parts.length ? parts.join('. ') + '.' : 'Upload a CSV or images to see what will change.';
    $('publish').disabled = state.busy || !valid || (!changes && !imgs);
  }

  // ---------- publish ----------
  function uniqueName(base, ext, taken) {
    for (let n = 1; ; n++) { const name = `${base.slice(0, 100)}-${n}.${ext}`; if (!taken.has(name)) { taken.add(name); return name; } }
  }
  function setProgress(done, total, label) {
    const el = $('progress'); el.hidden = false;
    el.querySelector('.bar').style.setProperty('--p', `${total ? Math.round(done / total * 100) : 100}%`);
    el.querySelector('span').textContent = label;
  }
  async function publish() {
    const p = plan();
    if (p.removed.length && !confirm(`Replace mode will remove ${p.removed.length} product${p.removed.length === 1 ? '' : 's'} from the catalogue:\n\n${p.removed.slice(0, 10).map(r => '• ' + r.product_name).join('\n')}${p.removed.length > 10 ? '\n…' : ''}\n\nA backup of the current CSV is kept. Continue?`)) return;
    state.busy = true; render();
    $('pub-result').innerHTML = '';
    const groups = imageGroups(), taken = new Set(state.files), uploaded = new Map(), failed = [];
    const todo = [...groups.entries()].flatMap(([k, g]) => {
      const s = p.rows.find(r => key(r.row.product_name) === k)?.slug || 'product';
      return [g.main, ...g.gallery].filter(Boolean).map(im => ({ im, s }));
    });
    try {
      let done = 0;
      for (const { im, s } of todo) {
        setProgress(done, todo.length + 1, `Uploading image ${done + 1} of ${todo.length}`);
        const name = uniqueName(s, IMG_TYPES[im.file.type], taken);
        try {
          const r = await api('/admin/api/images/' + encodeURIComponent(name), { method: 'PUT', body: im.file, headers: { 'Content-Type': im.file.type } });
          uploaded.set(im.id, r.path);
        } catch (e) { failed.push(`${im.file.name}: ${e.message}`); }
        done++;
      }
      setProgress(todo.length, todo.length + 1, 'Saving catalogue');
      const rows = p.rows.filter(r => r.status !== 'error').map(r => {
        const row = { ...r.row }; const g = groups.get(key(row.product_name));
        if (g) applyImages(row, g, im => uploaded.get(im.id));
        return row;
      });
      const res = await api('/admin/api/catalogue', { method: 'POST', body: JSON.stringify({ csv: toCSV(p.cols, rows) }), headers: { 'Content-Type': 'application/json' } });
      setProgress(1, 1, 'Done');
      const notes = [...failed.map(f => 'Image not uploaded: ' + f), ...res.warnings, ...res.skipped.map(s => 'Skipped: ' + s)];
      $('pub-result').innerHTML = `<p class="notice ok"><b>Published.</b> The store now has ${res.count} products in ${res.categories.length} categories${uploaded.size ? `, and ${uploaded.size} new image${uploaded.size === 1 ? '' : 's'} were saved` : ''}.
        ${res.backup ? `The previous CSV was backed up as <code>data/backups/${esc(res.backup)}</code>.` : ''} <a href="/shop">View the shop</a></p>
        ${notes.length ? `<div class="notice"><b>${notes.length} note${notes.length === 1 ? '' : 's'}</b><ul>${notes.slice(0, 30).map(n => `<li>${esc(n)}</li>`).join('')}</ul></div>` : ''}`;
      state.upload = null; state.uploadName = ''; $('csv-name').textContent = ''; $('csv-file').value = '';
      state.images.forEach(i => URL.revokeObjectURL(i.url)); state.images = []; $('img-files').value = '';
      await loadCurrent();
    } catch (e) {
      $('pub-result').innerHTML = `<p class="notice err"><b>Not published:</b> ${esc(e.message)}${e.details ? `<ul>${e.details.slice(0, 20).map(d => `<li>${esc(d)}</li>`).join('')}</ul>` : ''}${uploaded.size ? `<br>${uploaded.size} image file${uploaded.size === 1 ? ' was' : 's were'} saved to <code>images/</code> but not linked to products.` : ''}</p>`;
    } finally { state.busy = false; $('progress').hidden = true; render(); }
  }

  // ---------- images from product links ----------
  // state.links: product key -> { status, message, cands: [{ url, sel, saved, fromCsv }] }
  function linkEntry(k) { if (!state.links.has(k)) state.links.set(k, { status: 'idle', message: '', cands: [] }); return state.links.get(k); }
  function addCand(e, url, fromCsv) { if (!e.cands.some(c => c.url === url)) e.cands.push({ url, sel: false, saved: false, fromCsv }); }
  const shortUrl = u => { try { const x = new URL(u); return x.hostname.replace(/^www\./, '') + (x.pathname.length > 40 ? x.pathname.slice(0, 18) + '…' + x.pathname.slice(-18) : x.pathname); } catch { return u; } };
  const hasSaved = r => [r.image, ...splitList(r.gallery)].some(x => x && !isExternal(x));
  function renderLinks() {
    const onlyEmpty = $('links-only-empty').checked;
    state.linkItems = state.current.rows.map(r => {
      const k = key(r.product_name), e = linkEntry(k);
      [r.image, ...splitList(r.gallery)].filter(x => x && isExternal(x)).forEach(u => addCand(e, u, true));
      return { k, row: r, e, links: linksOf(r).filter(isExternal) };
    }).filter(it => (it.links.length || it.e.cands.length) && (!onlyEmpty || !hasSaved(it.row) || it.e.cands.some(c => c.saved)));
    const withLinks = state.current.rows.filter(r => linksOf(r).length).length;
    $('links-list').innerHTML = state.linkItems.length ? state.linkItems.map((it, i) => {
      const saved = [it.row.image, ...splitList(it.row.gallery)].filter(x => x && !isExternal(x)).length;
      const cands = it.e.cands;
      return '<div class="link-item">' +
        '<div class="link-head"><div><b>' + esc(it.row.product_name) + '</b> <small>' + (saved ? saved + ' saved image' + (saved === 1 ? '' : 's') : 'no saved images') + '</small><br>' +
        it.links.map(u => '<a href="' + esc(u) + '" target="_blank" rel="noopener noreferrer">' + esc(shortUrl(u)) + '</a>').join(' · ') + '</div>' +
        '<div class="panel-tools">' + (it.links.length ? '<button class="btn ghost sm" type="button" data-find="' + i + '"' + (state.linksBusy || it.e.status === 'loading' ? ' disabled' : '') + '>' + (it.e.status === 'done' ? 'Find again' : 'Find images') + '</button>' : '') +
        (cands.some(c => !c.saved) ? '<button class="btn ghost sm" type="button" data-sel="' + i + '">Select all</button><button class="btn ghost sm" type="button" data-unsel="' + i + '">Clear</button>' : '') + '</div></div>' +
        (it.e.message ? '<p class="link-msg' + (it.e.status === 'error' ? ' issues' : '') + '">' + esc(it.e.message) + '</p>' : '') +
        (cands.length ? '<div class="cands">' + cands.map((c, j) =>
          '<label class="cand' + (c.saved ? ' saved' : '') + '"><input type="checkbox" data-cand="' + i + ':' + j + '"' + (c.sel ? ' checked' : '') + (c.saved || state.linksBusy ? ' disabled' : '') + '>' +
          '<img src="' + esc(c.url) + '" alt="" loading="lazy" referrerpolicy="no-referrer">' +
          '<span title="' + esc(c.url) + '">' + esc(c.url.split('/').pop().split('?')[0].slice(0, 40) || shortUrl(c.url)) + '</span>' +
          (c.saved ? '<em>Saved</em>' : c.fromCsv ? '<em>In CSV</em>' : '') + '</label>').join('') + '</div>' : '') +
        '</div>';
    }).join('') : '<p class="hint">' + (withLinks ? 'Every product with a link already has saved images. Untick "Only products without saved images" to see them all.'
      : 'No products have a <code>product_url</code> yet. Download the template or the current CSV, add the links, then upload and publish it.') + '</p>';
    $('links-find-all').disabled = state.linksBusy || !state.linkItems.some(it => it.links.length);
    renderLinksSummary();
  }
  function renderLinksSummary() {
    const n = state.linkItems.reduce((a, it) => a + it.e.cands.filter(c => c.sel && !c.saved).length, 0);
    const p = state.linkItems.filter(it => it.e.cands.some(c => c.sel && !c.saved)).length;
    $('links-summary').textContent = n ? n + ' image' + (n === 1 ? '' : 's') + ' selected for ' + p + ' product' + (p === 1 ? '' : 's') + '.' : 'No images selected.';
    $('links-save').disabled = state.linksBusy || !n;
  }
  async function findFor(it) {
    it.e.status = 'loading'; it.e.message = 'Looking for images…'; renderLinks();
    const notes = []; let count = 0;
    for (const u of it.links) {
      try {
        const r = await api('/admin/api/find-images', { method: 'POST', body: JSON.stringify({ url: u }), headers: { 'Content-Type': 'application/json' } });
        r.images.forEach(x => addCand(it.e, x, false)); count += r.images.length;
        if (!r.images.length) notes.push(shortUrl(u) + ': no images found on this page');
      } catch (err) { if (err.status === 401) throw err; notes.push(shortUrl(u) + ': ' + err.message); }
    }
    it.e.status = notes.length && !count ? 'error' : 'done';
    it.e.message = (count ? 'Found ' + count + ' image' + (count === 1 ? '' : 's') + '. Tick the ones to save.' : '') + (notes.length ? (count ? ' ' : '') + notes.join('. ') : '');
  }
  async function findAll() {
    const list = state.linkItems.filter(it => it.links.length);
    state.linksBusy = true;
    try {
      for (let i = 0; i < list.length; i++) {
        setBar('links-progress', i, list.length, 'Checking page ' + (i + 1) + ' of ' + list.length);
        await findFor(list[i]);
      }
    } catch { /* signed out: the login screen is shown */ }
    finally { state.linksBusy = false; $('links-progress').hidden = true; renderLinks(); }
  }
  function setBar(id, done, total, label) {
    const el = $(id); el.hidden = false;
    el.querySelector('.bar').style.setProperty('--p', (total ? Math.round(done / total * 100) : 100) + '%');
    el.querySelector('span').textContent = label;
  }
  async function saveLinked() {
    const replace = document.querySelector('[name=linkmode]:checked').value === 'replace';
    const jobs = state.linkItems.flatMap(it => it.e.cands.filter(c => c.sel && !c.saved).map(c => ({ it, c })));
    if (replace && !confirm('Replace mode removes the current images of ' + new Set(jobs.map(j => j.it.k)).size + ' product(s) and uses only the selected ones. Continue?')) return;
    state.linksBusy = true; renderLinks(); $('links-result').innerHTML = '';
    const got = new Map(), failed = []; // product key -> [{ url, path }]
    try {
      for (let i = 0; i < jobs.length; i++) {
        const { it, c } = jobs[i];
        setBar('links-progress', i, jobs.length + 1, 'Saving image ' + (i + 1) + ' of ' + jobs.length);
        try {
          const r = await api('/admin/api/fetch-image', { method: 'POST', body: JSON.stringify({ url: c.url, base: slug(it.row.product_name).slice(0, 100) || 'product' }), headers: { 'Content-Type': 'application/json' } });
          if (!got.has(it.k)) got.set(it.k, []);
          got.get(it.k).push({ url: c.url, path: r.path, c });
        } catch (err) { if (err.status === 401) throw err; failed.push(it.row.product_name + ' – ' + shortUrl(c.url) + ': ' + err.message); }
      }
      let res = null;
      if (got.size) {
        setBar('links-progress', jobs.length, jobs.length + 1, 'Updating catalogue');
        const rows = state.current.rows.map(r => {
          const g = got.get(key(r.product_name)); if (!g) return r;
          const row = { ...r }, byUrl = new Map(g.map(x => [x.url, x.path])), paths = g.map(x => x.path);
          let all;
          if (replace) all = paths;
          else {
            const cur = [row.image, ...splitList(row.gallery)].filter(Boolean).map(x => byUrl.get(x) || x);
            all = [...new Set([...cur, ...paths])];
          }
          row.image = all[0] || ''; row.gallery = all.slice(1).join('; ');
          return row;
        });
        res = await api('/admin/api/catalogue', { method: 'POST', body: JSON.stringify({ csv: toCSV(outCols(), rows) }), headers: { 'Content-Type': 'application/json' } });
        got.forEach(list => list.forEach(x => { x.c.saved = true; x.c.sel = false; }));
      }
      const saved = [...got.values()].reduce((a, l) => a + l.length, 0);
      $('links-result').innerHTML = (saved ? '<p class="notice ok"><b>Saved ' + saved + ' image' + (saved === 1 ? '' : 's') + '</b> for ' + got.size + ' product' + (got.size === 1 ? '' : 's') + '. They are now stored on your server and shown in the shop.' +
        (res && res.backup ? ' The previous CSV was backed up as <code>' + esc(res.backup) + '</code>.' : '') + ' <a href="/shop">View the shop</a></p>' : '') +
        (failed.length ? '<div class="notice err"><b>' + failed.length + ' image' + (failed.length === 1 ? '' : 's') + ' could not be saved</b><ul>' + failed.slice(0, 30).map(f => '<li>' + esc(f) + '</li>').join('') + '</ul></div>' : '');
      await loadCurrent();
    } catch (err) {
      if (err.status !== 401) $('links-result').innerHTML = '<p class="notice err"><b>Not saved:</b> ' + esc(err.message) + (got.size ? '<br>Some image files were downloaded to <code>images/</code> but not linked to products.' : '') + '</p>';
    } finally { state.linksBusy = false; $('links-progress').hidden = true; renderLinks(); }
  }
  $('links-only-empty').addEventListener('change', renderLinks);
  $('links-find-all').addEventListener('click', findAll);
  $('links-save').addEventListener('click', saveLinked);
  $('links-list').addEventListener('click', async e => {
    const b = e.target.closest('[data-find], [data-sel], [data-unsel]'); if (!b) return;
    const it = state.linkItems[+(b.dataset.find ?? b.dataset.sel ?? b.dataset.unsel)]; if (!it) return;
    if (b.dataset.find !== undefined) { try { await findFor(it); } catch { return; } }
    else it.e.cands.forEach(c => { if (!c.saved) c.sel = b.dataset.sel !== undefined; });
    renderLinks();
  });
  $('links-list').addEventListener('change', e => {
    const t = e.target; if (!t.dataset.cand) return;
    const [i, j] = t.dataset.cand.split(':').map(Number);
    const c = state.linkItems[i] && state.linkItems[i].e.cands[j]; if (!c) return;
    c.sel = t.checked; renderLinksSummary();
  });
  // Hide previews that fail to load (the site may block them); they can still be selected.
  document.addEventListener('error', e => { if (e.target.closest && e.target.closest('.cand')) e.target.closest('.cand').classList.add('noprev'); }, true);

  // ---------- events ----------
  async function readCSV(file) {
    if (!file) return;
    if (!/\.csv$/i.test(file.name) && file.type !== 'text/csv') { toast('Please choose a .csv file'); return; }
    const t = toTable(await file.text());
    const missing = REQUIRED.filter(c => !t.cols.includes(c));
    if (missing.length) {
      state.upload = null; $('csv-name').textContent = '';
      $('pub-result').innerHTML = `<p class="notice err"><b>${esc(file.name)} can't be used.</b> Missing required column${missing.length === 1 ? '' : 's'}: ${missing.map(esc).join(', ')}. Download the template to see the expected columns.</p>`;
      render(); return;
    }
    $('pub-result').innerHTML = '';
    state.upload = t; state.uploadName = file.name; state.filter = 'all';
    $('csv-name').textContent = `${file.name}: ${t.rows.length} row${t.rows.length === 1 ? '' : 's'}`;
    // Re-match images against the new product list, keeping manual choices that still exist.
    const products = plan().rows.filter(r => r.status !== 'error');
    state.images.forEach(im => { if (!products.some(r => key(r.row.product_name) === im.key)) Object.assign(im, matchImage(im.file.name, products)); });
    render();
  }
  function dropzone(el, onFiles) {
    ['dragenter', 'dragover'].forEach(ev => el.addEventListener(ev, e => { e.preventDefault(); el.classList.add('over'); }));
    ['dragleave', 'drop'].forEach(ev => el.addEventListener(ev, () => el.classList.remove('over')));
    el.addEventListener('drop', e => { e.preventDefault(); onFiles(e.dataTransfer.files); });
  }
  dropzone($('csv-drop'), f => readCSV(f[0]));
  dropzone($('img-drop'), addImages);
  $('csv-file').addEventListener('change', e => readCSV(e.target.files[0]));
  $('img-files').addEventListener('change', e => addImages(e.target.files));
  document.querySelectorAll('[name=mode], [name=imgmode]').forEach(r => r.addEventListener('change', render));
  $('publish').addEventListener('click', publish);
  $('img-clear').addEventListener('click', () => { state.images.forEach(i => URL.revokeObjectURL(i.url)); state.images = []; $('img-files').value = ''; render(); });
  $('dl-current').addEventListener('click', () => download('products.csv', toCSV(outCols(), state.current.rows)));
  $('dl-template').addEventListener('click', () => download('products-template.csv', toCSV(STANDARD, [{
    product_name: 'Example product (delete this row)', broad_product_group: 'Pool', site_categories: 'Accessories; Pools',
    minimum_price_eur: '100.00', maximum_price_eur: '150.00', option_name: 'Size', options: 'Small=100.00; Large=150.00', currency: 'EUR',
    short_description: 'One or two sentences shown next to the price and in search results.',
    description: 'The full description. Leave a blank line between paragraphs.\n\nSimple HTML also works: <p>, <ul>/<li>, <strong>, <table>.', image: '', gallery: '', product_url: 'https://supplier.example.com/products/example-product',
  }])));
  document.addEventListener('click', async e => {
    const f = e.target.closest('[data-filter]');
    if (f) { state.filter = f.dataset.filter; render(); return; }
    const dl = e.target.closest('[data-backup-dl]');
    if (dl) {
      const res = await fetch('/admin/api/backups/' + encodeURIComponent(dl.dataset.backupDl), { headers: { 'X-Admin-Request': '1' } });
      if (res.status === 401) { showLogin('Your session ended. Please sign in again.'); return; }
      if (!res.ok) { toast('Download failed'); return; }
      download(dl.dataset.backupDl, (await res.text()).replace(/^\uFEFF/, '')); return;
    }
    const r = e.target.closest('[data-restore]');
    if (r && confirm(`Restore the catalogue from the backup ${r.dataset.restore}? The current CSV is backed up first.`)) {
      try { const res = await api('/admin/api/restore', { method: 'POST', body: JSON.stringify({ name: r.dataset.restore }), headers: { 'Content-Type': 'application/json' } });
        toast(`Restored: ${res.count} products`); await loadCurrent();
      } catch (err) { toast('Restore failed: ' + err.message); }
    }
  });
  document.addEventListener('change', e => {
    const t = e.target;
    const im = state.images.find(i => i.id === (t.dataset.imgProduct || t.dataset.imgRole));
    if (!im) return;
    if (t.dataset.imgProduct !== undefined) { im.key = t.value; im.fuzzy = false; if (!t.value) im.role = 'auto'; }
    else im.role = t.value;
    const focusId = t.id; render(); $(focusId)?.focus();
  });

  let toastTimer;
  function toast(msg) {
    const t = document.querySelector('.toast'); t.textContent = msg; t.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 3500);
  }

  document.querySelectorAll('[data-store-name]').forEach(el => { el.textContent = (window.STORE && window.STORE.name) || 'Store'; });
  init();
})();
