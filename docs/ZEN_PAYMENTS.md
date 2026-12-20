# ZEN page: payments and domain setup

The ZEN one-page site lives in this repo (`src/zen/`) and ships in the same build as the portfolio.
`zen.shalinithebaria.com` (or `/zen`, or `?zen` locally) shows the ZEN page; every other host shows the portfolio.

## How payment works
Same flow as the tech-lead.in portfolio (`Portfolio-Sanjay/app/razorpayCheckout.ts`, `ProjectFunding.tsx`), for anonymous buyers:

1. Browser `POST {API}/v1/sites/zen-journal/payments/orders` with a stable `Idempotency-Key` and `customer_email`.
2. Backend creates the Razorpay order with the **secret key** (never in this repo) and returns a `checkout` object.
3. Browser opens Razorpay Standard Checkout.
4. Browser `POST .../payments/verify`; the page shows success only when the API returns `confirmed: true`.
5. Razorpay's webhook reconciles the payment if the browser closes early.

`API` defaults to `https://api.tech-lead.in/ub` (override with `REACT_APP_ZEN_API_BASE`).

## One-time backend setup (UltimateBackend repo, not this one)
Add a site to `content/sites.json`, copying the `tech-lead-in`/`sanjay-portfolio` entries as a base:

```json
{
  "slug": "zen-journal",
  "name": "ZEN Weekly Journal",
  "enabled": true,
  "is_default": false,
  "allowed_origins": ["https://zen.shalinithebaria.com", "http://localhost:3000"],
  "data": { "provider": "supabase", "database_url_env": "DATABASE_URL", "table_strategy": "legacy_shared", "table_prefix": "portfolio" },
  "payments": {
    "provider": "razorpay", "enabled": true,
    "key_id_env": "RAZORPAY_KEY_ID", "key_secret_env": "RAZORPAY_KEY_SECRET", "webhook_secret_env": "RAZORPAY_WEBHOOK_SECRET",
    "currency": "INR", "minimum_amount_subunits": 100, "maximum_amount_subunits": 1000000
  },
  "resources": { "payments": {"read": "admin", "write": "admin"}, "payment-events": {"read": "admin", "write": "admin"} }
}
```

Also:
- add `https://zen.shalinithebaria.com` to `CORS_ORIGINS` in `deploy/values.yaml`;
- use Shalini's own Razorpay keys if the money should go to her account (the `*_env` names can point to new variables such as `ZEN_RAZORPAY_KEY_ID`);
- in the Razorpay dashboard add the webhook `https://api.tech-lead.in/ub/v1/sites/zen-journal/payments/webhooks/razorpay` with the same secret as `webhook_secret_env`;
- test in Razorpay **Test Mode** first, then switch to Live.

**Price check:** the backend accepts the `amount` the browser sends (as it does for sponsorships). Before fulfilling an order, compare the paid amount with the real price in the Razorpay dashboard, or add a fixed-price rule for `zen-journal` in the backend.

## Price and promo codes
- One journal ₹999; two journals ₹1,899 (`src/zen/config.js`, or `REACT_APP_ZEN_PRICE_INR` to change the base price).
- Promo codes are one build variable: `REACT_APP_ZEN_PROMO_CODES="CODE:PERCENT,CODE:PERCENT"`, case-insensitive
  (see `.env.example`). Put it in `.env.production.local` (git-ignored) or in your host's build settings, then rebuild.
  The applied code and percent are stored in the payment's metadata, so you can see which code each buyer used.
- Front-end variables are shipped inside the JavaScript, so a codes list keeps casual guessers out but is not secret
  from a developer who reads the bundle. For hard enforcement, validate the code and price on the backend.

## Domain
Add `zen.shalinithebaria.com` as a custom domain on the same hosting app as shalinithebaria.com and create a DNS `CNAME zen` pointing to the same target as `www`. No second deployment is needed; the same build serves both.
