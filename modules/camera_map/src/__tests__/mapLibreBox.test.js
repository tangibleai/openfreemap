/**
 * @jest-environment jsdom
 */

// The component itself, against a fake maplibre-gl. Every other suite here
// tests a pure module; this one exists because the bugs that actually broke
// the saved-locations feature in production all lived in the wiring between
// those modules - which nothing was covering.

require('../tooltip')
require('../memory')
require('../popups')
require('../api')
require('../baseStyle')
require('../cameraIcon')
require('../pinStyle')
require('../targetIcon')
require('../mapView')
require('../navCluster')
require('../shortcuts')
require('../mapLibreBox')

// --- fake maplibre-gl -----------------------------------------------------

class FakeMap {
  constructor(options) {
    this.options = options
    this.sources = {}
    this.layers = []
    this.images = new Set()
    this.controls = []
    this._handlers = []
    this._center = { lng: options.center[0], lat: options.center[1] }
    this._zoom = options.zoom
    this.touchZoomRotate = { disableRotation() {} }
    this.keyboard = { disableRotation() {} }
    this.dragPan = { enable() {}, disable() {} }
    this._canvas = { style: {}, clientWidth: 800, clientHeight: 600 }
  }

  // MapLibre's on()/off() take either (type, handler) or (type, layer, handler).
  on(...args) {
    const handler = args.pop()
    this._handlers.push([args.join(':'), handler])
  }

  off(...args) {
    const handler = args.pop()
    const key = args.join(':')
    this._handlers = this._handlers.filter(([k, h]) => !(k === key && h === handler))
  }

  fire(key, event) {
    for (const [k, h] of this._handlers.slice()) if (k === key) h(event)
  }

  handlerCount(key) {
    return this._handlers.filter(([k]) => k === key).length
  }

  addControl(control) {
    this.controls.push(control)
    if (control.onAdd) control.onAdd(this)
  }

  addSource(id, spec) {
    this.sources[id] = {
      spec,
      data: spec.data,
      setData(data) {
        this.data = data
      },
    }
  }

  getSource(id) {
    return this.sources[id]
  }

  addLayer(layer) {
    this.layers.push(layer)
  }

  layer(id) {
    return this.layers.find((l) => l.id === id)
  }

  hasImage(id) {
    return this.images.has(id)
  }
  addImage(id) {
    this.images.add(id)
  }
  getStyle() {
    return { layers: this.layers }
  }
  getCanvas() {
    return this._canvas
  }
  getCenter() {
    return this._center
  }
  getZoom() {
    return this._zoom
  }
  getBounds() {
    return { getWest: () => -118, getSouth: () => 32, getEast: () => -117, getNorth: () => 33 }
  }

  jumpTo({ center, zoom }) {
    this._center = { lng: center[0], lat: center[1] }
    this._zoom = zoom
  }

  easeTo(opts) {
    this.jumpTo(opts)
  }
  panBy() {}
  queryRenderedFeatures() {
    return []
  }
  remove() {
    this.removed = true
  }
}

class FakePopup {
  constructor() {
    this._el = document.createElement('div')
  }
  setLngLat() {
    return this
  }
  setHTML(html) {
    this._el.innerHTML = html
    return this
  }
  addTo() {
    return this
  }
  getElement() {
    return this._el
  }
  remove() {}
}

// jsdom never actually decodes an SVG data URI, so stand in for the decoder
// and record what was asked for - the icon's colors are the point of the test.
function installFakeImage() {
  const requested = []
  global.Image = class {
    constructor(width, height) {
      this.width = width
      this.height = height
    }

    set src(value) {
      requested.push(decodeURIComponent(value))
      queueMicrotask(() => this.onload?.())
    }
  }
  return requested
}

// --- harness --------------------------------------------------------------

const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

