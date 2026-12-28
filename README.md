# iPoolGo online shop

An online store with a catalogue admin and Stripe checkout. No framework or npm dependencies: it needs only Node 20 or newer.

## Run it on your computer

```
node tools/serve.mjs
```

Then open http://127.0.0.1:5173 for the store, or http://127.0.0.1:5173/admin.html for the admin page. Without Stripe keys, checkout shows "Online payment isn't available yet".

To try payments locally with your Stripe **test** key (PowerShell):

```
$env:STRIPE_SECRET_KEY = 'sk_test_...'; node tools/serve.mjs
```

Pay with a Stripe test card such as `4242 4242 4242 4242`, any future expiry date and any CVC.

## Going live: checklist

The admin page shows a **Launch checklist** that tracks these items.

1. **Business details:** fill in `business` in `js/config.js`: legal name, address, email, phone and VAT number.
2. **Legal pages:** add your texts to `js/pages.js` for terms, returns (14-day right of withdrawal), shipping, privacy and legal notice. Have them written or checked for your country.
3. **Shipping costs:** in Stripe, go to **Product catalogue → Shipping rates** and create your rates. Put their IDs (`shr_...`) in `STRIPE_SHIPPING_RATES`, separated by commas. Without them, checkout charges no delivery.
4. **VAT:** decide with your accountant whether listed prices include VAT. To have Stripe calculate it, set up Stripe Tax and set `STRIPE_AUTOMATIC_TAX=1`.
5. **Products with options:** the products with a price range can't be bought until each option is listed as its own product row with one price.
6. **Hosting:** see the next section.
7. **Webhook:** in Stripe, go to **Developers → Webhooks → Add endpoint**:
   - URL: `https://YOUR-DOMAIN/api/stripe/webhook`
   - Events: `checkout.session.completed`, `checkout.session.async_payment_succeeded` and `checkout.session.async_payment_failed`
   - Copy the signing secret (`whsec_...`) into `STRIPE_WEBHOOK_SECRET`.
8. **Test a full order** in test mode. Check that it appears under **Orders** in the admin page.
9. **Switch to live:** replace `STRIPE_SECRET_KEY` with your `sk_live_...` key. Add a live webhook endpoint the same way (it has its own `whsec_` secret), and recreate any shipping rates in live mode.
10. **Order emails:** in Stripe, open **Settings → Notifications** and turn on emails for successful payments. Under **Settings → Customer emails**, turn on receipts for customers.

## Hosting (Vercel in front, Railway behind)

The store is live at **https://pool-store-ten.vercel.app** (admin: **https://pool-store-ten.vercel.app/admin.html**).

- **Vercel** (project `pool-store`) serves the static files: `css/`, `js/` (except `js/catalogue.js`), `admin.html` and `favicon.svg`. Every other request is forwarded to Railway by the rewrite in `vercel.json`. To the browser it is all one site, so the admin sign-in cookie and checkout work normally.
- **Railway** (project and service `pool-store`) runs `node tools/serve.mjs`. It renders every page with its SEO tags, and serves `robots.txt`, `sitemap.xml`, the catalogue, images, the API and the admin API. Its address is https://pool-store-production.up.railway.app.
- **Data:** a Railway volume is mounted at `/data` (`STORAGE_DIR=/data`). The catalogue CSV, images, backups, orders and the admin password are stored there, so they survive redeploys. On the very first start the server copies `data/products.csv` and `images/` from the upload to the volume. After that, change the catalogue through the admin page, not by redeploying.

**Deploying:** the code is in the private GitHub repository `sydneymarketonline8-code/pool-store`. Both Vercel and Railway are connected to its `main` branch, so a push deploys both:

```
git add -A
git commit -m "Describe the change"
git push
```

Manual deploys from this folder still work if needed: `railway up --ci` and `vercel --prod --yes`.

Deploy both when you change `js/` or `css/`, because the server also reads `js/config.js` and `js/pages.js` to build page titles.

