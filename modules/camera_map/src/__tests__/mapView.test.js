const {
  parseMapViewFromQuery,
  buildMapViewQuery,
  buildMapViewUrl,
  VIEW_COOKIE,
  readViewCookie,
  viewCookieAssignment,
} = require('../mapView');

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

// "Last viewed location" persistence - distinct from a saved memory (see
// memory.js's own MEMORY_COOKIE), this is just the map's own last center/
// zoom, so a visitor returning to the bare base URL picks up roughly where
// they left off. Only the cookie's name and its payload codec are this
// module's own; the jar and the attributes come from cookies.js, and are
// asserted once in cookies.test.js rather than again per cookie here.
const cookieValue = (assignment) => assignment.split(';')[0].split('=')[1];

describe('viewCookieAssignment / readViewCookie', () => {
  test('round-trips a view through the cookie', () => {
    const assignment = viewCookieAssignment({ lng: -117.08684, lat: 32.75364, zoom: 12.05 });
    const cookieString = `other=1; ${VIEW_COOKIE}=${cookieValue(assignment)}; another=2`;
    expect(readViewCookie(cookieString)).toEqual({ center: [-117.08684, 32.75364], zoom: 12.05 });
  });

  test('rounds to the same precision buildMapViewQuery uses', () => {
    const assignment = viewCookieAssignment({ lng: -117.08684321, lat: 32.75364987, zoom: 12.049 });
    expect(readViewCookie(`${VIEW_COOKIE}=${cookieValue(assignment)}`)).toEqual({
      center: [-117.08684, 32.75365],
      zoom: 12.05,
    });
  });

  test('readViewCookie returns null when the cookie is absent', () => {
    expect(readViewCookie('other=1; another=2')).toBeNull();
    expect(readViewCookie('')).toBeNull();
  });

  test('readViewCookie returns null for a malformed value rather than throwing', () => {
    expect(readViewCookie(`${VIEW_COOKIE}=not-three-numbers`)).toBeNull();
    expect(readViewCookie(`${VIEW_COOKIE}=1,2`)).toBeNull();
    expect(readViewCookie(`${VIEW_COOKIE}=abc,def,ghi`)).toBeNull();
  });

  test('readViewCookie returns null for out-of-range values rather than passing them through', () => {
    expect(readViewCookie(`${VIEW_COOKIE}=200,-95,99`)).toBeNull();
  });

  // The attribute policy itself is cookies.test.js's; all this needs to know
  // is that the view cookie goes through it and passes its options along.
  test('writes under its own name, through the shared cookie policy', () => {
    const view = { lng: -117.08684, lat: 32.75364, zoom: 12.05 };
    expect(viewCookieAssignment(view).startsWith(`${VIEW_COOKIE}=`)).toBe(true);
    expect(viewCookieAssignment(view)).toContain('Secure');
    expect(viewCookieAssignment(view, { secure: false })).not.toContain('Secure');
  });
});
