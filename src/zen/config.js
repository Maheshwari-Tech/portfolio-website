// Everything you are likely to edit on the ZEN page lives here.

const envPrice = Number(process.env.REACT_APP_ZEN_PRICE_INR);
const unit = Number.isFinite(envPrice) && envPrice > 0 ? envPrice : 999;

// Promo codes come from one build-time environment variable:
//   REACT_APP_ZEN_PROMO_CODES="CODE1:10,CODE2:20,CODE3:30"   (code:percent-off, comma separated; CODE:=1 makes the whole order cost Rs 1)
// Codes are case-insensitive. Unset or empty = no promo codes accepted.
// Note: this is a front-end build variable, so it ends up inside the shipped JavaScript. It keeps codes
// from being guessed, not from a determined developer reading the bundle.
function parsePromos(raw) {
  const promos = {};
  String(raw || '').split(',').forEach((entry) => {
    const [code, pct] = entry.split(':').map((x) => (x || '').trim());
    // "CODE:=1" is a flat-price code: the whole order costs that many rupees.
    if (/^=\d+$/.test(pct || '') && Number(pct.slice(1)) >= 1) { if (code) promos[code.toUpperCase()] = { flat: Number(pct.slice(1)) }; return; }
    const percent = Number(pct);
    if (code && Number.isInteger(percent) && percent > 0 && percent <= 90) promos[code.toUpperCase()] = percent;
  });
  return promos;
}

// Always-on codes baked into the build. EARLYBIRD999 is a TEMPORARY test code: remove it to retire it.
const BUILT_IN_PROMOS = { EARLYBIRD999: { flat: 1 }, SAVE5: 5, SAVE10: 10 };

export const ZEN = {
  // Site entry registered in UltimateBackend (content/sites.json). See docs/ZEN_PAYMENTS.md.
  siteSlug: process.env.REACT_APP_ZEN_SITE_SLUG || 'sanjay-portfolio',
  // Same API the tech-lead.in portfolio uses for Razorpay (api.tech-lead.in, route /ub).
  apiBase: (process.env.REACT_APP_ZEN_API_BASE || 'https://portfolio-sanjay-h9fcbcg6debmauhy.centralindia-01.azurewebsites.net').replace(/\/$/, ''),

  product: {
    name: 'ZEN 2027 · Weekly Journal',
    options: [
      { id: 'single', label: 'The Journal', qty: 1, tag: '', note: 'One ZEN 2027 weekly journal', priceInr: unit },
      { id: 'duo', label: 'Gift Duo', qty: 2, tag: 'Save ₹99', note: 'Two journals - one for you, one for someone dear', priceInr: unit * 2 - 99 },
    ],
  },

  promos: { ...parsePromos(process.env.REACT_APP_ZEN_PROMO_CODES), ...BUILT_IN_PROMOS },

  // Edit freely - shown in "Made to be written in". Confirm each line matches the printed product.
  paper: [
    ['100+ GSM', 'pages with a smooth, sturdy feel'],
    ['B5', 'size, 176 × 250 mm'],
    ['52 weeks', 'a planning spread + a notes page each'],
    ['2027', 'dated weeks, Monday to Sunday'],
  ],

  contactEmail: 'shalinithebaria.work@gmail.com',
  instagramUrl: '', // e.g. 'https://instagram.com/yourhandle' (hidden while empty)
  checkoutColor: '#8d7120',
};