**Custom domain:** add it in Vercel (Project → Settings → Domains). Then, in Railway, set `PUBLIC_URL` to `https://yourdomain`. Point the Stripe webhook at `https://yourdomain/api/stripe/webhook`.

`render.yaml` is an older alternative (Render with a disk) and is not used by this setup.

### Server settings (Railway → pool-store → Variables)

| Variable | Purpose |
|---|---|
| `PORT` / `HOST` | Railway sets `PORT`. `HOST=0.0.0.0` is set. |
| `PUBLIC_URL` | The store's public address (`https://pool-store-ten.vercel.app`). Used for canonical links, the sitemap, Stripe return links and admin security checks. |
| `STORAGE_DIR` | `/data`, the Railway volume. |
| `PROXY_HOPS` | `2`: Vercel and Railway's proxy sit in front of the server. Used to read the visitor's real IP for login limits. |
| `ADMIN_PASSWORD` | Sets the first admin password when none exists yet (minimum 10 characters). Remove it once you've signed in. |
| `EXTRA_HOSTS` | Optional extra host names to accept, comma-separated. |
| `STRIPE_SECRET_KEY` | `sk_test_...` or `sk_live_...` |
| `STRIPE_WEBHOOK_SECRET` | `whsec_...` from the webhook endpoint |
| `STRIPE_SHIPPING_RATES` | Comma-separated `shr_...` IDs |
| `STRIPE_AUTOMATIC_TAX=1` | Let Stripe Tax add VAT |

Never put keys in the code or commit them. Set them only in the host's environment settings.

## How checkout works

- The cart sends product slugs and quantities to `/api/checkout`. The server looks up the prices itself, so a visitor can't change what they pay. It then opens a Stripe Checkout session with delivery addresses limited to the 27 EU countries.
- Card details are entered on Stripe's own page and never reach this server.
- When payment succeeds, Stripe calls the webhook and the order is saved to `data/orders.json` in storage. The order appears in the admin page, where you can also download all orders as CSV. That file contains customers' personal data, so keep it private and include it in your privacy policy.
- After paying, the customer returns to an order confirmation page and their cart is emptied.

**Bank transfer** (set up in `js/config.js` under `bankTransfer`):

- At checkout the customer can choose bank transfer instead of card. They enter their name, email and EU delivery address and place the order. The server prices it from the catalogue, gives it a reference such as `BT-261228-K7QXM`, and saves it to `data/orders.json` as **Awaiting transfer**.
- While the bank fields in `js/config.js` are empty, the customer is told the bank details will follow by email. In the admin **Orders** list, **Email bank details** opens a ready-made email with the order, total and reference; fill in your bank details if they aren't in the config yet. Once `iban` (and `accountName`, `bic`) are filled in, the confirmation page shows them too.
- When the money arrives, click **Mark paid**; unpaid orders can be **Cancelled**. No emails are sent automatically for bank transfer orders, so check the Orders list for new ones.
- Limits: 20 attempts per 10 minutes and 5 orders per hour from one connection, plus a hidden spam-trap field.

## Admin page

- **Launch checklist:** what's still missing before going live.
- **Orders:** paid orders with customer, items, total and delivery address.
- **Catalogue upload:** upload a CSV, either **Merge** (update and add products) or **Replace** (the catalogue becomes exactly the file). A preview appears before anything changes. The previous CSV is backed up and can be restored.
- **Bulk image upload:** images are matched to products by file name, for example `inflatable-table.jpg` and `inflatable-table-2.jpg`.
- **Images from product links:** for products with a `product_url`, find the images on that page and save the ones you choose. The server refuses private and internal network addresses, and only accepts real JPEG, PNG, WebP or GIF files up to 15 MB.

### Admin password

```
node tools/set-password.mjs
```

