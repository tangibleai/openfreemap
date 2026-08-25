const { parseMapViewFromQuery, buildMapViewQuery, buildMapViewUrl } = require('../mapView');

const DEFAULTS = { center: [-118.2437, 34.0522], zoom: 9 };

describe('parseMapViewFromQuery', () => {
  test('parses lng/lat/zoom from the query string', () => {
    const view = parseMapViewFromQuery('?lng=-117.08684&lat=32.75364&zoom=12.05', DEFAULTS);
    expect(view.center).toEqual([-117.08684, 32.75364]);
    expect(view.zoom).toBe(12.05);
  });

  test('falls back to defaults when params are missing', () => {
    expect(parseMapViewFromQuery('', DEFAULTS)).toEqual(DEFAULTS);
    expect(parseMapViewFromQuery('?foo=bar', DEFAULTS)).toEqual(DEFAULTS);
  });

  test('falls back per-field when only some params are present', () => {
    const view = parseMapViewFromQuery('?zoom=15', DEFAULTS);
    expect(view.center).toEqual(DEFAULTS.center);
    expect(view.zoom).toBe(15);
  });

  test('falls back on non-numeric values', () => {
    expect(parseMapViewFromQuery('?lng=abc&lat=xyz&zoom=nope', DEFAULTS)).toEqual(DEFAULTS);
  });

  test('falls back on out-of-range values rather than passing them through', () => {
    const view = parseMapViewFromQuery('?lng=200&lat=-95&zoom=99', DEFAULTS);
    expect(view.center).toEqual(DEFAULTS.center);
    expect(view.zoom).toBe(DEFAULTS.zoom);
  });

  test('accepts boundary values', () => {
    const view = parseMapViewFromQuery('?lng=-180&lat=90&zoom=0', DEFAULTS);
    expect(view.center).toEqual([-180, 90]);
    expect(view.zoom).toBe(0);
  });
});

describe('buildMapViewQuery', () => {
  test('builds a query string with lng/lat/zoom', () => {
    const qs = buildMapViewQuery({ lng: -117.08684321, lat: 32.75364987, zoom: 12.049 });
    const params = new URLSearchParams(qs);
    expect(params.get('lng')).toBe('-117.08684');
    expect(params.get('lat')).toBe('32.75365');
    expect(params.get('zoom')).toBe('12.05');
  });

  test('round-trips through parseMapViewFromQuery', () => {
    const original = { lng: -117.08684, lat: 32.75364, zoom: 12.05 };
    const qs = buildMapViewQuery(original);
    const parsed = parseMapViewFromQuery(`?${qs}`, DEFAULTS);
    expect(parsed.center).toEqual([original.lng, original.lat]);
    expect(parsed.zoom).toBe(original.zoom);
  });
});

describe('buildMapViewUrl', () => {
  test('appends the view params to the given base URL', () => {
    const url = buildMapViewUrl('https://map.totalgood.org/cameras/', {
      lng: -117.08684,
      lat: 32.75364,
      zoom: 12.05,
    });
    expect(url).toBe(
      'https://map.totalgood.org/cameras/?lng=-117.08684&lat=32.75364&zoom=12.05'
    );
  });

  test('the resulting URL parses back to the same view', () => {
    const view = { lng: -117.08684, lat: 32.75364, zoom: 15 };
    const url = buildMapViewUrl('https://example.com/cameras/', view);
    const parsed = parseMapViewFromQuery(new URL(url).search, DEFAULTS);
    expect(parsed.center).toEqual([view.lng, view.lat]);
    expect(parsed.zoom).toBe(view.zoom);
  });
});
