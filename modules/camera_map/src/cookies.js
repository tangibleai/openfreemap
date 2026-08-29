// The cookie jar, and this component's one cookie policy - the two halves
// that memory.js's memory-id cookie and mapView.js's last-view cookie have
// in common. Each of those modules keeps its own name and its own payload
// codec, which is genuinely all that differs between them; everything about
// how a cookie is found in `document.cookie` and what attributes it is
// written with lives here, once.
//
// Written as two copies first, which is how the `Secure` bug below came to
// need fixing in two places.

const COOKIE_MAX_AGE = 31536000; // one year

// A cookie name is a token, but escape anyway: this builds a regex, and a
// name is the kind of constant that gets edited without anyone thinking
// about the regex it feeds.
function escapeForRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// The raw, still-encoded value of one cookie, or null when it isn't set.
// Decoding is the caller's job, since only the caller knows the payload.
function readCookie(cookieString, name) {
  const match = String(cookieString || '').match(
    new RegExp(`(?:^|; )${escapeForRegExp(name)}=([^;]*)`)
  );
  return match ? match[1] : null;
}

// A string to assign to `document.cookie`.
//
// `secure` is a parameter, not a constant, because a Secure cookie is
// silently DROPPED over plain http - which made saved state appear to write
// and then vanish on reload when testing against a dev VM by IP. Production
// is https, so callers pass their own protocol and get the flag there.
function cookieAssignment(name, value, { secure = true, maxAge = COOKIE_MAX_AGE } = {}) {
  const base = `${name}=${value}; max-age=${maxAge}; path=/; SameSite=Lax`;
  return secure ? `${base}; Secure` : base;
}

const CameraCookies = { COOKIE_MAX_AGE, readCookie, cookieAssignment };

/* eslint-disable no-undef */
if (typeof module === 'object' && module.exports) {
  module.exports = CameraCookies;
}
if (typeof window !== 'undefined') {
  window.CameraCookies = CameraCookies;
}