// Written with the same encoders the component reads back with, rather than
// a second hand-rolled copy of each payload format - otherwise a change to
// either encoding shows up here as "the component ignored my cookie".
function setMemoryCookie(ids) {
  document.cookie = window.CameraMemory.memoryCookieAssignment(ids, { secure: false })
}

function setViewCookie(view) {
  document.cookie = window.CameraMapView.viewCookieAssignment(view, { secure: false })
}

function fakeApi({ cameras, memories = [], created } = {}) {
  const calls = []
  globalThis.fetch = jest.fn(async (url, options = {}) => {
    calls.push({
      url,
      method: options.method || 'GET',
      body: options.body && JSON.parse(options.body),
    })
    if (url.includes('/pins/geojson')) {
      if (cameras === 'fail') return { ok: false, status: 502 }
      return { ok: true, json: async () => cameras || { type: 'FeatureCollection', features: [] } }
    }
    if (url.includes('/pins/by-ids')) return { ok: true, json: async () => memories }
    if (url.includes('/pins/memory')) return { ok: true, json: async () => created }
    return { ok: true, json: async () => ({}) }
  })
  return calls
}

function memoryRecord(id, slot, { lon = -117.08684, lat = 32.75364, zoom = '12.00' } = {}) {
  return {
    id,
    lon,
    lat,
    source: window.CameraMemory.MEMORY_SOURCE,
    tags: { memory: 'yes', [window.CameraMemory.memorySlotTag(slot)]: 'yes', zoom },
    notes: null,
  }
}

// Every box mounted by a test, so afterEach can remove() them. Without this
// their document-level keydown listeners survive into the next test - jsdom
// keeps one document for the whole file - and a stray Ctrl+D would be handled
// by half a dozen dead maps.
const mounted = []

// The default fakes, installed fresh in beforeEach. A test that needs
// specific API responses re-calls fakeApi({...}) and rebinds `calls`; the
// rest just read these.
let requested
let calls

// The tokens maplibre-box.css declares on `.maplibre-box`. jsdom applies no
// stylesheets, so a mounting test sets them inline on the same element -
// taken from the component's own fallback table so the two cannot drift.
const THEME_TOKENS = window.CameraMapLibreBox.THEME_FALLBACKS

const { DEFAULT_VIEW } = window.CameraMapLibreBox
const DEFAULT_VIEW_CENTER = { lng: DEFAULT_VIEW.center[0], lat: DEFAULT_VIEW.center[1] }

async function mount(options = {}, { theme = true } = {}) {
  const container = document.createElement('div')
  if (theme) {
    for (const [token, value] of Object.entries(THEME_TOKENS)) {
      container.style.setProperty(token, value)
    }
  }
  document.body.appendChild(container)

  const box = new window.MapLibreBox({ container, apiBase: 'http://api.test', ...options })
  mounted.push(box)
  box.map.fire('load')
  await flush()
  await flush()
  return box
}

afterEach(() => {
  while (mounted.length) mounted.pop().remove()
})

beforeEach(() => {
  document.body.innerHTML = ''
  document.cookie = 'ofm_camera_memories=; max-age=0; path=/'
  document.cookie = 'ofm_camera_view=; max-age=0; path=/'
  history.replaceState(null, '', '/')
  window.maplibregl = { Map: FakeMap, NavigationControl: class {}, Popup: FakePopup }
  global.maplibregl = window.maplibregl
  requested = installFakeImage()
  calls = fakeApi()
})

// --- tests ----------------------------------------------------------------

describe('theme colors', () => {
  test('reads the tokens off the component, not the document root', async () => {
    const box = await mount()

    const targetSvg = requested.find((src) => src.includes('circle'))
    expect(targetSvg).toContain('#b5179e')
    expect(box.map.layer('memory-pins').paint['text-color']).toBe('#b5179e')
  })

  // The regression: the tokens live on `.maplibre-box`, so looking them up on
  // documentElement returned '' for every one - and `fill=""` renders as
  // black, which is how the pink target quietly became a black dot.
  test('never yields an empty color, even with no stylesheet at all', async () => {
    await mount({}, { theme: false })

    for (const src of requested) {
      expect(src).not.toMatch(/fill=""|stroke=""/)
    }
    // Falls back to the same pink the stylesheet would have supplied.
    expect(requested.find((s) => s.includes('circle'))).toContain('#b5179e')
  })
})

