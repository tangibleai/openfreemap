// The vector style used to render the map at map.totalgood.org itself (see
// ansible/templates/index.html.j2) - hand-written against this server's own
// self-hosted /planet tiles and /fonts, instead of fetching the full
// "positron" style + its sprite sheet from the third-party
// tiles.openfreemap.org. That is most of this page's load-speed win: one
// origin, a smaller style payload, and no sprite fetch at all (nothing here
// draws icons from a sprite - the camera and target glyphs are SVG data URIs
// registered with map.addImage).
//
// The tile source is the OpenMapTiles schema; `/planet`'s TileJSON lists the
// layers this file reads: landcover, landuse, park, water, waterway,
// building, transportation, transportation_name, boundary, place, poi,
// water_name. Tiles stop at z14 and are overzoomed above that, which is why
// the minzooms below never exceed 14.

const PUBLIC_STYLE_URL = 'https://tiles.openfreemap.org/styles/positron'

// Font stacks the /fonts endpoint actually serves. "Noto Sans Medium" is
// NOT among them (404), so labels that want emphasis use Bold.
const STYLE_FONT = ['Noto Sans Regular']
const STYLE_FONT_BOLD = ['Noto Sans Bold']

// The tiles carry a `name` plus a normalized `name_en` (OpenMapTiles fills
// that with name:en where it exists and the local name otherwise), so this is
// the whole of "label in English, fall back to local". Verified against a
// real tile - `name:en` is present on `place` but NOT on most other layers,
// which is why it is not what we read.
const LABEL_NAME = ['coalesce', ['get', 'name_en'], ['get', 'name']]

const STYLE_COLORS = {
  background: '#f4f6f8',
  landcover: '#e4ecd8',
  wood: '#d5e5c8',
  sand: '#f2ead4',
  ice: '#e8eef3',
  landuse: '#ecedee',
  park: '#cfe8c8',
  water: '#a7cbe8',
  waterway: '#9ec6e4',
  building: '#dfe3e8',
  buildingOutline: '#ced4db',
  // Roads are drawn white-on-grey (a casing line under a fill line), which
  // is what makes a street legible at a glance without color-coding it.
  roadCasing: '#d5d9de',
  roadFill: '#ffffff',
  roadMinorFill: '#fbfcfd',
  motorwayCasing: '#e2c391',
  motorwayFill: '#fcefd4',
  rail: '#c6cbd2',
  boundary: '#b9a7c9',
  text: '#3a3f47',
  textMuted: '#6b7280',
  waterText: '#3f6f96',
  // Coincidentally the same value as maplibre-box.css's `--halo`, and
  // deliberately a separate constant: basemap cartography and component
  // chrome are independent palettes that happen to agree here.
  halo: '#f8fafb',
}

// Road classes grouped by how wide they should be drawn. `transportation`
// carries every class in one layer, so each road layer is one filter over it.
const MOTORWAY_CLASSES = ['motorway', 'trunk']
const MAJOR_CLASSES = ['primary', 'secondary']
const MINOR_CLASSES = ['tertiary', 'minor', 'service', 'busway', 'bus_guideway']
const PATH_CLASSES = ['path', 'track']

const roadClassFilter = (classes) => ['match', ['get', 'class'], classes, true, false]

// Line width as an exponential ramp: doubling roughly every two zoom levels
// keeps a street the same apparent thickness as the map scales.
const lineWidthRamp = (stops) => ['interpolate', ['exponential', 1.4], ['zoom'], ...stops.flat()]

function roadLayerPair(id, { filter, minzoom, casing, fill, widths }) {
  return [
    {
      id: `${id}-casing`,
      type: 'line',
      source: 'ofm',
      'source-layer': 'transportation',
      filter,
      minzoom,
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': casing,
        'line-width': lineWidthRamp(widths.map(([z, w]) => [z, w + 1.6])),
      },
    },
    {
      id,
      type: 'line',
      source: 'ofm',
      'source-layer': 'transportation',
      filter,
      minzoom,
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': fill, 'line-width': lineWidthRamp(widths) },
    },
  ]
}

