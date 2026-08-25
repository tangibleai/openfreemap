// The lightweight vector style used to render the map at map.totalgood.org
// itself (see ansible/templates/index.html.j2) - a handful of hand-picked
// layers against this server's own self-hosted /planet tiles and /fonts,
// instead of fetching the full multi-layer "positron" style + its sprite
// sheet from the third-party tiles.openfreemap.org. Reusing it here is most
// of this page's load-speed win: one origin, a much smaller style payload,
// no sprite fetch at all (nothing on this page uses icons from a sprite).

const PUBLIC_STYLE_URL = 'https://tiles.openfreemap.org/styles/positron';

function selfHostedStyle(domain) {
  return {
    version: 8,
    glyphs: `https://${domain}/fonts/{fontstack}/{range}.pbf`,
    sources: {
      ofm: { type: 'vector', url: `https://${domain}/planet` },
    },
    layers: [
      { id: 'background', type: 'background', paint: { 'background-color': '#f4f6f8' } },
      {
        id: 'landcover', type: 'fill', source: 'ofm', 'source-layer': 'landcover',
        paint: { 'fill-color': '#e4ecd8', 'fill-opacity': 0.6 },
      },
      {
        id: 'park', type: 'fill', source: 'ofm', 'source-layer': 'park',
        paint: { 'fill-color': '#cfe8c8', 'fill-opacity': 0.6 },
      },
      { id: 'water', type: 'fill', source: 'ofm', 'source-layer': 'water', paint: { 'fill-color': '#a7cbe8' } },
      {
        id: 'building', type: 'fill', source: 'ofm', 'source-layer': 'building', minzoom: 13,
        paint: { 'fill-color': '#d8dce1' },
      },
      {
        id: 'roads', type: 'line', source: 'ofm', 'source-layer': 'transportation',
        paint: {
          'line-color': '#c9ccd1',
          'line-width': ['interpolate', ['linear'], ['zoom'], 8, 0.5, 16, 3],
        },
      },
      {
        id: 'boundary', type: 'line', source: 'ofm', 'source-layer': 'boundary',
        paint: { 'line-color': '#b9a7c9', 'line-dasharray': [2, 2] },
      },
      {
        id: 'place-labels', type: 'symbol', source: 'ofm', 'source-layer': 'place',
        layout: { 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Regular'], 'text-size': 12 },
        paint: { 'text-color': '#3a3f47', 'text-halo-color': '#f4f6f8', 'text-halo-width': 1.2 },
      },
    ],
  };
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
};

const CameraBaseStyle = { PUBLIC_STYLE_URL, selfHostedStyle, MAP_INTERACTION_OPTIONS };

/* eslint-disable no-undef */
if (typeof module === 'object' && module.exports) {
  module.exports = CameraBaseStyle;
}
if (typeof window !== 'undefined') {
  window.CameraBaseStyle = CameraBaseStyle;
}
