// Pure helpers for reading/writing the map's view (center + zoom) as URL
// query params, e.g. ?lng=-117.08684&lat=32.75364&zoom=12.05 - similar to
// how Google Maps encodes view state in its URL. Kept DOM-free (takes a
// query string in, returns a query string out) so it's unit-testable
// without a browser; index.html wires it to window.location/history.

function parseMapViewFromQuery(search, defaults) {
  const params = new URLSearchParams(search || '');
  const lng = Number.parseFloat(params.get('lng'));
  const lat = Number.parseFloat(params.get('lat'));
  const zoom = Number.parseFloat(params.get('zoom'));

  const validLng = Number.isFinite(lng) && lng >= -180 && lng <= 180;
  const validLat = Number.isFinite(lat) && lat >= -90 && lat <= 90;
  const validZoom = Number.isFinite(zoom) && zoom >= 0 && zoom <= 24;

  return {
    center: [validLng ? lng : defaults.center[0], validLat ? lat : defaults.center[1]],
    zoom: validZoom ? zoom : defaults.zoom,
  };
}

// Round to a precision that keeps URLs short but still locates a specific
// building (5 decimals ~= 1m for lat/lng; 2 decimals is plenty for zoom).
function round(value, decimals) {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function buildMapViewQuery({ lng, lat, zoom }) {
  const params = new URLSearchParams();
  params.set('lng', round(lng, 5));
  params.set('lat', round(lat, 5));
  params.set('zoom', round(zoom, 2));
  return params.toString();
}

// A full link to a specific view - what a saved memory exposes as a real
// hyperlink so it can be clicked, right-click-copied, or shared.
function buildMapViewUrl(baseUrl, view) {
  return `${baseUrl}?${buildMapViewQuery(view)}`;
}

const CameraMapView = { parseMapViewFromQuery, buildMapViewQuery, buildMapViewUrl };

/* eslint-disable no-undef */
if (typeof module === 'object' && module.exports) {
  module.exports = CameraMapView;
}
if (typeof window !== 'undefined') {
  window.CameraMapView = CameraMapView;
}
