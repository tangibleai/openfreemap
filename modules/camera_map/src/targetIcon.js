// The concentric-circle "target" reticle, used in three places that must all
// look like the same object:
//   1. fixed at the map's center, marking the lng/lat in the URL
//   2. as the toggle button in the middle of the nav cluster (greyed until
//      the current center has been saved)
//   3. as the map icon for saved memory locations
//
// Colors are passed in rather than hardcoded so callers can pull them from
// the page's theme custom properties and the three uses stay in sync.

const TARGET_SIZE = 26;

// A translucent filled disc inside a thin opaque ring. `fill` gets the
// transparency (the caller passes an rgba/alpha color); `ring` stays opaque
// so the outline reads clearly against both light and dark map tiles.
function targetSvg({ fill, ring, size = TARGET_SIZE, ringWidth = 1.5 }) {
  const c = size / 2;
  const outer = c - ringWidth; // keep the stroke inside the viewBox
  const inner = outer * 0.55;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" ` +
    `viewBox="0 0 ${size} ${size}">` +
    `<circle cx="${c}" cy="${c}" r="${inner}" fill="${fill}"/>` +
    `<circle cx="${c}" cy="${c}" r="${outer}" fill="none" stroke="${ring}" ` +
    `stroke-width="${ringWidth}"/>` +
    `</svg>`
  );
}

function targetDataUri(options) {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(targetSvg(options))}`;
}

// MapLibre symbol layer drawing saved memories as targets instead of the
// camera triangle. Memories come from their own GeoJSON source, so no filter
// on `source` is needed here.
//
// Colors are required, for the same reason the SVG's are: the slot number
// beside the pin has to match the pin it labels, and the caller is the only
// one holding the resolved theme. Defaults here would be a fourth copy of
// the palette that nothing exercises and so nothing keeps current.
// `text-halo-width` without a `text-halo-color` is silently no halo at all,
// which left the number unreadable wherever the tiles underneath were busy.
function memoryLayer(sourceId, imageId, { text, halo }) {
  return {
    id: 'memory-pins',
    type: 'symbol',
    source: sourceId,
    layout: {
      'icon-image': imageId,
      'icon-allow-overlap': true,
      'icon-size': ['interpolate', ['linear'], ['zoom'], 10, 0.8, 16, 1.2],
      // Slot number beside the target, so a user with several memories can
      // tell them apart at a glance.
      'text-field': ['coalesce', ['get', 'slot_label'], ''],
      'text-font': ['Noto Sans Bold'],
      'text-size': 12,
      'text-offset': [0.9, 0],
      'text-anchor': 'left',
      'text-allow-overlap': true,
    },
    paint: {
      'text-color': text,
      'text-halo-color': halo,
      'text-halo-width': 1.5,
    },
  };
}

const CameraTarget = { TARGET_SIZE, targetSvg, targetDataUri, memoryLayer };

/* eslint-disable no-undef */
if (typeof module === 'object' && module.exports) {
  module.exports = CameraTarget;
}
if (typeof window !== 'undefined') {
  window.CameraTarget = CameraTarget;
}