On Railway, run `node tools/set-live-password.mjs` from this folder: you type the password (hidden) and it does the steps below for you. Or, by hand: add the variable `ADMIN_PASSWORD` (Railway → pool-store → Variables) with a password you choose. The server saves its hash on the volume at start-up. After you've signed in, delete the variable; the password stays saved. `ADMIN_PASSWORD` is only used while no password exists, so to change the password later, use **Change password** on the admin page.

- The password must be at least 10 characters. Only a salted scrypt hash is stored, in `.admin/credentials.json` inside storage.
- Signing in lasts up to 12 hours, or 2 hours without activity. Restarting the server signs everyone out.
- After 5 wrong passwords, sign-in is locked for 30 seconds. The lock doubles with each further wrong attempt, up to 15 minutes.
- **Change password** on the admin page signs out every other browser.
- The server never serves `.admin/`, `tools/` or `data/` to the public.

## Catalogue CSV

Required columns: `product_name`, `broad_product_group`, `site_categories` (separated by `;`), `minimum_price_eur` and `maximum_price_eur`.

Optional columns:

- `displayed_price_eur`, `price_is_variant_range`, `currency`, `checked_date`
- `image` (the main image) and `gallery` (extra images, separated by `;`). Each value is a path such as `images/x.jpg` or an `https://` URL.
- `product_url`: a link to the product's page on another website, such as your supplier's (several links can be separated by `;`). It isn't shown in the shop. After publishing, use **4. Images from product links** on the admin page: it finds the images on each page and you tick which ones to save. Only the ticked images are downloaded to the server's `images/` folder and added to the product. Image URLs already in `image` or `gallery` can be saved the same way, so the shop no longer depends on the other site. Only save images you have permission to use.

- `options`: the buyable options with their prices, separated by `;`, for example `2 m=448.50; 3 m=487.50; 4 × 3 m=617.50`. The product page then shows a picker; each option goes in the cart and to Stripe with its own price, which the server takes from the catalogue. The price range is worked out from the options. `option_name` says what the options are called (default `Size`).

A product whose minimum and maximum prices differ but that has no `options` can't be bought online; it shows a "Contact us to order" button instead.

To rebuild by hand after editing `data/products.csv`, run `node tools/build-data.mjs`.

## SEO

- Clean addresses: `/shop`, `/product-category/<slug>`, `/product/<slug>`, `/about` and so on. Old `#/...` links redirect automatically.
- The server renders each page's title, description, canonical link, Open Graph and Twitter tags. It also writes JSON-LD (Product with offers, BreadcrumbList, ItemList, Organization, WebSite with search) and plain HTML content, so search engines can read pages without running JavaScript. Unknown pages return a real 404.
- `/sitemap.xml` lists the home page, shop, categories, products and any info pages that have content. `/robots.txt` blocks the admin, API, cart, checkout and search pages.
- Empty info pages (terms, privacy and so on) are marked `noindex` until you write them in `js/pages.js`.
- To get found: add the site in Google Search Console and submit `https://<your domain>/sitemap.xml`. Product images, real descriptions and your own domain will help rankings most.

## Languages

The shop is available in English and the other 23 official EU languages.

- English is at `/`. Each other language has its own prefix: `/de/`, `/fr/`, `/pl/`, `/el/` and so on. The language menu in the header switches between them and keeps you on the same page.
- The server renders every language version: translated text, `<html lang>` and links that stay inside the language. Each page lists its versions in other languages with `hreflang` links (plus `x-default` pointing to English), and `/sitemap.xml` includes every language.
- Each language's texts (interface, information and legal pages, product names and descriptions) are in `js/i18n/<code>.js`. To switch a language off, remove its line from `languages` in `js/config.js`.
- Stripe's payment page opens in the shopper's language where Stripe supports it; Maltese falls back to automatic. Bank-transfer orders record the shop language, which appears in the admin list and in the order CSV.
- Product translations are linked to the English text. **If you change a product's English name or descriptions (for example with a new CSV), that product shows in English in the other languages until its translation is updated.** Run `node tools/i18n-check.mjs` to list missing or out-of-date translations. `node tools/i18n-check.mjs --products` prints the current English product texts to translate from.
- The translations were made with AI assistance. Have a native speaker check them, and a lawyer the legal pages (terms, privacy, returns, legal notice) before you rely on them.

