/*
 * form-guard.js — pairs with netlify/functions/lib/form-guard.mjs
 *
 * Adds bot-check fields to every request this page makes to
 * /api/subscribe-kit and /api/notify-form, without touching each form:
 *   _e  = milliseconds since the page loaded
 *   _ts = Cloudflare Turnstile token (only once TURNSTILE_SITE_KEY is filled in)
 *   _tk = shared idempotency key, so both functions can verify one token
 *
 * TO TURN ON TURNSTILE: paste the site key below, AND add
 * TURNSTILE_SECRET_KEY in Netlify > Site configuration > Environment variables.
 */
(function () {
  var TURNSTILE_SITE_KEY = ''; // e.g. '0x4AAAAAAA...'

  var loadedAt = Date.now();
  var GUARDED = /\/api\/(subscribe-kit|notify-form)(\?|$)/;
  var widgetId = null;
  var keyByToken = {};

  function uuid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return 'k' + Date.now().toString(36) + Math.random().toString(36).slice(2);
  }

  if (TURNSTILE_SITE_KEY) {
    window.__fgTurnstileReady = function () {
      var box = document.createElement('div');
      box.style.cssText = 'position:fixed;bottom:12px;right:12px;z-index:9999;';
      document.body.appendChild(box);
      widgetId = turnstile.render(box, {
        sitekey: TURNSTILE_SITE_KEY,
        appearance: 'interaction-only', // invisible unless Cloudflare needs a click
        'refresh-expired': 'auto'
      });
    };
    var s = document.createElement('script');
    s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=__fgTurnstileReady';
    s.async = true; s.defer = true;
    document.head.appendChild(s);
  }

  function waitForToken(maxMs) {
    return new Promise(function (resolve) {
      var start = Date.now();
      (function poll() {
        var t = (window.turnstile && widgetId !== null) ? turnstile.getResponse(widgetId) : '';
        if (t || Date.now() - start > maxMs) return resolve(t || '');
        setTimeout(poll, 200);
      })();
    });
  }

  var realFetch = window.fetch.bind(window);
  window.fetch = function (input, init) {
    var url = typeof input === 'string' ? input : (input && input.url) || '';
    if (!GUARDED.test(url) || !init || typeof init.body !== 'string') {
      return realFetch(input, init);
    }
    var body;
    try { body = JSON.parse(init.body); } catch (e) { return realFetch(input, init); }
    body._e = Date.now() - loadedAt;
    var ready = TURNSTILE_SITE_KEY ? waitForToken(8000) : Promise.resolve('');
    return ready.then(function (token) {
      if (token) {
        body._ts = token;
        body._tk = keyByToken[token] || (keyByToken[token] = uuid());
      }
      var next = Object.assign({}, init, { body: JSON.stringify(body) });
      return realFetch(input, next);
    });
  };
})();