function selfHostedStyle(domain) {
  return {
    version: 8,
    glyphs: `https://${domain}/fonts/{fontstack}/{range}.pbf`,
    sources: {
      ofm: { type: 'vector', url: `https://${domain}/planet` },
    },
    // Order is paint order: ground cover, then water, then buildings, then
    // roads (casings under fills, minor under major), then every label on
    // top so nothing ever paints over a name.
    layers: [
      {
        id: 'background',
        type: 'background',
        paint: { 'background-color': STYLE_COLORS.background },
      },
      {
        id: 'landcover',
        type: 'fill',
        source: 'ofm',
        'source-layer': 'landcover',
        paint: {
          // `class` is grass / wood / farmland / sand / ice / wetland.
          'fill-color': [
            'match',
            ['get', 'class'],
            ['wood', 'forest'],
            STYLE_COLORS.wood,
            ['sand', 'rock'],
            STYLE_COLORS.sand,
            ['ice', 'glacier'],
            STYLE_COLORS.ice,
            STYLE_COLORS.landcover,
          ],
          'fill-opacity': 0.6,
        },
      },
      {
        id: 'landuse',
        type: 'fill',
        source: 'ofm',
        'source-layer': 'landuse',
        minzoom: 9,
        paint: { 'fill-color': STYLE_COLORS.landuse, 'fill-opacity': 0.7 },
      },
      {
        id: 'park',
        type: 'fill',
        source: 'ofm',
        'source-layer': 'park',
        paint: { 'fill-color': STYLE_COLORS.park, 'fill-opacity': 0.6 },
      },
      {
        id: 'water',
        type: 'fill',
        source: 'ofm',
        'source-layer': 'water',
        paint: { 'fill-color': STYLE_COLORS.water },
      },
      {
        id: 'waterway',
        type: 'line',
        source: 'ofm',
        'source-layer': 'waterway',
        minzoom: 9,
        paint: {
          'line-color': STYLE_COLORS.waterway,
          'line-width': lineWidthRamp([
            [9, 0.6],
            [14, 1.8],
            [18, 3],
          ]),
        },
      },
      {
        id: 'building',
        type: 'fill',
        source: 'ofm',
        'source-layer': 'building',
        minzoom: 13,
        paint: {
          'fill-color': STYLE_COLORS.building,
          'fill-outline-color': STYLE_COLORS.buildingOutline,
        },
      },

      // Rail sits under the roads: a level crossing should read as the road
      // continuing over the track.
      {
        id: 'rail',
        type: 'line',
        source: 'ofm',
        'source-layer': 'transportation',
        minzoom: 11,
        filter: roadClassFilter(['rail', 'transit']),
        paint: {
          'line-color': STYLE_COLORS.rail,
          'line-width': lineWidthRamp([
            [11, 0.6],
            [16, 1.6],
          ]),
          'line-dasharray': [3, 2],
        },
      },

      ...roadLayerPair('road-path', {
        filter: roadClassFilter(PATH_CLASSES),
        minzoom: 14,
        casing: STYLE_COLORS.roadCasing,
        fill: STYLE_COLORS.roadMinorFill,
        widths: [
          [14, 0.4],
          [18, 1.6],
        ],
      }),
      ...roadLayerPair('road-minor', {
        filter: roadClassFilter(MINOR_CLASSES),
        minzoom: 12,
        casing: STYLE_COLORS.roadCasing,
        fill: STYLE_COLORS.roadMinorFill,
        widths: [
          [12, 0.5],
          [14, 1.4],
          [16, 4],
          [18, 12],
        ],
      }),
      ...roadLayerPair('road-major', {
        filter: roadClassFilter(MAJOR_CLASSES),
        minzoom: 8,
        casing: STYLE_COLORS.roadCasing,
        fill: STYLE_COLORS.roadFill,
        widths: [
          [8, 0.6],
          [12, 1.6],
          [16, 6],
          [18, 16],
        ],
      }),
      ...roadLayerPair('road-motorway', {
        filter: roadClassFilter(MOTORWAY_CLASSES),
        minzoom: 5,
        casing: STYLE_COLORS.motorwayCasing,
        fill: STYLE_COLORS.motorwayFill,
        widths: [
          [5, 0.6],
          [10, 2],
          [16, 8],
          [18, 20],
        ],
      }),

      // Only down to municipal level, and thinner the more local it is -
      // drawing every admin_level at one width turned dense areas into a
      // purple mesh.
      {
        id: 'boundary',
        type: 'line',
        source: 'ofm',
        'source-layer': 'boundary',
        filter: ['<=', ['get', 'admin_level'], 8],
        paint: {
          'line-color': STYLE_COLORS.boundary,
          'line-dasharray': [2, 2],
          'line-width': ['step', ['get', 'admin_level'], 1.4, 4, 1, 6, 0.7],
        },
      },

      // --- labels --------------------------------------------------------
      // Street names, drawn along the road rather than at a point. This is
      // the layer whose absence made the map read as an unlabelled diagram:
      // `transportation_name` is a separate source-layer from
      // `transportation`, so drawing roads does not draw their names.
      {
        id: 'road-labels',
        type: 'symbol',
        source: 'ofm',
        'source-layer': 'transportation_name',
        minzoom: 13,
        // `transportation_name` also carries unnamed motorway-junction rows
        // (ref only, no name); excluding them keeps those out of the label
        // collision budget entirely.
        filter: ['any', ['has', 'name'], ['has', 'ref']],
        layout: {
          // Falls through to the route number, so an interstate reads as "5"
          // rather than going unlabelled.
          'text-field': [...LABEL_NAME, ['get', 'ref']],
          'text-font': STYLE_FONT,
          'text-size': ['interpolate', ['linear'], ['zoom'], 13, 10, 18, 13],
          'symbol-placement': 'line',
          'text-rotation-alignment': 'map',
          'text-padding': 4,
          'symbol-spacing': 300,
        },
        paint: {
          'text-color': STYLE_COLORS.textMuted,
          'text-halo-color': STYLE_COLORS.halo,
          'text-halo-width': 1.4,
        },
      },
      {
        id: 'water-labels',
        type: 'symbol',
        source: 'ofm',
        'source-layer': 'water_name',
        minzoom: 9,
        layout: {
          'text-field': LABEL_NAME,
          'text-font': STYLE_FONT,
          'text-size': 11,
          'text-max-width': 8,
        },
        paint: {
          'text-color': STYLE_COLORS.waterText,
          'text-halo-color': STYLE_COLORS.water,
          'text-halo-width': 1,
        },
      },
      // Named points of interest - shops, schools, parks, transit stops. Held
      // back to z15 so the busy zooms stay readable; no icon, because that
      // would mean a sprite sheet.
      {
        id: 'poi-labels',
        type: 'symbol',
        source: 'ofm',
        'source-layer': 'poi',
        minzoom: 15,
        filter: ['all', ['has', 'name'], ['<=', ['get', 'rank'], 20]],
        layout: {
          'text-field': LABEL_NAME,
          'text-font': STYLE_FONT,
          'text-size': 11,
          'text-max-width': 9,
          'text-anchor': 'top',
          'text-offset': [0, 0.4],
          'text-padding': 3,
        },
        paint: {
          'text-color': STYLE_COLORS.textMuted,
          'text-halo-color': STYLE_COLORS.halo,
          'text-halo-width': 1.2,
        },
      },
      // Place names last: a city label outranks everything under it, so it
      // wins MapLibre's collision detection against the labels above.
      {
        id: 'place-labels',
        type: 'symbol',
        source: 'ofm',
        'source-layer': 'place',
        layout: {
          'text-field': LABEL_NAME,
          'text-font': STYLE_FONT_BOLD,
          'text-max-width': 8,
          // Bigger for a city than for a neighbourhood, and bigger as you
          // zoom in - a flat 12px made every place look equally important.
          'text-size': [
            'interpolate',
            ['linear'],
            ['zoom'],
            4,
            ['match', ['get', 'class'], ['country'], 12, ['state'], 10, 9],
            10,
            ['match', ['get', 'class'], ['city'], 16, ['town'], 13, 11],
            16,
            ['match', ['get', 'class'], ['city'], 20, ['town'], 16, 13],
          ],
        },
        paint: {
          'text-color': STYLE_COLORS.text,
          'text-halo-color': STYLE_COLORS.halo,
          'text-halo-width': 1.4,
        },
      },
    ],
  }
}

