import React, { useEffect, useMemo, useRef, useState } from 'react';
import './ZenPage.css';
import { ZEN } from './config';
import {
  PaymentError,
  createOrder,
  loadCheckoutScript,
  newIdempotencyKey,
  openCheckout,
  reportActivity,
  reportFunnel,
  verifyPayment,
} from './payments';

const FONTS =
  'https://fonts.googleapis.com/css2?family=EB+Garamond:ital,wght@0,400;0,500;1,400;1,500&family=Montserrat:wght@500;600;700&display=swap';

const method = [
  ['01', 'choose my focus', 'Pick the one or two things that deserve this week.'],
  ['02', 'make a simple plan', 'Work, personal, appointments, money, health — each has its own calm little box.'],
  ['03', 'let the week unfold', 'No perfect days required. Come back, check in, adjust.'],
];

const inside = [
  ['Affirmation', 'Start the week with one kind sentence.'],
  ['Weekly Priorities & Planning', 'Work and Personal, side by side.'],
  ['Appointments · Finance · Health & Fitness', 'The small stuff, out of your head.'],
  ['Heart Space', 'A pink corner for whatever matters most.'],
  ['Notes + Learning & Retrospective', 'A dotted page to think, sketch and look back.'],
];

const faqs = [
  ['Is this a daily journal?', 'No — that is the point. ZEN is built around one week at a time, so a quiet day never makes you feel behind.'],
  ['How do I get my journal after paying?', 'You will get a confirmation on screen and by email from Razorpay. I will then write to you personally to confirm delivery details.'],
  ['Which payment methods work?', 'Razorpay checkout supports UPI, cards, netbanking and wallets.'],
  ['I have a question first.', `Write to me at ${ZEN.contactEmail}${ZEN.instagramUrl ? ' or send a DM' : ''} — happy to help.`],
];

