// Text for the store's information and legal pages, as HTML.
// Leave a page as null until its real text is ready: it then shows "This page is being prepared".
// The admin page's launch checklist lists any page that is still empty.
//
// Before taking live orders in the EU you need at least: terms, returns (14-day right of withdrawal),
// shipping, privacy and a legal notice. Have them written or checked for your country; don't copy
// another shop's policies.
window.STORE_PAGES = {
  about: null,
  contact: null,   // the business details from js/config.js are shown above this text automatically
  terms: null,
  returns: null,
  shipping: null,
  privacy: null,
  imprint: null,   // business details are shown automatically; add anything else required in your country
};