describe('layer installation', () => {
  test('installs the memory source and layer even when the camera fetch fails', async () => {
    // Memories are the user's own data: a camera_db outage, an empty region
    // or a cold container must not take them down with it.
    fakeApi({ cameras: 'fail' })
    jest.spyOn(console, 'error').mockImplementation(() => {})
    const box = await mount()

    expect(box.map.getSource('memories')).toBeDefined()
    expect(box.map.layer('memory-pins')).toBeDefined()
    console.error.mockRestore()
  })

  test('adds the camera source before any fetch resolves, so setData lands', async () => {
    const box = await mount()
    expect(box.map.getSource('cameras')).toBeDefined()
    expect(box.map.layer('camera-pins')).toBeDefined()
  })

  test('omits the memory machinery entirely when memories are off', async () => {
    const box = await mount({ memories: false, navCluster: false })
    expect(box.map.getSource('memories')).toBeUndefined()
    expect(box.map.layer('memory-pins')).toBeUndefined()
  })
})

describe('saving a location', () => {
  test('the target button posts lng/lat/zoom into the first free slot', async () => {
    const created = memoryRecord('mem-1', 1)
    calls = fakeApi({ created, memories: [created] })
    const box = await mount()

    await box.toggleMemoryAtCenter()

    const post = calls.find((c) => c.method === 'POST')
    expect(post.url).toBe('http://api.test/pins/memory')
    // Slots are 1-based, so the first save is tagged `memory1`.
    expect(post.body).toEqual({
      lng: -117.08684,
      lat: 32.75364,
      zoom: 12,
      slot: 1,
      notes: undefined,
    })
    expect(document.cookie).toContain('mem-1')
    expect(box.getMemories().map((m) => m.id)).toEqual(['mem-1'])
  })

  test('renders the saved memory as a pin carrying its slot number', async () => {
    const created = memoryRecord('mem-1', 1)
    fakeApi({ created, memories: [created] })
    const box = await mount()
    await box.toggleMemoryAtCenter()

    const [feature] = box.map.getSource('memories').data.features
    expect(feature.geometry.coordinates).toEqual([-117.08684, 32.75364])
    expect(feature.properties.slot_label).toBe('1')
    expect(feature.properties.zoom).toBe('12.00')
  })

  test('lights up the target toggle once the center is a saved memory', async () => {
    const created = memoryRecord('mem-1', 1)
    fakeApi({ created, memories: [created] })
    const box = await mount()
    const button = box.navCluster._buttons.target

    expect(button.classList.contains('is-active')).toBe(false)
    await box.toggleMemoryAtCenter()
    expect(button.classList.contains('is-active')).toBe(true)
    expect(button.getAttribute('aria-label')).toBe('Forget this location')
  })

  test('a second press forgets it again', async () => {
    const created = memoryRecord('mem-1', 1)
    calls = fakeApi({ created, memories: [created] })
    const box = await mount()
    await box.toggleMemoryAtCenter()

    globalThis.fetch.mockImplementation(async (url, options = {}) => {
      calls.push({ url, method: options.method || 'GET' })
      if (url.includes('/pins/by-ids')) return { ok: true, json: async () => [] }
      return { ok: true, json: async () => ({}) }
    })
    const message = await box.toggleMemoryAtCenter()

    expect(message).toBe('Forgot memory 1')
    expect(calls.some((c) => c.method === 'DELETE')).toBe(true)
    expect(document.cookie).not.toContain('mem-1')
  })

  test('refuses once all ten slots are taken rather than overwriting one', async () => {
    const memories = Array.from({ length: 10 }, (_, i) => memoryRecord(`m${i}`, i + 1, { lon: i }))
    setMemoryCookie(memories.map((m) => m.id))
    fakeApi({ memories })
    const box = await mount()
    expect(box.getMemories()).toHaveLength(10)

    const message = await box.toggleMemoryAtCenter()
    expect(message).toMatch(/All 10 memory slots are used/)
    expect(globalThis.fetch.mock.calls.some(([, o]) => o && o.method === 'POST')).toBe(false)
  })

  test('Ctrl+D saves too, without stealing the browser bookmark dialog', async () => {
    const created = memoryRecord('mem-1', 1)
    fakeApi({ created, memories: [created] })
    await mount()

    const event = new window.KeyboardEvent('keydown', {
      key: 'd',
      ctrlKey: true,
      cancelable: true,
      bubbles: true,
    })
    document.dispatchEvent(event)
    await flush()

    expect(globalThis.fetch.mock.calls.some(([url]) => url.includes('/pins/memory'))).toBe(true)
    expect(event.defaultPrevented).toBe(false)
  })
})

