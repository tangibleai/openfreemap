// Pure helpers for reading/writing the map's view (center + zoom) as URL
// query params, e.g. ?lng=-117.08684&lat=32.75364&zoom=12.05 - similar to
// how Google Maps encodes view state in its URL. Kept DOM-free (takes a
// query string in, returns a query string out) so it's unit-testable
// without a browser; index.html wires it to window.location/history.

// The bounds of a view, in one place: the URL parser and the cookie parser
// enforce the same limits and differ only in what they do about a failure
// (per-field fallback for the URL, all-or-nothing for the cookie).
const inRange = (value, min, max) => Number.isFinite(value) && value >= min && value <= max
const validLng = (lng) => inRange(lng, -180, 180)
const validLat = (lat) => inRange(lat, -90, 90)
const validZoom = (zoom) => inRange(zoom, 0, 24)

function parseMapViewFromQuery(search, defaults) {
  const params = new URLSearchParams(search || '')
  const lng = Number.parseFloat(params.get('lng'))
  const lat = Number.parseFloat(params.get('lat'))
  const zoom = Number.parseFloat(params.get('zoom'))

  return {
    center: [validLng(lng) ? lng : defaults.center[0], validLat(lat) ? lat : defaults.center[1]],
    zoom: validZoom(zoom) ? zoom : defaults.zoom,
  }
}

// Round to a precision that keeps URLs short but still locates a specific
// building (5 decimals ~= 1m for lat/lng; 2 decimals is plenty for zoom).
function round(value, decimals) {
  const factor = 10 ** decimals
  return Math.round(value * factor) / factor
}

function buildMapViewQuery({ lng, lat, zoom }) {
  const params = new URLSearchParams()
  params.set('lng', round(lng, 5))
  params.set('lat', round(lat, 5))
  params.set('zoom', round(zoom, 2))
  return params.toString()
}

// A full link to a specific view - what a saved memory exposes as a real
// hyperlink so it can be clicked, right-click-copied, or shared.
function buildMapViewUrl(baseUrl, view) {
  return `${baseUrl}?${buildMapViewQuery(view)}`
}

// "Last viewed location" persistence: a small cookie recording the map's own
// center/zoom (not a saved memory - see memory.js's MEMORY_COOKIE for that,
// a list of memory-pin ids) so a visitor returning to the bare base URL
// (no ?lng=&lat=&zoom=) picks up roughly where they left off instead of
// resetting to the map's hardcoded default view every time. Same
// name/shape conventions as memory.js's own cookie helpers (max-age one
// year, SameSite=Lax, conditional Secure), kept in this file rather than
// memory.js since it's about the *view*, not a saved place.
const VIEW_COOKIE = 'ofm_camera_view'
const VIEW_COOKIE_MAX_AGE = 31536000 // one year

// Payload is a plain "lng,lat,zoom" triple (not JSON - a shorter encoding is
// enough for three numbers and easy to eyeball in devtools). Malformed or
// missing is "no saved view" rather than a throw, the same degrade-to-
// nothing contract parseMemoryCookie gives a corrupt memory cookie.
function parseViewCookie(raw) {
  if (!raw) return null
  const parts = decodeURIComponent(raw).split(',')
  if (parts.length !== 3) return null
  const [lng, lat, zoom] = parts.map(Number.parseFloat)
  if (!validLng(lng) || !validLat(lat) || !validZoom(zoom)) return null
  return { center: [lng, lat], zoom }
}

function serializeViewCookie({ lng, lat, zoom }) {
  return encodeURIComponent(`${round(lng, 5)},${round(lat, 5)},${round(zoom, 2)}`)
}

function readViewCookie(cookieString = '') {
  const match = cookieString.match(new RegExp(`(?:^|; )${VIEW_COOKIE}=([^;]*)`))
  return parseViewCookie(match ? match[1] : null)
}

// Same Secure-is-conditional reasoning as memory.js's memoryCookieAssignment
// - a Secure cookie is silently dropped over plain http, which would make
// the last-viewed view appear to save and then vanish on reload when
// testing against a dev VM by IP.
function viewCookieAssignment({ lng, lat, zoom }, { secure = true } = {}) {
  const base = `${VIEW_COOKIE}=${serializeViewCookie({ lng, lat, zoom })}; max-age=${VIEW_COOKIE_MAX_AGE}; path=/; SameSite=Lax`
  return secure ? `${base}; Secure` : base
}

const CameraMapView = {
  parseMapViewFromQuery,
  buildMapViewQuery,
  buildMapViewUrl,
  VIEW_COOKIE,
  readViewCookie,
  viewCookieAssignment,
}

/* eslint-disable no-undef */
if (typeof module === 'object' && module.exports) {
  module.exports = CameraMapView
}
if (typeof window !== 'undefined') {
  window.CameraMapView = CameraMapView
}
