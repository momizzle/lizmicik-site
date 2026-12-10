/**
 * Server-side bot guard for /api/subscribe-kit and /api/notify-form.
 *
 * Why this exists (Dec 10, 2026): the honeypot and 3-second checks on the
 * pages run in the visitor's browser, so a bot that POSTs straight to the
 * functions skips them. A Faker-driven bot did exactly that, sending fake
 * names into Kit and triggering Email B to scraped addresses.
 *
 * Every check fails SILENTLY (the caller returns 200) so bots get no signal.
 *
 * 1. Time on page: /js/form-guard.js sends `_e` = ms since page load.
 *    Missing or under 3s = blocked. Elapsed time, not a timestamp, so a
 *    visitor's wrong clock can never block them.
 * 2. Contact form: message must be at least 3 words.
 * 3. Cloudflare Turnstile: ON only when TURNSTILE_SECRET_KEY is set in
 *    Netlify. Both functions verify the same token, so the page sends a
 *    shared idempotency key (`_tk`) that lets Cloudflare accept it twice.
 */

const MIN_MS_ON_PAGE = 3000;
const MIN_CONTACT_WORDS = 3;

export async function checkSubmission(body, request) {
  const elapsed = Number(body._e);
  if (!Number.isFinite(elapsed) || elapsed < MIN_MS_ON_PAGE) {
    return { ok: false, reason: 'time-on-page' };
  }

  if (body.source === 'contact') {
    const words = String(body.message || '').trim().split(/\s+/).filter(w => /[a-z]/i.test(w));
    if (words.length < MIN_CONTACT_WORDS) {
      return { ok: false, reason: 'contact-message-too-short' };
    }
  }

  const secret = Netlify.env.get('TURNSTILE_SECRET_KEY');
  if (secret) {
    if (!body._ts) return { ok: false, reason: 'turnstile-missing' };
    const params = new URLSearchParams({ secret, response: String(body._ts) });
    if (body._tk) params.set('idempotency_key', String(body._tk));
    const ip = request.headers.get('x-nf-client-connection-ip');
    if (ip) params.set('remoteip', ip);
    try {
      const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
        method: 'POST',
        body: params,
      });
      const data = await res.json();
      if (!data.success) {
        return { ok: false, reason: 'turnstile-failed:' + (data['error-codes'] || []).join(',') };
      }
    } catch (err) {
      // Cloudflare unreachable: let the submission through rather than lose a real lead.
      console.error('Turnstile verify error (allowed through):', err);
    }
  }

  return { ok: true };
}
