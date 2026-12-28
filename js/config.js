// Store settings. Change the name here; it is used across the site.
window.STORE = {
  name: 'Pool Store',
  tagline: 'Pools, covers, ice baths, equipment and inflatable furniture',
  perPageOptions: [12, 24],
  defaultPerPage: 12,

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