describe('restoring a location', () => {
  test('goToMemory restores the zoom the memory was saved at', async () => {
    const box = await mount()
    box.goToMemory({ lon: -118.24, lat: 34.05, tags: { zoom: '15.50' } })

    expect(box.map.getCenter()).toEqual({ lng: -118.24, lat: 34.05 })
    expect(box.map.getZoom()).toBe(15.5)
  })

  test('works on a clicked feature, whose tags arrive as a JSON string', async () => {
    const box = await mount()
    box.goToMemory({ lon: -118.24, lat: 34.05, tags: '{"zoom":"15.50"}' })
    expect(box.map.getZoom()).toBe(15.5)
  })

  test('loads the memories named by the cookie on startup', async () => {
    setMemoryCookie(['mem-9'])
    fakeApi({ memories: [memoryRecord('mem-9', 4)] })
    const box = await mount()

    expect(box.getMemories().map((m) => m.id)).toEqual(['mem-9'])
    expect(box.map.getSource('memories').data.features[0].properties.slot_label).toBe('4')
  })

  test('prunes cookie ids the server no longer knows about', async () => {
    setMemoryCookie(['gone', 'mem-9'])
    fakeApi({ memories: [memoryRecord('mem-9', 4)] })
    await mount()

    expect(document.cookie).toContain('mem-9')
    expect(document.cookie).not.toContain('gone')
  })
})

describe('view persistence (cookie)', () => {
  test('restores the last-viewed view from the cookie when the URL has no view params', async () => {
    setViewCookie({ lng: -110.5, lat: 40.2, zoom: 8.5 })
    const box = await mount()

    expect(box.map.getCenter()).toEqual({ lng: -110.5, lat: 40.2 })
    expect(box.map.getZoom()).toBe(8.5)
  })

  test('an explicit URL view still wins over the cookie', async () => {
    setViewCookie({ lng: -110.5, lat: 40.2, zoom: 8.5 })
    history.replaceState(null, '', '/?lng=-100&lat=35&zoom=10')
    const box = await mount()

    expect(box.map.getCenter()).toEqual({ lng: -100, lat: 35 })
    expect(box.map.getZoom()).toBe(10)
  })

  test('writes the cookie when the map settles on a new view', async () => {
    const box = await mount()
    box.map._center = { lng: -70.1, lat: 41.3 }
    box.map._zoom = 6.25

    box.map.fire('moveend')

    expect(document.cookie).toContain('ofm_camera_view=-70.1%2C41.3%2C6.25')
  })

  test('does not read or write the cookie when persistViewInCookie is off', async () => {
    setViewCookie({ lng: -110.5, lat: 40.2, zoom: 8.5 })
    const box = await mount({ persistViewInCookie: false, view: { center: [1, 2], zoom: 3 } })

    // Ignored the pre-set cookie - used the plain `view` default instead.
    expect(box.map.getCenter()).toEqual({ lng: 1, lat: 2 })

    box.map._center = { lng: -70.1, lat: 41.3 }
    box.map._zoom = 6.25
    box.map.fire('moveend')

    // And didn't overwrite that same cookie with the new position either.
    expect(document.cookie).toContain('ofm_camera_view=-110.5%2C40.2%2C8.5')
  })

  test('compact mode disables cookie persistence by default, matching URL sync', async () => {
    setViewCookie({ lng: -110.5, lat: 40.2, zoom: 8.5 })
    // Deliberately no `view` here - passing one would disable the cookie on
    // its own, and this has to observe `compact` doing it.
    const box = await mount({ compact: true })

    expect(box.map.getCenter()).toEqual(DEFAULT_VIEW_CENTER)
  })

  test('an embedder that names a view keeps it, cookie or no cookie', async () => {
    setViewCookie({ lng: -110.5, lat: 40.2, zoom: 8.5 })
    const box = await mount({ view: { center: [1, 2], zoom: 3 } })

    expect(box.map.getCenter()).toEqual({ lng: 1, lat: 2 })
  })

  test('...unless it asks for both, which is a legitimate combination', async () => {
    setViewCookie({ lng: -110.5, lat: 40.2, zoom: 8.5 })
    const box = await mount({ view: { center: [1, 2], zoom: 3 }, persistViewInCookie: true })

    expect(box.map.getCenter()).toEqual({ lng: -110.5, lat: 40.2 })
  })
})