const inr = (n) => `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

function Order() {
  const [optionId, setOptionId] = useState(ZEN.product.options[0].id);
  const [form, setForm] = useState({ name: '', email: '', phone: '', address: '', pincode: '' });
  const [promoInput, setPromoInput] = useState('');
  const [promo, setPromo] = useState(null); // { code, percent }
  const [promoNote, setPromoNote] = useState('');
  const [promoOpen, setPromoOpen] = useState(false);
  const [state, setState] = useState('idle'); // idle | creating | checkout | verifying | success | error
  const [message, setMessage] = useState('');
  const [receipt, setReceipt] = useState('');
  const sectionRef = useRef(null);
  const attempt = useRef({ fingerprint: '', key: '' });

  const option = ZEN.product.options.find((o) => o.id === optionId);
  const qty = option.qty;
  const price = option.priceInr;
  const discount = !promo ? 0 : promo.flat ? Math.max(0, price - promo.flat) : Math.round((price * promo.percent) / 100);
  const total = price - discount;
  const busy = ['creating', 'checkout', 'verifying'].includes(state);

  // Razorpay is a third-party script: load it only when the buyer nears the order form.
  useEffect(() => {
    const node = sectionRef.current;
    if (!node || !('IntersectionObserver' in window)) return undefined;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        loadCheckoutScript().catch(() => {});
        observer.disconnect();
      }
    }, { rootMargin: '500px' });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  function firstProblem() {
    if (form.name.trim().length < 2) return 'Please enter your full name.';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) return 'Please enter a valid email address.';
    if (form.phone.replace(/\D/g, '').length < 10) return 'Please enter a 10-digit phone number.';
    if (form.address.trim().length < 8) return 'Please enter your full delivery address.';
    if (!/^\d{6}$/.test(form.pincode.trim())) return 'Please enter a 6-digit pincode.';
    return '';
  }

  function applyPromo() {
    const code = promoInput.trim().toUpperCase();
    if (!code) return;
    const entry = ZEN.promos[code];
    if (entry) {
      setPromo(typeof entry === 'object' ? { code, percent: 0, flat: entry.flat } : { code, percent: entry });
      setPromoNote('');
    } else {
      setPromo(null);
      setPromoNote('That code is not valid. Check the spelling and try again.');
    }
  }

  function clearPromo() {
    setPromo(null);
    setPromoInput('');
    setPromoNote('');
  }

  const set = (field) => (event) => { reportFunnel('order_started'); setForm((f) => ({ ...f, [field]: event.target.value })); };

  async function pay(event) {
    event.preventDefault();
    if (!price || busy) return;
    const problem = firstProblem();
    if (problem) { setState('error'); setMessage(problem); return; }
    setMessage('');
    reportFunnel('pay_clicked');
    const customer = { name: form.name.trim(), email: form.email.trim().toLowerCase(), phone: form.phone.trim() };
    const address = `${form.address.trim().replace(/\s+/g, ' ')} - ${form.pincode.trim()}`.slice(0, 240);
    const metadata = { source: 'zen-journal', product: 'ZEN 2027', option: option.id, quantity: String(qty), address, ...(promo ? { promo: promo.code, promo_percent: String(promo.percent), ...(promo.flat ? { promo_flat_inr: String(promo.flat) } : {}) } : {}) };

    // The same retry reuses the same Idempotency-Key so a double click never makes two orders.
    const fingerprint = JSON.stringify([customer, option.id, address, promo ? promo.code : '']);
    if (attempt.current.fingerprint !== fingerprint) attempt.current = { fingerprint, key: newIdempotencyKey() };

    try {
      setState('creating');
      setMessage('Creating a secure Razorpay order…');
      await loadCheckoutScript();
      const order = await createOrder({
        amount: total,
        purpose: `${ZEN.product.name} - ${option.label} (x${qty})`.slice(0, 160),
        reference: `zen-2027:${option.id}`,
        customer,
        metadata,
        idempotencyKey: attempt.current.key,
      });
      if (!order.payment?.id || !order.checkout?.key || !order.checkout?.order_id) {
        throw new PaymentError('The payment service returned an incomplete order.');
      }
      setState('checkout');
      setMessage('Complete the payment in the secure Razorpay window.');
      reportActivity(order.payment.id, 'checkout_opened');
      openCheckout({
        order: { ...order.checkout, prefill: { name: customer.name, email: customer.email, contact: customer.phone } },
        onSuccess: async (payment) => {
          setState('verifying');
          setMessage('Verifying your payment securely…');
          try {
            const result = await verifyPayment(order.payment.id, payment);
            if (result.confirmed !== true) throw new PaymentError('The payment could not be confirmed yet.');
            setReceipt(payment.razorpay_payment_id);
            setState('success');
            setMessage('');
          } catch (error) {
            reportActivity(order.payment.id, 'verify_failed', { note: error.message, providerPaymentId: payment.razorpay_payment_id });
            setState('error');
            setMessage(error.message || 'We could not verify the payment. If money was deducted it will be reconciled automatically — please email me before retrying.');
          }
        },
        onFailure: (failure) => {
          reportActivity(order.payment.id, 'payment_failed', { error: failure?.error });
          setState('error');
          setMessage(failure?.error?.description || 'Razorpay could not complete the payment. You have not been charged.');
        },
        onDismiss: () => {
          reportActivity(order.payment.id, 'checkout_dismissed');
          setState('idle');
          setMessage('Checkout closed. No payment was taken.');
        },
      });
    } catch (error) {
      setState('error');
      setMessage(error.message || 'Something went wrong. Please try again.');
    }
  }

  if (state === 'success') {
    return (
      <div className="zen-thanks" role="status">
        <p className="zen-script">thank you ♡</p>
        <h3>Your ZEN is on its way to being yours.</h3>
        <p>Payment confirmed{receipt ? <> · reference <strong>{receipt}</strong></> : null}. I will email {form.email} with delivery details soon.</p>
      </div>
    );
  }

  return (
    <form className="zen-form" onSubmit={pay} ref={sectionRef} noValidate>
      <div className="zen-form-grid">
        <label>Full name<input value={form.name} onChange={set('name')} autoComplete="name" required /></label>
        <label>Email<input type="email" value={form.email} onChange={set('email')} autoComplete="email" required /></label>
        <label>Phone<input type="tel" required value={form.phone} onChange={set('phone')} autoComplete="tel" /></label>
        <label>Pincode<input inputMode="numeric" maxLength={6} value={form.pincode} onChange={set('pincode')} autoComplete="postal-code" required /></label>
        <label className="zen-wide">Delivery address<textarea rows={3} maxLength={200} value={form.address} onChange={set('address')} autoComplete="street-address" required /></label>
      </div>

      <fieldset className="zen-options">
        <legend>Choose your set</legend>
        {ZEN.product.options.map((o) => (
          <label key={o.id} className="zen-option">
            {o.tag && <span className="zen-tag">{o.tag}</span>}
            <input type="radio" name="zen-option" value={o.id} checked={o.id === optionId} onChange={() => setOptionId(o.id)} disabled={busy} />
            <span><strong>{o.label}</strong><small>{o.note}</small></span>
            <em>{inr(o.priceInr)}</em>
          </label>
        ))}
      </fieldset>

      {!promoOpen && !promo && (
        <button type="button" className="zen-promo-link" onClick={() => setPromoOpen(true)}>Have a promo code?</button>
      )}
      {(promoOpen || promo) && <div className="zen-promo">
        <label htmlFor="zen-promo-input">Promo code</label>
        <div>
          <input id="zen-promo-input" autoFocus value={promoInput} onChange={(e) => setPromoInput(e.target.value)} disabled={busy || !!promo}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); applyPromo(); } }} autoComplete="off" autoCapitalize="characters" spellCheck="false" />
          {promo
            ? <button type="button" className="zen-promo-btn" onClick={clearPromo} disabled={busy}>Remove</button>
            : <button type="button" className="zen-promo-btn" onClick={applyPromo} disabled={busy || !promoInput.trim()}>Apply</button>}
        </div>
        {promo && <p className="zen-promo-ok">{promo.code} applied — {promo.flat ? `pay just ₹${promo.flat}` : `${promo.percent}% off`}</p>}
        {promoNote && <p className="zen-message is-error">{promoNote}</p>}
      </div>}

      <dl className="zen-total">
        {promo && <div><dt>{option.label}</dt><dd>{inr(price)}</dd></div>}
        {promo && <div className="is-discount"><dt>Promo {promo.code}{promo.flat ? '' : ` (−${promo.percent}%)`}</dt><dd>−{inr(discount)}</dd></div>}
        <div className="is-grand"><dt>Total</dt><dd>{inr(total)}</dd></div>
      </dl>

      <button className="zen-btn zen-pay" type="submit" disabled={busy}>
        {busy ? 'Please wait…' : `Pay ${inr(total)} securely`}
      </button>

      <p className="zen-secure">Secure checkout by Razorpay. Your card or UPI details never touch this website.</p>
      {message && <p className={`zen-message ${state === 'error' ? 'is-error' : ''}`} role="status">{message}</p>}
    </form>
  );
}

function Ask() {
  const [f, setF] = useState({ name: '', contact: '', message: '' });
  const [status, setStatus] = useState('idle'); // idle | sending | sent | error
  const [note, setNote] = useState('');
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  async function send(e) {
    e.preventDefault();
    const missing = f.name.trim().length < 2 ? 'Please enter your name.'
      : f.contact.trim().length < 5 ? 'Please enter your phone number or email.'
      : f.message.trim().length < 2 ? 'Please type your question.' : '';
    if (missing) { setNote(missing); setStatus('error'); return; }
    setNote('');
    setStatus('sending');
    const contact = f.contact.trim();
    const isEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    try {
      // Same endpoint the tech-lead.in contact forms use, so it lands in the admin Queries list.
      const r = await fetch(`${ZEN.apiBase}/submissions`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: controller.signal,
        body: JSON.stringify({
          type: 'contact', source_website: window.location.origin, title: 'ZEN question', category: 'ZEN question',
          name: f.name.trim(), ...(isEmail ? { email: contact } : {}),
          message: `${f.message.trim()}\n\nContact: ${contact}`,
        }),
      });
      if (!r.ok) setNote('Sorry, that did not go through. Please try again in a moment.');
      setStatus(r.ok ? 'sent' : 'error');
    } catch { setNote('Could not reach the server. Please check your connection and try again.'); setStatus('error'); } finally { clearTimeout(timer); }
  }
  if (status === 'sent') return <p className="zen-ask-done">Thank you — Shalini will get back to you soon ♡</p>;
  return (
    <form className="zen-form zen-ask" onSubmit={send} noValidate>
      <h3>Still have a question?</h3>
      <label>Your name<input value={f.name} onChange={set('name')} autoComplete="name" /></label>
      <label>Phone or email<input value={f.contact} onChange={set('contact')} autoComplete="email" /></label>
      <label>Your question<textarea rows="3" value={f.message} onChange={set('message')} /></label>
      <button className="zen-btn" type="submit" disabled={status === 'sending'}>{status === 'sending' ? 'Sending…' : 'Send question'}</button>
      {status === 'error' && note && <p className="zen-message is-error">{note}</p>}
    </form>
  );
}

export default function ZenPage() {
  useEffect(() => {
    reportFunnel('page_view');
    const previous = document.title;
    document.title = 'ZEN 2027 Weekly Journal · by Shalini';
    const meta = document.querySelector('meta[name="description"]');
    const previousMeta = meta ? meta.content : '';
    if (meta) meta.content = 'ZEN is a calm, simple weekly journal for 2027 — plan your week, gather your thoughts and make space for what matters.';
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = FONTS;
    document.head.appendChild(link);
    return () => {
      document.title = previous;
      if (meta) meta.content = previousMeta;
      link.remove();
    };
  }, []);

  return (
    <div className="zen">
      <header className="zen-nav">
        <a href="#top" className="zen-logo">ZEN</a>
        <nav>
          <a href="#order" className="zen-nav-cta">Get yours</a>
        </nav>
      </header>

      <main id="top">
        <section className="zen-hero">
          <div className="zen-hero-copy">
            <p className="zen-label">ZEN · WEEKLY JOURNAL · 2027</p>
            <h1 className="zen-script">Calm mind,<br />clear plan,<br />kind heart.</h1>
            <p className="zen-lede">A weekly journal for the “daily journaling just isn’t for me” kind of person. One week at a time — no pressure to be perfect, just a little more intentional.</p>
            <div className="zen-actions">
              <a className="zen-btn zen-btn-lg" href="#order">Get yours</a>
            </div>
          </div>
          <div className="zen-hero-art">
            <span className="zen-badge" aria-hidden="true"><b>B5</b>100+ GSM<br />PAGES</span>
            <img className="zen-cover zen-b5" src="/zen/p0.jpg" alt="ZEN 2027 weekly journal cover" width="900" height="1271" />
            <img className="zen-page-peek zen-b5" src="/zen/p9.jpg" alt="A ZEN weekly planning spread" width="900" height="1271" loading="lazy" />
          </div>
        </section>

        <section className="zen-story" id="story">
          <video className="zen-video" src="/zen/zen-promo.mp4" poster="/zen/zen-poster.jpg" controls playsInline preload="none" />
          <div className="zen-story-copy">
            <img className="zen-avatar" src="/zen/shalini.jpg" alt="Shalini" width="160" height="160" loading="lazy" />
            <p className="zen-label">HI, I’M SHALINI</p>
            <h2 className="zen-script">Journaling, minus the guilt.</h2>
            <p>I am a software engineer in Bangalore and I have journaled for three years. What I learned: <em>daily</em> journaling isn’t for me. Some days I have nothing to say; other days I want to think about the bigger picture — where I’m going, what matters, what I want to make time for.</p>
            <p>So I plan by the week. It gives me room to see what’s ahead, choose a focus and make a simple plan — without feeling like every day has to go perfectly. ZEN is that weekly journal, made real.</p>
          </div>
        </section>

        <section className="zen-method">
          <p className="zen-label">MY LITTLE METHOD</p>
          <h2 className="zen-script">simple, not perfect</h2>
          <ol>
            {method.map(([n, title, text]) => (
              <li key={n}><span>{n}</span><h3>{title}</h3><p>{text}</p></li>
            ))}
          </ol>
        </section>

        <section className="zen-inside" id="inside">
          <div className="zen-inside-copy">
            <p className="zen-label">INSIDE THE JOURNAL</p>
            <h2 className="zen-script">52 weeks, one calm spread each</h2>
            <ul>
              {inside.map(([title, text]) => (<li key={title}><strong>{title}</strong><span>{text}</span></li>))}
            </ul>
          </div>
          <div className="zen-inside-art">
            <img className="zen-b5" src="/zen/p9.jpg" alt="Week planner spread with affirmation, priorities, appointments, finance, health and heart space" width="900" height="1271" loading="lazy" />
            <img className="zen-b5" src="/zen/p10.jpg" alt="Weekly notes page with dotted grid" width="900" height="1271" loading="lazy" />
            <img className="zen-b5" src="/zen/p2.jpg" alt="Before you begin guide" width="900" height="1271" loading="lazy" />
          </div>
        </section>

        <section className="zen-paper" id="paper">
          <p className="zen-label">MADE TO BE WRITTEN IN</p>
          <h2 className="zen-script">pages that feel as good as they look</h2>
          <ul>
            {ZEN.paper.map(([big, small]) => (<li key={big}><b>{big}</b><span>{small}</span></li>))}
          </ul>
        </section>

        <section className="zen-order" id="order">
          <div className="zen-order-card">
            <div className="zen-order-head">
              <p className="zen-label">GET YOURS</p>
              <h2 className="zen-script">ZEN 2027</h2>
              <p>Choose your set. Keep one, gift one.</p>
            </div>
            <Order />
          </div>
        </section>

        <section className="zen-faq">
          <h2 className="zen-script">good to know</h2>
          {faqs.map(([q, a]) => (<details key={q}><summary>{q}</summary><p>{a}</p></details>))}
          <Ask />
        </section>
      </main>

      <footer className="zen-footer">
        <a className="zen-btn zen-btn-lg" href="#order">Get yours</a>
        <p><a href="https://shalinithebaria.com">shalinithebaria.com</a> · <a href={`mailto:${ZEN.contactEmail}`}>{ZEN.contactEmail}</a>{ZEN.instagramUrl ? <> · <a href={ZEN.instagramUrl}>Instagram</a></> : null}</p>
        <p className="zen-fine">© Shalini Thebaria. Payments processed by Razorpay.</p>
      </footer>
    </div>
  );
}