## Customer reviews

- Customers write a review at `/review` (in every language). The order confirmation pages link to it, and the home page section links to it once reviews are shown. You can also send the link to customers after delivery, e.g. `/review?order=BT-…` fills in the order reference.
- New reviews wait in **Admin → Reviews**. Nothing appears on the site until you click **Approve**; **Unpublish** takes it off again, **Reject** and **Delete** are there too.
- Each review is checked against your orders by the customer's email (and order reference). The admin shows *Paid order found*, *Order found, not paid* or *No matching order*. The home page says reviews come only from customers who ordered, so approve a review without a paid order only if you know the person bought from you. Approving such a review asks you to confirm.
- Reviews a customer sent another way (email, phone, message) can be added under **Add a review…** with a note of where it came from. Only add genuine reviews from buyers who agreed to publication: EU law (Omnibus Directive) bans invented or bought reviews.
- The home page shows the 12 newest approved reviews. The text is shown as written, not translated; the customer's email is never shown.
- Reviews are saved in `data/reviews.json` in the storage folder (on Railway, the volume). Update your privacy policy to say that review emails are used only to check the order.

## Chat buttons (WhatsApp and Crisp)

Round buttons in the bottom-right corner of every shop page. Set them in `js/config.js` under `chat`; an empty value hides that button.

- `whatsapp`: your WhatsApp Business number, international format, digits only (e.g. `31612345678`). The button opens WhatsApp with a short greeting in the visitor's language.
- `crispWebsiteId`: from crisp.chat → Settings → Workspace settings → Setup & integrations. Crisp's script loads only after a visitor clicks the chat button (or on later visits once they have used it), so it doesn't slow the shop down. Once loaded, Crisp shows its own bubble in the same corner.
- Before switching them on, add Crisp and WhatsApp to the privacy policy (`js/pages.js`): chats are handled by those services.

## Store name and pages

- `js/config.js`: store name, tagline and business details
- `js/pages.js`: text for the About, Contact and legal pages
- Header logo: `media/brand/logo.png` (the wordmark without the tagline, transparent background), set in `index.html`. To change it, replace that file with a PNG of about 690 × 120 px. The footer uses `media/brand/logo-on-dark.png` (same logo with the blue letters in white, for the dark footer). The original full logo is `media/brand/ipoolgo-logo.png`.
- Home page images: upload them in the admin (Images), then set the paths under `home` in `js/config.js`.
  - `heroImage`: the top banner, about 1920 × 800 px. The headline sits on the left, so keep that side calm. Without it the banner shows a blue gradient.
  - `heroImageMobile` (optional): a portrait version for phones, about 800 × 1000 px.
  - `featureImage` (optional): the picture beside "Why Drop Stitch?", about 1000 × 1250 px. Without it a product photo is used.
  - `video` (optional): a muted, looping clip above the three set-up steps, e.g. `media/installed-in-30-minutes.webm`. Put the file in `media/` and commit it; Vercel serves it from its CDN. It loads only when a visitor scrolls near it, pauses when off screen, and shows play controls instead of autoplaying for visitors who prefer reduced motion. Leave empty for no video.
  - `gallery` (optional): list of photos for the scrolling "Gallery" strip below the set-up steps, e.g. `media/gallery/gallery-01.jpg`. Portrait photos look best (shown at 3 : 4). Visitors swipe on phones; desktop gets arrow buttons. Photos load as they scroll into view. Empty list = no strip.
- Home page texts (headline, steps, FAQ) are in `viewHome()` in `js/app.js`; their translations are in `js/i18n/<code>.js`. The FAQ is repeated in `tools/seo.mjs` for search engines, so change both together.
