// Text for the store's information and legal pages, as HTML.
//
// Placeholders are filled in from js/config.js when the page is shown, so the texts stay correct
// when your details change: {{store}} store name, {{legalName}} business name, {{address}},
// {{email}}, {{phone}}, {{vat}}, {{registration}}, {{paymentDays}} bank transfer payment period,
// {{euCountries}} list of delivery countries. Empty details fall back to a reference to the
// Legal notice or Contact page.
//
// These texts follow the usual EU consumer rules (14-day right of withdrawal, 2-year legal
// guarantee, GDPR). They are a solid starting point, not legal advice: have them checked for
// the country your business is registered in before you rely on them.
window.STORE_PAGES = {
  about: `
<p>{{store}} is an online shop for inflatable pools, pool covers, ice baths, pool equipment and inflatable furniture, with free delivery to every country in the European Union.</p>
<h2>What we sell</h2>
<ul>
  <li><strong>Pools</strong>: round and rectangular inflatable pools with Drop Stitch walls, including models with built-in seating.</li>
  <li><strong>Covers</strong>: inflatable covers that keep dirt out and help the water hold its warmth.</li>
  <li><strong>Ice baths</strong>: round cold-water tubs for recovery and relaxation.</li>
  <li><strong>Pool equipment</strong>: sand filters, a cordless robot cleaner, an electric inflation pump and pool ladders.</li>
  <li><strong>Inflatable furniture</strong>: armchairs, a lounger, a two-seater sofa and a table for the garden, beach or poolside.</li>
</ul>
<p>Most of our range is made with Drop Stitch construction: thousands of fine threads connect the two outer layers, so once inflated the walls and seats stay firm and keep their shape, yet pack down small when deflated.</p>
<h2>Why order from us</h2>
<ul>
  <li><strong>Free delivery</strong> to all 27 EU countries.</li>
  <li><strong>Clear prices</strong> in euros, with each size priced separately.</li>
  <li><strong>Pay the way you prefer</strong>: by card and other online methods through Stripe, or by bank transfer.</li>
  <li><strong>14 days to change your mind</strong>, as set out in our <a href="/returns">returns policy</a>.</li>
</ul>
<p>Questions about a product, a size or an order? <a href="/contact">Get in touch</a>; we're happy to help you choose.</p>
`,

  contact: `
<p>We're happy to help with questions about products and sizes, orders, delivery or returns.</p>
<p>Email is the quickest way to reach us: {{email}}. If you're writing about an order, please include your order reference (for example <strong>BT-…</strong> for bank transfer orders) so we can find it straight away.</p>
<h2>Withdrawal and returns</h2>
<p>If you want to withdraw from a purchase, you can simply email us a clear statement. You'll find all the details, and a model withdrawal form, in our <a href="/returns">returns policy</a>.</p>
<h2>Useful pages</h2>
<ul>
  <li><a href="/shipping">Shipping and delivery</a></li>
  <li><a href="/returns">Returns and right of withdrawal</a></li>
  <li><a href="/terms">Terms and conditions</a></li>
  <li><a href="/privacy">Privacy policy</a></li>
</ul>
`,

  shipping: `
<h2>Free delivery to all EU countries</h2>
<p>Delivery is free on every order to an address in one of the 27 member states of the European Union: {{euCountries}}.</p>
<p>Delivery within the EU involves no customs duties or import charges. For addresses in territories outside the EU customs or VAT area, such as the Canary Islands, Ceuta, Melilla, the French overseas departments or Mount Athos, please <a href="/contact">contact us</a> before ordering.</p>
<h2>When we send your order</h2>
<ul>
  <li><strong>Card and online payments</strong>: we prepare your order as soon as the payment is confirmed.</li>
  <li><strong>Bank transfer</strong>: we prepare your order as soon as your payment has arrived in our account. Please pay within {{paymentDays}} days and use your order reference as the payment reference.</li>
</ul>
<p>We email you when your order has been sent. Unless we agree a different date with you, your order is delivered no later than 30 days after the contract is concluded.</p>
<h2>Receiving your delivery</h2>
<p>Pools, covers and ice baths can be large and heavy parcels. Please make sure the delivery address is complete and that you or someone you trust can accept the delivery. Check the packaging when it arrives and tell the driver and us about any visible transport damage; this helps us settle the matter with the carrier quickly. Your statutory rights are not affected if you don't.</p>
<h2>Questions</h2>
<p>If your order hasn't arrived when expected, or something is damaged or missing, please <a href="/contact">contact us</a> with your order reference.</p>
`,

  returns: `
<h2>Right of withdrawal</h2>
<p>You have the right to withdraw from this contract within 14 days without giving any reason.</p>
<p>The withdrawal period expires 14 days after the day on which you, or a third party other than the carrier and indicated by you, take physical possession of the goods. If you ordered several goods in one order and they are delivered separately, the period expires 14 days after the day you take possession of the last item.</p>
<p>To exercise the right of withdrawal, you must inform us ({{legalName}}, {{address}}, {{email}}) of your decision to withdraw from this contract by an unequivocal statement, for example a letter sent by post or an email. You may use the model withdrawal form below, but it is not obligatory.</p>
<p>To meet the withdrawal deadline, it is sufficient for you to send your communication concerning your exercise of the right of withdrawal before the withdrawal period has expired.</p>
<h2>Effects of withdrawal</h2>
<p>If you withdraw from this contract, we shall reimburse to you all payments received from you, including the costs of delivery (other than the supplementary costs resulting from your choice of a type of delivery other than the least expensive type of standard delivery offered by us), without undue delay and in any event not later than 14 days from the day on which we are informed about your decision to withdraw from this contract.</p>
<p>We will carry out such reimbursement using the same means of payment as you used for the initial transaction, unless you have expressly agreed otherwise; in any event, you will not incur any fees as a result of such reimbursement. For orders paid by bank transfer, we refund to the account you tell us.</p>
<p>We may withhold reimbursement until we have received the goods back or you have supplied evidence of having sent back the goods, whichever is the earliest.</p>
<p>You shall send back the goods or hand them over to us without undue delay and in any event not later than 14 days from the day on which you communicate your withdrawal from this contract to us. The deadline is met if you send back the goods before the period of 14 days has expired. Please contact us first so that we can give you the return address and help arrange the return.</p>
<p>You will have to bear the direct cost of returning the goods. Pools, covers and ice baths may be too large to return by normal post; for these items we will tell you the cost of collection before you send them back.</p>
<p>You are only liable for any diminished value of the goods resulting from handling other than what is necessary to establish the nature, characteristics and functioning of the goods. Please deflate, dry and repack inflatable items before returning them.</p>
<h2>Model withdrawal form</h2>
<p>(Complete and return this form only if you wish to withdraw from the contract.)</p>
<p>To: {{legalName}}, {{address}}, {{email}}</p>
<p>I/We (*) hereby give notice that I/We (*) withdraw from my/our (*) contract of sale of the following goods (*):<br>
Ordered on (*) / received on (*):<br>
Order reference:<br>
Name of consumer(s):<br>
Address of consumer(s):<br>
Signature of consumer(s) (only if this form is notified on paper):<br>
Date:</p>
<p>(*) Delete as appropriate.</p>
<h2>Faulty or damaged items</h2>
<p>Separately from the right of withdrawal, you have the statutory legal guarantee: if an item is not as described, faulty or damaged on arrival, you are entitled to a repair or replacement, or in certain cases a price reduction or refund. Under EU law this guarantee covers faults that become apparent within at least two years of delivery. Please <a href="/contact">contact us</a> with your order reference and, if possible, photos of the problem, and we'll sort it out with you. You don't pay return costs for items that are faulty.</p>
`,

  terms: `
<h2>1. Scope</h2>
<p>These terms and conditions apply to all orders placed with {{store}} through this website. The seller and your contracting partner is {{legalName}}, {{address}} (see also our <a href="/imprint">Legal notice</a>). Our offer is aimed at consumers and businesses with a delivery address in the European Union.</p>
<h2>2. Conclusion of the contract</h2>
<p>The product presentations in our shop are not a binding offer but an invitation to place an order.</p>
<ul>
  <li><strong>Card and online payment:</strong> by clicking "Continue to secure payment" and completing the payment on the payment page of our payment provider Stripe, you place a binding order. The contract is concluded when the payment has been completed and you are shown the order confirmation.</li>
  <li><strong>Bank transfer:</strong> by clicking "Place order with obligation to pay" you place a binding order. You receive your order reference immediately. The contract is concluded when we confirm your order by email, together with our bank details.</li>
</ul>
<p>Before placing your order you can review and correct your entries at any time, using your browser's back button or the cart. The contract language is English.</p>
<h2>3. Prices and delivery</h2>
<p>All prices are in euros and are final prices; VAT is included where applicable. Delivery to addresses in the European Union is free of charge. Details on delivery times can be found on our <a href="/shipping">Shipping and delivery</a> page.</p>
<h2>4. Payment</h2>
<ul>
  <li><strong>Card and other online payment methods</strong> are processed by Stripe. Your payment details are entered directly with Stripe and are not stored by us.</li>
  <li><strong>Bank transfer:</strong> please transfer the total within {{paymentDays}} days of the order, stating your order reference. We send the goods after the payment has been received. If we don't receive payment in time, we may cancel the order after reminding you.</li>
</ul>
<h2>5. Retention of title</h2>
<p>The goods remain our property until they have been paid for in full.</p>
<h2>6. Right of withdrawal</h2>
<p>Consumers have a 14-day right of withdrawal. The details, including a model withdrawal form, are set out in our <a href="/returns">Returns and right of withdrawal</a> page.</p>
<h2>7. Legal guarantee</h2>
<p>The statutory rights for lack of conformity apply. For consumers in the EU, the seller is liable for any lack of conformity that becomes apparent within at least two years of delivery. If you find a fault, please <a href="/contact">contact us</a>.</p>
<h2>8. Liability</h2>
<p>We are liable without limitation for intent and gross negligence, for injury to life, body or health, and under mandatory product liability law. In all other cases our liability is governed by the statutory provisions, to the extent they cannot be limited by contract.</p>
<h2>9. Safe use of the products</h2>
<p>Please read and follow the instructions supplied with each product. Children must always be supervised in and around pools, ice baths and water.</p>
<h2>10. Applicable law</h2>
<p>The law of the country in which the seller is established applies, excluding the UN Convention on Contracts for the International Sale of Goods. If you are a consumer, this choice of law does not deprive you of the protection given by the mandatory provisions of the law of the country where you normally live.</p>
<h2>11. Complaints</h2>
<p>If something isn't right, please contact us first at {{email}}; we aim to find a solution with you quickly. Consumers may also turn to the competent consumer protection authorities or courts.</p>
`,

  privacy: `
<p>This policy explains what personal data we collect when you use this website and shop with us, why we do so, and what rights you have under the EU General Data Protection Regulation (GDPR).</p>
<h2>1. Who is responsible</h2>
<p>The controller is {{legalName}}, {{address}}, {{email}}.</p>
<h2>2. Browsing the shop</h2>
<p>When you visit the website, our hosting providers process technical data that your browser sends, such as your IP address, the date and time, the page requested and your browser type. This is needed to deliver the website and keep it secure (Art. 6(1)(f) GDPR, our legitimate interest in a secure, working website). This data is kept only for a short time in the providers' logs.</p>
<p>Your cart, wishlist and comparison list are saved in your browser's local storage on your own device, so they are still there when you come back. They are not sent to us until you check out. You can delete them at any time by emptying them or clearing your browser data.</p>
<p>We do not use analytics, advertising or tracking cookies, and we do not show third-party advertising.</p>
<h2>3. Placing an order</h2>
<p>To process your order we need your name, email address, delivery and billing address, the items ordered and, optionally, your phone number and a note. We use this data to conclude and carry out the contract, deliver your order and contact you about it (Art. 6(1)(b) GDPR). We pass your name, address and, where needed for delivery, your phone number to the carrier who delivers your order.</p>
<p>We keep order and invoice data for as long as commercial and tax law requires us to (Art. 6(1)(c) GDPR); depending on the country this is usually up to 10 years. After that it is deleted.</p>
<h2>4. Payments</h2>
<p>Card and other online payments are processed by Stripe (Stripe Payments Europe, Ltd., Dublin, Ireland). You enter your payment details directly on Stripe's payment page; we never see or store your full card details. Stripe processes your data to carry out the payment and to prevent fraud. See Stripe's privacy policy at stripe.com/privacy.</p>
<p>For bank transfers, your bank and ours process the payment details (name, IBAN, amount and payment reference).</p>
<h2>5. Hosting</h2>
<p>This website is hosted by Vercel Inc. and Railway Corporation, both based in the United States, who process data on our behalf under data processing agreements. Where data is transferred outside the EU, this is based on the EU–US Data Privacy Framework where the provider is certified under it, or on the European Commission's standard contractual clauses.</p>
<h2>6. Contacting us</h2>
<p>If you email us, we use your message and contact details to answer your enquiry (Art. 6(1)(b) or (f) GDPR) and delete them when they are no longer needed, unless legal retention periods apply.</p>
<h2>7. Your rights</h2>
<p>You have the right to access your personal data, to have it corrected or deleted, to restrict its processing, to data portability, and to object to processing based on our legitimate interests. To use these rights, simply contact us at {{email}}.</p>
<p>You also have the right to lodge a complaint with a data protection supervisory authority, in particular in the EU country where you live or work, or where the alleged infringement took place.</p>
<h2>8. Changes</h2>
<p>We update this policy when our services or the law change. The current version is always available on this page.</p>
`,

  imprint: `
<p>Information about the operator of this online shop, as required for providers of online services in the European Union.</p>
<p><strong>Operator:</strong> {{legalName}}<br>
<strong>Address:</strong> {{address}}<br>
<strong>Email:</strong> {{email}}<br>
<strong>Phone:</strong> {{phone}}<br>
<strong>VAT number:</strong> {{vat}}<br>
<strong>Company registration:</strong> {{registration}}</p>
<p>Responsible for the content of this website: {{legalName}}</p>
<p>Product names and brands mentioned in this shop belong to their respective owners.</p>
`,
};