// Options passed to `new maplibregl.Map(...)` controlling how the map
// responds to the user. Spread this into the constructor options, then also
// call `map.touchZoomRotate.disableRotation()` and
// `map.keyboard.disableRotation()` after construction (those aren't
// constructor options).
const MAP_INTERACTION_OPTIONS = {
  // Flat, north-up, orthonormal projection - no 3D tilt, no rotation -
  // matching map.totalgood.org's own homepage map.
  pitch: 0,
  maxPitch: 0,
  dragRotate: false,
  touchPitch: false,
  pitchWithRotate: false,

  // The map sits inside a taller-than-viewport scrolling page, so a plain
  // wheel/two-finger swipe must scroll the PAGE rather than being swallowed
  // as a map zoom. cooperativeGestures reserves zooming for ctrl/cmd+scroll
  // (and two-finger drag on touch), which is what website/public/scripts/
  // map.js already does for the same reason.
  cooperativeGestures: true,
}

const CameraBaseStyle = { PUBLIC_STYLE_URL, selfHostedStyle, MAP_INTERACTION_OPTIONS }

/* eslint-disable no-undef */
if (typeof module === 'object' && module.exports) {
  module.exports = CameraBaseStyle
}
if (typeof window !== 'undefined') {
  window.CameraBaseStyle = CameraBaseStyle
}