describe('lifecycle', () => {
  test('remove() detaches the document keydown listener', async () => {
    const created = memoryRecord('mem-1', 1)
    fakeApi({ created, memories: [created] })
    const box = await mount()
    box.remove()

    document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'd', ctrlKey: true }))
    await flush()
    expect(globalThis.fetch.mock.calls.some(([url]) => url.includes('/pins/memory'))).toBe(false)
  })

  test('remove() tears the map down and empties the container', async () => {
    const box = await mount()
    const { map, container } = box
    box.remove()

    expect(map.removed).toBe(true)
    expect(container.innerHTML).toBe('')
    expect(container.classList.contains('maplibre-box')).toBe(false)
  })
})

// _createMap()'s style-selection branches: this is the logic a production
// bug once shipped through. A consumer that doesn't pass `tileHost` and
// isn't embedded on literal 'localhost' gets a style pointing at ITS OWN
// domain's /planet - which 404s on every tile, with nothing thrown and
// nothing logged, if that domain isn't itself a self-hosted OpenFreeMap
// instance. See the `tileHost` entry in this file's own Options doc block.
describe('tile style selection', () => {
  const Base = window.CameraBaseStyle

  // jsdom's default test origin is http://localhost/, so the "no tileHost,
  // embedded on localhost" branch is covered with no location override.
  test('with no tileHost, on localhost, falls back to the public instance', async () => {
    expect(window.location.hostname).toBe('localhost')
    const box = await mount()
    expect(box.map.options.style).toBe(Base.PUBLIC_STYLE_URL)
  })

  test('an explicit tileHost wins even on localhost', async () => {
    const box = await mount({ tileHost: 'map.totalgood.org' })
    expect(box.map.options.style).toEqual(Base.selfHostedStyle('map.totalgood.org'))
  })

  // The non-localhost-domain case (the actual regression: embedded on a
  // domain that is NOT itself a tile server, given no tileHost) needs a
  // real cross-origin jsdom environment - window.location's setter won't
  // accept a plain object, and its own property isn't configurable - so
  // that case lives in its own file, mapLibreBox.tileHost.test.js, which
  // sets the jsdom test origin via @jest-environment-options.

  test('an explicit style option wins over tileHost and the domain guess', async () => {
    const style = { version: 8, sources: {}, layers: [] }
    const box = await mount({ tileHost: 'map.totalgood.org', style })
    expect(box.map.options.style).toBe(style)
  })
})
