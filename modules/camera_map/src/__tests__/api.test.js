const { createApi, defaultApiBase } = require('../api');

function fakeFetch(handler) {
  const calls = [];
  const impl = async (url, options) => {
    calls.push({ url, options });
    return handler ? handler(url, options) : { ok: true, json: async () => ({}) };
  };
  return { impl, calls };
}

const okJson = (body) => async () => ({ ok: true, json: async () => body });

describe('defaultApiBase', () => {
  test('talks to uvicorn directly in local dev', () => {
    expect(defaultApiBase({ hostname: 'localhost', origin: 'http://localhost:4321' })).toBe(
      'http://localhost:8000'
    );
  });

  test('uses the same-origin nginx proxy path in production', () => {
    expect(
      defaultApiBase({ hostname: 'map.totalgood.org', origin: 'https://map.totalgood.org' })
    ).toBe('https://map.totalgood.org/cameras/api');
  });
});

describe('createApi', () => {
  test('builds the viewport camera URL', async () => {
    const { impl, calls } = fakeFetch(okJson({ type: 'FeatureCollection', features: [] }));
    const api = createApi('http://api', { fetchImpl: impl });
    await api.fetchCamerasInBbox('-1,-2,3,4', 100);
    expect(calls[0].url).toBe('http://api/pins/geojson?bbox=-1,-2,3,4&limit=100');
  });

  test('fetchPinsByIds joins ids and short-circuits on an empty list', async () => {
    const { impl, calls } = fakeFetch(okJson([]));
    const api = createApi('http://api', { fetchImpl: impl });

    await api.fetchPinsByIds(['a', 'b']);
    expect(calls[0].url).toBe('http://api/pins/by-ids?ids=a,b');

    expect(await api.fetchPinsByIds([])).toEqual([]);
    expect(calls).toHaveLength(1); // no second request
  });

  test('createMemory POSTs the view as JSON', async () => {
    const { impl, calls } = fakeFetch(okJson({ id: 'x' }));
    const api = createApi('http://api', { fetchImpl: impl });
    await api.createMemory({ lng: 1, lat: 2, zoom: 3, slot: 4 });

    expect(calls[0].url).toBe('http://api/pins/memory');
    expect(calls[0].options.method).toBe('POST');
    expect(JSON.parse(calls[0].options.body)).toMatchObject({ lng: 1, lat: 2, zoom: 3, slot: 4 });
  });

  test('patchPin PATCHes only the given fields', async () => {
    const { impl, calls } = fakeFetch(okJson({}));
    const api = createApi('http://api', { fetchImpl: impl });
    await api.patchPin('abc', { notes: 'hi' });

    expect(calls[0].url).toBe('http://api/pins/abc');
    expect(calls[0].options.method).toBe('PATCH');
    expect(JSON.parse(calls[0].options.body)).toEqual({ notes: 'hi' });
  });

  test('deletePin issues a DELETE', async () => {
    const { impl, calls } = fakeFetch(async () => ({ ok: true, json: async () => ({}) }));
    const api = createApi('http://api', { fetchImpl: impl });
    await api.deletePin('abc');
    expect(calls[0].options.method).toBe('DELETE');
  });

  test('a non-ok response rejects with the status', async () => {
    const { impl } = fakeFetch(async () => ({ ok: false, status: 503 }));
    const api = createApi('http://api', { fetchImpl: impl });
    await expect(api.fetchCamerasInBbox('0,0,1,1')).rejects.toThrow(/503/);
  });
});