// Fills the {{placeholders}} above from window.STORE. Used by the shop in the browser and by the
// server when it renders pages for search engines, so both show exactly the same text.
// opts.lang: language code for country names; opts.fb: translated fallback texts (from js/i18n/xx.js).
window.fillStorePage = function (html, store, opts) {
  const b = (store && store.business) || {};
  const lang = (opts && opts.lang) || 'en', fb = (opts && opts.fb) || {};
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const EU = ['AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU', 'IE', 'IT', 'LV', 'LT', 'LU', 'MT', 'NL', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE'];
  let names = EU;
  try { const d = new Intl.DisplayNames([lang], { type: 'region' }); names = EU.map(c => d.of(c)).sort((x, y) => x.localeCompare(y, lang)); } catch (e) { /* codes */ }
  const v = {
    store: esc(store.name || fb.store || 'our shop'),
    legalName: esc(b.legalName || store.name || 'us'),
    address: b.address ? esc(b.address) : (fb.address || 'the address given in our <a href="/imprint">Legal notice</a>'),
    email: b.email ? `<a href="mailto:${esc(b.email)}">${esc(b.email)}</a>` : (fb.email || 'the email address on our <a href="/contact">Contact page</a>'),
    phone: b.phone ? esc(b.phone) : '', vat: b.vatNumber ? esc(b.vatNumber) : '', registration: b.registration ? esc(b.registration) : '',
    paymentDays: String(+((store.bankTransfer || {}).paymentDays) || 7),
    euCountries: names.slice(0, -1).join(', ') + ' ' + (fb.and || 'and') + ' ' + names[names.length - 1],
  };
  // A labelled line (e.g. "Phone: {{phone}}") whose detail isn't filled in yet is left out.
  const raw = { legalName: b.legalName || store.name, address: b.address, email: b.email, phone: b.phone, vat: b.vatNumber, registration: b.registration };
  html = html.replace(/<strong>[^<]*:<\/strong>\s*\{\{(\w+)\}\}(<br>)?\s*/g, (m, k) => (k in raw && !raw[k]) ? '' : m)
    .replace(/<br>\s*<\/p>/g, '</p>');
  return html.replace(/\{\{(\w+)\}\}/g, (m, k) => k in v ? v[k] : m);
};
