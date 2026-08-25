// An isosceles-triangle SVG icon used as a MapLibre `symbol` layer image,
// rotated per camera via `icon-rotate`/direction_deg. Rotating a single
// pre-rendered image on the GPU is far cheaper than computing a per-camera
// field-of-view cone polygon on the main thread, which is what made the
// first version of this page slow with thousands of cameras.
//
// Orientation: the triangle's BASE (its wide end) faces the direction the
// camera looks, and the APEX points back behind it - so the icon widens out
// the way the camera's field of view does. At `icon-rotate: 0` (a camera
// facing north) the base is at the top of the glyph and the apex at the
// bottom, i.e. the apex points south. MapLibre's icon-rotate is clockwise
// from up, matching compass bearings, so `direction_deg` maps straight onto
// it with no conversion.

const ICON_SIZE = 28;

function cameraIconSvg(color) {
  // viewBox is ICON_SIZE square; apex at bottom-center, base spanning the
  // top edge. Drawn slightly inset so the white stroke isn't clipped.
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${ICON_SIZE}" height="${ICON_SIZE}" ` +
    `viewBox="0 0 ${ICON_SIZE} ${ICON_SIZE}">` +
    `<path d="M3 4 L25 4 L14 25 Z" fill="${color}" stroke="#ffffff" stroke-width="2" ` +
    `stroke-linejoin="round"/>` +
    `</svg>`
  );
}

function cameraIconDataUri(color = '#e63946') {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(cameraIconSvg(color))}`;
}

function cameraIconLayer(sourceId, imageId) {
  return {
    id: 'camera-pins',
    type: 'symbol',
    source: sourceId,
    // Exclude cluster points, and exclude saved "memory" locations - those
    // share the pins table with cameras but are drawn as targets from their
    // own source (see targetIcon.js memoryLayer).
    filter: [
      'all',
      ['!', ['has', 'point_count']],
      ['!=', ['get', 'source'], 'memory'],
    ],
    layout: {
      'icon-image': imageId,
      // Cameras with no known direction render unrotated (base north); the
      // popup/tooltip says the direction is unknown so the icon isn't
      // mistaken for a real northward bearing.
      'icon-rotate': ['coalesce', ['get', 'direction_deg'], 0],
      'icon-rotation-alignment': 'map',
      'icon-allow-overlap': true,
      'icon-size': ['interpolate', ['linear'], ['zoom'], 10, 0.6, 16, 1],
    },
  };
}

const CameraIcon = { cameraIconSvg, cameraIconDataUri, cameraIconLayer, ICON_SIZE };

/* eslint-disable no-undef */
if (typeof module === 'object' && module.exports) {
  module.exports = CameraIcon;
}
if (typeof window !== 'undefined') {
  window.CameraIcon = CameraIcon;
}
