import { ZEN } from './config';

// Port of the Razorpay flow used by the tech-lead.in portfolio
// (Portfolio-Sanjay/app/razorpayCheckout.ts + ProjectFunding.tsx), for anonymous buyers:
// the backend creates the order, the browser opens Standard Checkout, the backend verifies it.

const CHECKOUT_SRC = 'https://checkout.razorpay.com/v1/checkout.js';

export class PaymentError extends Error {}

export function loadCheckoutScript() {
  if (window.Razorpay) return Promise.resolve();
  return new Promise((resolve, reject) => {
    let script = document.querySelector(`script[src="${CHECKOUT_SRC}"]`);
    if (!script) {
      script = document.createElement('script');
      script.src = CHECKOUT_SRC;
      script.async = true;
      document.body.appendChild(script);
    }
    script.addEventListener('load', () => resolve());
    script.addEventListener('error', () => reject(new PaymentError('The secure Razorpay checkout could not load. Check your connection and try again.')));
  });
}

async function api(path, { method = 'POST', body, headers = {}, timeout = 15000 } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const response = await fetch(`${ZEN.apiBase}/v1/sites/${ZEN.siteSlug}/payments${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', ...headers },
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const detail = typeof data.detail === 'string' ? data.detail : Array.isArray(data.detail) ? data.detail.map((d) => d.msg).join(' ') : '';
      throw new PaymentError(detail || 'The payment service could not process this request.');
    }
    return data;
  } catch (error) {
    if (error instanceof PaymentError) throw error;
    throw new PaymentError('The payment service is temporarily unreachable. If money was deducted it will be reconciled automatically.');
  } finally {
    clearTimeout(timer);
  }
}

export function createOrder({ amount, purpose, reference, customer, metadata, idempotencyKey }) {
  return api('/orders', {
    headers: { 'Idempotency-Key': idempotencyKey },
    body: {
      amount: amount.toFixed(2),
      purpose,
      reference,
      customer_name: customer.name,
      customer_email: customer.email,
      customer_phone: customer.phone || undefined,
      metadata,
    },
  });
}

export function verifyPayment(paymentRecordId, payment) {
  return api('/verify', {
    timeout: 20000,
    body: {
      payment_record_id: paymentRecordId,
      razorpay_order_id: payment.razorpay_order_id,
      razorpay_payment_id: payment.razorpay_payment_id,
      razorpay_signature: payment.razorpay_signature,
    },
  });
}

// Fire-and-forget live-tracking event for the admin dashboard. Never blocks or breaks checkout.
export function reportActivity(paymentRecordId, event, detail = {}) {
  if (!paymentRecordId) return;
  const error = detail.error || {};
  const metadata = error.metadata || {};
  const body = {
    payment_record_id: paymentRecordId,
    event,
    error_code: error.code,
    error_description: error.description,
    error_reason: error.reason,
    error_source: error.source,
    error_step: error.step,
    method: metadata.method || detail.method,
    provider_payment_id: metadata.payment_id || detail.providerPaymentId,
    ...(detail.note ? { error_description: detail.note } : {}),
  };
  try {
    fetch(`${ZEN.apiBase}/v1/sites/${ZEN.siteSlug}/payments/activity`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      keepalive: true,
    }).catch(() => {});
  } catch (_) { /* tracking must never affect the buyer */ }
}

// Anonymous funnel step (visit / started the form / clicked pay), counted once per browser session.
export function reportFunnel(step) {
  try {
    const key = `zen-funnel-${step}`;
    if (window.sessionStorage.getItem(key)) return;
    window.sessionStorage.setItem(key, '1');
    fetch(`${ZEN.apiBase}/v1/sites/${ZEN.siteSlug}/payments/funnel`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ step }),
      keepalive: true,
    }).catch(() => {});
  } catch (_) { /* analytics must never affect the buyer */ }
}

export function openCheckout({ order, onSuccess, onFailure, onDismiss }) {
  if (!window.Razorpay) throw new PaymentError('The secure payment window is still loading.');
  let submitted = false;
  let failed = false;
  const checkout = new window.Razorpay({
    ...order,
    name: 'ZEN by Shalini',
    description: 'ZEN 2027 Weekly Journal',
    theme: { color: ZEN.checkoutColor },
    handler: (payment) => {
      submitted = true;
      onSuccess(payment);
    },
    modal: { ondismiss: () => { if (!submitted && !failed) onDismiss(); } },
  });
  checkout.on('payment.failed', (failure) => {
    failed = true;
    onFailure(failure);
  });
  checkout.open();
}

export function newIdempotencyKey() {
  if (window.crypto && window.crypto.randomUUID) return window.crypto.randomUUID();
  return `zen-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}
