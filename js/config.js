// Store settings. Change the name here; it is used across the site.
window.STORE = {
  name: 'iPoolGo',
  tagline: 'Pools, covers, ice baths, equipment and inflatable furniture',
  perPageOptions: [12, 24],

  // Shop languages. English is the main language at /; the others live at /de/, /fr/, ...
  // Their texts are in js/i18n/<code>.js. Remove a line here to switch a language off.
  languages: {
    en: 'English', bg: 'Български', cs: 'Čeština', da: 'Dansk', de: 'Deutsch', el: 'Ελληνικά', es: 'Español',
    et: 'Eesti', fi: 'Suomi', fr: 'Français', ga: 'Gaeilge', hr: 'Hrvatski', hu: 'Magyar', it: 'Italiano',
    lt: 'Lietuvių', lv: 'Latviešu', mt: 'Malti', nl: 'Nederlands', pl: 'Polski', pt: 'Português', ro: 'Română',
    sk: 'Slovenčina', sl: 'Slovenščina', sv: 'Svenska',
  },
  defaultPerPage: 12,

  // Home page images. Upload them in the admin (Images) and put the path here, e.g. 'images/home-hero.jpg'.
  // heroImage: wide banner at the top, about 1920 × 800 px. Text sits on the left, so keep that side calm.
  // heroImageMobile: optional portrait version for phones, about 800 × 1000 px.
  // featureImage: picture beside "Why Drop Stitch?", about 1000 × 1250 px (portrait). Empty = a product photo.
  // While heroImage is empty, the banner shows a blue gradient.
  home: {
    heroImage: 'images/home-hero.webp',
    heroImageMobile: '',
    featureImage: '',
    // video: muted, looping clip above the three set-up steps (.webm or .mp4). Empty = no video.
    video: 'media/installed-in-30-minutes.webm',
  },

  // Your business details. Shown on the Contact and Legal notice pages and required before going live.
  // Leave a value empty ('') if it doesn't apply. The admin launch checklist flags missing ones.
  business: {
    legalName: '',     // registered business name
    address: '',       // full postal address
    email: '',         // customer service email
    phone: '',
    vatNumber: '',     // EU VAT number
    registration: '',  // company registration number (e.g. KvK, Handelsregister), if any
  },

  // Delivery. freeEU: delivery is free to all 27 EU countries (shown across the shop, at checkout
  // and to search engines). Set it to false if you start charging shipping through Stripe rates.
  shipping: {
    freeEU: true,
  },

  // Bank transfer at checkout. Orders are saved as "awaiting transfer" in the admin Orders list.
  // While the bank fields are empty, customers are told the bank details will be emailed to them;
  // once filled in, they are also shown on the order confirmation page with the payment reference.
  bankTransfer: {
    enabled: true,
    accountName: '',   // account holder
    iban: '',
    bic: '',
    bankName: '',
    paymentDays: 7,    // how many days customers have to pay
  },
};
