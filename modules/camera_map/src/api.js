// Thin client for the camera_db FastAPI service. All endpoint knowledge
// lives here so callers never build URLs; injectable `fetch` keeps it
// testable without a browser or a server.

function createApi(baseUrl, { fetchImpl } = {}) {
  const doFetch = fetchImpl || ((...args) => globalThis.fetch(...args))

  async function request(path, options) {
    const res = await doFetch(`${baseUrl}${path}`, options)
    if (!res.ok) throw new Error(`camera_db ${path} failed: ${res.status}`)
    return res
  }

  const json = (path, options) => request(path, options).then((r) => r.json())

  const asJsonBody = (body) => ({
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })

  return {
    baseUrl,

    // Cameras in a viewport, as a GeoJSON FeatureCollection. The server
    // excludes memory pins from this path (they belong to one browser), so
    // no client-side filtering is needed.
    fetchCamerasInBbox(bbox, limit = 5000) {
      return json(`/pins/geojson?bbox=${bbox}&limit=${limit}`)
    },

    // The caller's own memories, looked up by the ids in its cookie.
    fetchPinsByIds(ids) {
      if (!ids.length) return Promise.resolve([])
      return json(`/pins/by-ids?ids=${ids.join(',')}`)
    },

    createMemory({ lng, lat, zoom, slot, notes }) {
      return json('/pins/memory', {
        method: 'POST',
        ...asJsonBody({ lng, lat, zoom, slot, notes }),
      })
    },

    patchPin(id, patch) {
      return json(`/pins/${id}`, { method: 'PATCH', ...asJsonBody(patch) })
    },

    deletePin(id) {
      return request(`/pins/${id}`, { method: 'DELETE' })
    },
  }
}

// Where camera_db lives for a page served from `location`. In production the
// map is served at /cameras/ and nginx reverse-proxies /cameras/api/ to the
// container; local dev talks to uvicorn directly.
function defaultApiBase(location) {
  return location.hostname === 'localhost'
    ? 'http://localhost:8000'
    : `${location.origin}/cameras/api`
}

const CameraApi = { createApi, defaultApiBase }

/* eslint-disable no-undef */
if (typeof module === 'object' && module.exports) {
  module.exports = CameraApi
}
if (typeof window !== 'undefined') {
  window.CameraApi = CameraApi
}
