// Builds the hover-tooltip content for a camera pin. Pure string-building
// with no DOM/MapLibre dependency so it's unit-testable; index.html feeds
// the result into a maplibregl.Popup.

const COMPASS_POINTS = [
  'N',
  'NNE',
  'NE',
  'ENE',
  'E',
  'ESE',
  'SE',
  'SSE',
  'S',
  'SSW',
  'SW',
  'WSW',
  'W',
  'WNW',
  'NW',
  'NNW',
]

// Nearest 16-point compass label for a bearing in degrees. Each sector is
// 360/16 = 22.5 deg wide and centered on its label, so offset by half a
// sector before flooring.
function compassPoint(deg) {
  const normalized = ((deg % 360) + 360) % 360
  const index = Math.floor((normalized + 11.25) / 22.5) % 16
  return COMPASS_POINTS[index]
}

// "137° (SE)", or a clear "unknown" when the OSM data has no direction tag
// (about 13% of the seeded Southern California cameras).
function formatHeading(directionDeg) {
  if (directionDeg == null || Number.isNaN(directionDeg)) return 'unknown'
  const rounded = Math.round(((directionDeg % 360) + 360) % 360)
  return `${rounded}° (${compassPoint(rounded)})`
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

// One row per field, skipping fields the camera doesn't have so unknown
// tags don't show up as empty or "null" rows. `notes` is user-authored and
// `manufacturer`/zone/type come from OSM, so everything is escaped.
function tooltipHTML(props = {}) {
  const rows = [
    ['Facing', formatHeading(props.direction_deg)],
    ['Manufacturer', props.manufacturer],
    ['Type', props.surveillance_type],
    ['Zone', props.surveillance_zone],
    ['Camera', props.camera_type],
    ['Note', props.notes],
  ].filter(([, value]) => value != null && value !== '')

  const body = rows
    .map(([label, value]) => `<div><strong>${label}:</strong> ${escapeHtml(value)}</div>`)
    .join('')

  const osmId = props.osm_id
  const footer =
    osmId != null
      ? `<div class="tooltip-osm"><a href="https://www.openstreetmap.org/node/${encodeURIComponent(osmId)}"` +
        ` target="_blank" rel="noopener">OSM node ${escapeHtml(osmId)}</a></div>`
      : '<div class="tooltip-osm">user-added pin</div>'

  return `<div class="camera-tooltip">${body}${footer}</div>`
}

const CameraTooltip = { compassPoint, formatHeading, tooltipHTML, escapeHtml }

/* eslint-disable no-undef */
if (typeof module === 'object' && module.exports) {
  module.exports = CameraTooltip
}
if (typeof window !== 'undefined') {
  window.CameraTooltip = CameraTooltip
}
