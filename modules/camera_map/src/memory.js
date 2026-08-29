// Saved map locations ("memories"): pure logic for the cookie that records
// which memories belong to THIS browser, and for the slot/tag conventions
// shared with the backend (see camera_db/schemas.py MemoryCreate).
//
// Memory pins live in the same shared table as cameras and are tagged
// `memory` + `memory{1-10}`. Those tags are not unique - many people
// independently save their own "memory1" - so the tags alone can't say who
// owns what. Ownership is recorded ONLY as the id list in this cookie, which
// is why a memory is visible just to the browser that created it.

// Slots are numbered from 1, not 0: the number is user-facing (it is drawn
// beside the pin and named in the toast), and "memory1" is what a person
// expects their first saved location to be called. Kept in step with
// camera_db/schemas.py's MIN_MEMORY_SLOT/MAX_MEMORY_SLOT.
const FIRST_MEMORY_SLOT = 1
const MAX_MEMORY_SLOTS = 10
const LAST_MEMORY_SLOT = FIRST_MEMORY_SLOT + MAX_MEMORY_SLOTS - 1

// Slots used to be numbered 0-9, so a browser whose cookie predates the
// renumbering can still be holding a pin tagged `memory0`. Nothing creates
// one any more (camera_db rejects slot 0 outright), but it is still read
// back, so such a pin labels itself "0" instead of "?" and still counts as
// occupied. Dropping it from the range instead would have handed slot 1 out
// twice to the same browser.
const LEGACY_MEMORY_SLOT = 0
const MEMORY_SOURCE = 'memory'
const MEMORY_COOKIE = 'ofm_camera_memories'
const COOKIE_MAX_AGE = 31536000 // one year

function memorySlotTag(slot) {
  return `memory${slot}`
}

// MapLibre flattens feature properties to scalars, so an object-valued
// property like `tags` comes back out of a rendered feature as a JSON
// *string* rather than the object the API returned. Everything that reads
// tags goes through here, so the same helpers work on an API record and on a
// clicked map feature alike - without it, a memory popup could only ever
// report its slot as "?".
function parseTags(tags) {
  if (typeof tags === 'string') {
    try {
      const parsed = JSON.parse(tags)
      return parsed && typeof parsed === 'object' ? parsed : {}
    } catch {
      return {}
    }
  }
  return tags && typeof tags === 'object' ? tags : {}
}

// The slot a memory pin occupies, read back from its tags. Returns null for
// a pin that isn't a memory or has no slot tag.
function memorySlotFromTags(rawTags = {}) {
  const tags = parseTags(rawTags)
  for (let slot = LEGACY_MEMORY_SLOT; slot <= LAST_MEMORY_SLOT; slot++) {
    if (tags[memorySlotTag(slot)] != null) return slot
  }
  return null
}

// Lowest slot 1-10 not already taken by this browser's memories, or null
// when all ten are used (the UI then asks the user to free one first).
function nextFreeSlot(usedSlots) {
  const used = new Set(usedSlots)
  for (let slot = FIRST_MEMORY_SLOT; slot <= LAST_MEMORY_SLOT; slot++) {
    if (!used.has(slot)) return slot
  }
  return null
}

// Cookie payload is just a JSON array of pin ids. Anything unparseable is
// treated as "no memories" rather than throwing - a corrupt cookie should
// degrade to an empty list, not break the whole map.
function parseMemoryCookie(raw) {
  if (!raw) return []
  try {
    const parsed = JSON.parse(decodeURIComponent(raw))
    if (!Array.isArray(parsed)) return []
    return parsed.filter((id) => typeof id === 'string' && id.length > 0)
  } catch {
    return []
  }
}

function serializeMemoryCookie(ids) {
  return encodeURIComponent(JSON.stringify(ids.slice(0, MAX_MEMORY_SLOTS)))
}

function readMemoryCookie(cookieString = '') {
  const match = cookieString.match(new RegExp(`(?:^|; )${MEMORY_COOKIE}=([^;]*)`))
  return parseMemoryCookie(match ? match[1] : null)
}

// `Secure` is conditional because a Secure cookie is silently DROPPED over
// plain http - which would make memories appear to save and then vanish on
// reload when testing against a dev VM by IP. Production is https, so the
// flag is on there; the caller passes its own protocol.
function memoryCookieAssignment(ids, { secure = true } = {}) {
  const base = `${MEMORY_COOKIE}=${serializeMemoryCookie(ids)}; max-age=${COOKIE_MAX_AGE}; path=/; SameSite=Lax`
  return secure ? `${base}; Secure` : base
}

// Two map centers count as "the same place" when they agree to ~1e-5 deg
// (about a meter) - enough to recognize that the current view is sitting on
// a saved memory without demanding exact float equality.
function sameLocation(a, b, epsilon = 1e-5) {
  if (!a || !b) return false
  return Math.abs(a.lng - b.lng) < epsilon && Math.abs(a.lat - b.lat) < epsilon
}

// The memory (if any) saved at the current map center.
function memoryAtLocation(memories, center, epsilon) {
  return memories.find((m) => sameLocation({ lng: m.lon, lat: m.lat }, center, epsilon)) || null
}

// Reposition one memory, returning a new list. Only the coordinates change:
// the tags (which carry the saved zoom) and every other field are preserved,
// so dragging a memory to a new spot keeps the zoom it was saved at.
function moveMemory(memories, id, { lng, lat }) {
  return memories.map((m) => (m.id === id ? { ...m, lon: lng, lat } : m))
}

// The view a memory restores: its own coordinates at the zoom it was saved
// with. `zoom` may arrive already flattened onto the feature properties (as
// MapLibre does) or still nested in tags; older memories have neither, so a
// caller-supplied fallback stands in.
function memoryView(memoryLike, fallbackZoom) {
  const raw = memoryLike.zoom ?? parseTags(memoryLike.tags).zoom
  const zoom = Number(raw)
  return {
    lng: Number(memoryLike.lon),
    lat: Number(memoryLike.lat),
    zoom: Number.isFinite(zoom) ? zoom : fallbackZoom,
  }
}

// A shareable link to that view. Kept here rather than in mapView.js because
// it is the memory-shaped input that needs decoding first.
function memoryUrl(baseUrl, memoryLike, fallbackZoom) {
  const view = memoryView(memoryLike, fallbackZoom)
  const params = new URLSearchParams()
  params.set('lng', Math.round(view.lng * 1e5) / 1e5)
  params.set('lat', Math.round(view.lat * 1e5) / 1e5)
  params.set('zoom', Math.round(view.zoom * 100) / 100)
  return `${baseUrl}?${params.toString()}`
}

const CameraMemory = {
  FIRST_MEMORY_SLOT,
  LAST_MEMORY_SLOT,
  MAX_MEMORY_SLOTS,
  MEMORY_SOURCE,
  MEMORY_COOKIE,
  parseTags,
  memorySlotTag,
  memorySlotFromTags,
  nextFreeSlot,
  parseMemoryCookie,
  serializeMemoryCookie,
  readMemoryCookie,
  memoryCookieAssignment,
  sameLocation,
  memoryAtLocation,
  moveMemory,
  memoryView,
  memoryUrl,
}

/* eslint-disable no-undef */
if (typeof module === 'object' && module.exports) {
  module.exports = CameraMemory
}
if (typeof window !== 'undefined') {
  window.CameraMemory = CameraMemory
}
