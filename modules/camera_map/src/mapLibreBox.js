// MapLibreBox - a self-contained camera map, packaged the way maplibre-gl
// packages its own Map: construct it with a container plus options, and call
// .remove() to tear it down.
//
//   const box = new MapLibreBox({ container: 'map' });
//   box.remove();
//
// Everything the page used to do inline now lives here, so the same map can
// be embedded anywhere - a plain page (index.html), a small panel on a
// homepage, or a React component (react/MapLibreBox.jsx) - without copying
// behavior between them.
//
// Options
//   container      element or element id (required)
//   apiBase        camera_db base URL; defaults from window.location
//   tileHost       domain serving the vector tiles this map draws (its own
//                  /planet + /fonts). Defaults to window.location.hostname
//                  UNLESS that hostname is literally 'localhost', in which
//                  case it falls back to the public tiles.openfreemap.org
//                  instance - i.e. absent this option, the component
//                  assumes the page IT IS EMBEDDED ON is itself a
//                  self-hosted OpenFreeMap tile server. That's correct for
//                  index.html and the homepage embed (both served BY
//                  map.totalgood.org), and wrong for any third-party page
//                  embedding this component elsewhere: the style silently
//                  points at `https://<that page's own domain>/planet`,
//                  every tile 404s, and the map renders fully transparent
//                  with nothing thrown and nothing logged - a real
//                  production bug once shipped this way. A THIRD-PARTY
//                  EMBEDDER MUST PASS THIS EXPLICITLY (e.g. `tileHost:
//                  'map.totalgood.org'`). react/MapLibreBox.jsx's own
//                  default (derived from its `srcBase` prop) already
//                  covers this for React consumers of that wrapper; a page
//                  loading this class directly via plain <script> tags
//                  gets no such guard and must set tileHost itself.
//   view           { center: [lng, lat], zoom } starting view
//   readViewFromUrl  honor ?lng=&lat=&zoom= on load          (default true)
//   syncViewToUrl    rewrite the address bar while panning   (default true)
//   persistViewInCookie  restore the last view from a cookie on a later
//                    visit to the bare base URL           (see PRESETS)
//   memories       enable saved locations + reticle + target (default true)
//   navCluster     show the pan/target cross                 (default true)
//   compact        preset for small embeds: no URL sync, no memories,
//                  no pan cross - just a legible little map   (default false)

const DEFAULT_VIEW = { center: [-117.08684, 32.75364], zoom: 12 }

// Mirrors the LIGHT-theme values in maplibre-box.css, and is consulted only
// when the stylesheet's own value is unavailable - see _themeColor. Light
// only is a deliberate floor rather than a second palette: both loaders
// (ansible/templates/index.html.j2's render-blocking <link>, and
// react/MapLibreBox.jsx awaiting the link's onload) guarantee the real
// stylesheet is there, so this is what keeps a *misconfigured* embed
// legible, not a theme in its own right.
const THEME_FALLBACKS = {
  '--accent': '#1f6feb',
  '--accent-fill': 'rgba(31, 111, 235, 0.3)',
  '--accent-saved': '#b5179e',
  '--accent-saved-fill': 'rgba(181, 23, 158, 0.3)',
  '--halo': '#f8fafb',
}

function resolveContainer(container) {
  const el = typeof container === 'string' ? document.getElementById(container) : container
  if (!el) throw new Error(`MapLibreBox: container ${container} not found`)
  return el
}

// What `compact: true` means, as data rather than five parallel `!compact`
// expressions: a small embedded panel is just a legible little map, with no
// address-bar rewriting, no cookie it could pick up from elsewhere on the
// same site, and no saved-location UI.
const COMPACT_PRESET = {
  readViewFromUrl: false,
  syncViewToUrl: false,
  persistViewInCookie: false,
  memories: false,
  navCluster: false,
}

const FULL_PRESET = {
  readViewFromUrl: true,
  syncViewToUrl: true,
  persistViewInCookie: true,
  memories: true,
  navCluster: true,
}

class MapLibreBox {
  constructor(options = {}) {
    // Drop keys explicitly passed as undefined before merging, so a wrapper
    // that always spells out every option - react/MapLibreBox.jsx passes
    // `view` whether or not it got the prop - reads as "didn't ask" rather
    // than as "asked for undefined", which would blow away the default it
    // is spread over.
    const given = Object.fromEntries(
      Object.entries(options).filter(([, value]) => value !== undefined),
    )
    const compact = !!given.compact
    this.options = {
      view: DEFAULT_VIEW,
      ...(compact ? COMPACT_PRESET : FULL_PRESET),
      // An embedder who names a `view` means it, so a year-old cookie must
      // not quietly override it - that reads as a bug. Asking for both is
      // still allowed, by passing persistViewInCookie explicitly.
      ...('view' in given ? { persistViewInCookie: false } : {}),
      ...given,
      compact,
    }

    this.container = resolveContainer(this.options.container)
    this.container.classList.add('maplibre-box')
    if (compact) this.container.classList.add('maplibre-box--compact')

    this.api = window.CameraApi.createApi(
      this.options.apiBase || window.CameraApi.defaultApiBase(window.location),
    )

    this._memories = []
    this._drag = null
    this._timers = { toast: null, dwell: null, fetch: null, dragFrame: null }
    this._listeners = []

    this._buildDom()
    this._createMap()
  }

  // --- setup ---------------------------------------------------------

  _buildDom() {
    // The map canvas and the overlays share a positioned wrapper. Built
    // here rather than expected in the host page's markup, so embedding is
    // a single empty <div>.
    this.container.innerHTML = ''
    this._mapEl = document.createElement('div')
    this._mapEl.className = 'maplibre-box__map'
    this.container.appendChild(this._mapEl)

    if (this.options.memories) {
      this._reticleEl = this._overlay('maplibre-box__reticle')
      this._hintEl = this._overlay('maplibre-box__hint', 'tooltip')
      this._toastEl = this._overlay('maplibre-box__toast', 'status')
    }
  }

  _overlay(className, role) {
    const el = document.createElement('div')
    el.className = className
    if (role) el.setAttribute('role', role)
    this.container.appendChild(el)
    return el
  }

  _createMap() {
    const Base = window.CameraBaseStyle
    const host = window.location.hostname
    // A self-hosted tile server serves its own /planet and /fonts; anywhere
    // else (local dev, or embedding on a site that isn't a tile host) falls
    // back to the public instance.
    const style =
      this.options.style ||
      (this.options.tileHost
        ? Base.selfHostedStyle(this.options.tileHost)
        : host === 'localhost'
          ? Base.PUBLIC_STYLE_URL
          : Base.selfHostedStyle(window.location.host))

    // Priority: an explicit ?lng=&lat=&zoom=, then the cookie's last view (a
    // returning visit to the bare base URL), then the configured default.
    // parseMapViewFromQuery already falls back per field to a `defaults`,
    // so handing it the lower two tiers as that argument buys the whole
    // three-tier priority without a second copy of the fallback logic.
    const cookieView = this.options.persistViewInCookie
      ? window.CameraMapView.readViewCookie(document.cookie)
      : null
    const defaultView = cookieView || this.options.view
    const view = this.options.readViewFromUrl
      ? window.CameraMapView.parseMapViewFromQuery(window.location.search, defaultView)
      : defaultView

    this.map = new maplibregl.Map({
      container: this._mapEl,
      style,
      center: view.center,
      zoom: view.zoom,
      attributionControl: !this.options.compact,
      ...Base.MAP_INTERACTION_OPTIONS,
    })
    this.map.touchZoomRotate.disableRotation()
    this.map.keyboard.disableRotation()

    this.map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right')

    if (this.options.navCluster) this._addNavCluster()
    if (this.options.memories) this._addReticle()
    if (this.options.syncViewToUrl || this.options.persistViewInCookie) {
      this._on('moveend', () => this._persistView())
    }

    this._on('load', () => {
      // Layers first, camera data second, and deliberately NOT the other way
      // round: the memory source, the target icon and loadMemories() used to
      // hang off the camera fetch's success path, so any camera_db hiccup -
      // an empty region, a 502, a cold container - took the whole memory
      // feature down with it. Memories are the user's own data and must
      // survive a camera outage.
      this._installLayers().catch((err) => console.error('could not install map layers', err))
      this._refreshCameras()
      this._on('moveend', () => {
        if (this.options.memories) this._refreshTargetState()
        this._defer('fetch', () => this._refreshCameras(), 300)
      })
    })
  }

  _addNavCluster() {
    this._bookmarkHint = window.CameraShortcuts.bookmarkHint(
      navigator.userAgentData?.platform ?? navigator.platform,
    )
    this.navCluster = new window.CameraNavCluster.NavClusterControl({
      onTargetClick: async () => this._showToast(await this.toggleMemoryAtCenter()),
      targetHint: this._bookmarkHint,
    })
    this.map.addControl(this.navCluster, 'top-right')

    // Ctrl/Cmd+D also saves a memory. No preventDefault: the browser's own
    // bookmark dialog still opens, and the two are complementary.
    this._onDocument('keydown', async (event) => {
      if (!window.CameraShortcuts.shouldHandleShortcut(event)) return
      this._showToast(await this.toggleMemoryAtCenter())
    })
  }

  // --- public API ----------------------------------------------------

  getMap() {
    return this.map
  }

  getMemories() {
    return this._memories.slice()
  }

  /** Move to a saved memory, restoring the zoom it was saved at. */
  goToMemory(memoryLike) {
    const view = window.CameraMemory.memoryView(memoryLike, this.map.getZoom())
    this.map.jumpTo({ center: [view.lng, view.lat], zoom: view.zoom })
    this._persistView(view)
    this._refreshTargetState()
  }

  /** Save the current center as a memory, or forget it if already saved. */
  async toggleMemoryAtCenter() {
    const Memory = window.CameraMemory
    const existing = this._currentMemory()
    if (existing) {
      const slot = Memory.memorySlotFromTags(existing.tags)
      try {
        await this.api.deletePin(existing.id)
      } catch (err) {
        console.error('could not delete memory', err)
      }
      this._saveMemoryIds(this._memoryIds().filter((id) => id !== existing.id))
      await this.loadMemories()
      return `Forgot memory ${slot ?? ''}`.trim()
    }

    const slot = Memory.nextFreeSlot(
      this._memories.map((m) => Memory.memorySlotFromTags(m.tags)).filter((s) => s != null),
    )
    if (slot === null) {
      return `All ${Memory.MAX_MEMORY_SLOTS} memory slots are used - remove one first`
    }

    const center = this.map.getCenter()
    try {
      const created = await this.api.createMemory({
        lng: center.lng,
        lat: center.lat,
        zoom: this.map.getZoom(),
        slot,
      })
      this._saveMemoryIds([...this._memoryIds(), created.id])
      await this.loadMemories()
      return `Saved as memory ${slot}`
    } catch (err) {
      console.error(err)
      return 'Could not save this location'
    }
  }

  async loadMemories() {
    const Memory = window.CameraMemory
    const ids = this._memoryIds()
    try {
      this._memories = await this.api.fetchPinsByIds(ids)
      // Prune ids the server no longer knows about, so a cookie holding a
      // since-deleted memory doesn't stay stale forever.
      const live = new Set(this._memories.map((m) => m.id))
      if (live.size !== ids.length) this._saveMemoryIds(ids.filter((id) => live.has(id)))
    } catch (err) {
      console.error('could not load saved memories', err)
      this._memories = []
    }
    this._renderMemories()
    this._refreshTargetState()
    void Memory
  }

  // --- internals: lifecycle bookkeeping -------------------------------
  // Every listener and timer is registered through these so remove() can
  // undo all of them - an embedded component that leaks handlers onto
  // document/window would keep firing after its host unmounts it.

  _on(type, handler) {
    this.map.on(type, handler)
    this._listeners.push(() => this.map.off(type, handler))
  }

  _onLayer(type, layer, handler) {
    this.map.on(type, layer, handler)
    this._listeners.push(() => this.map.off(type, layer, handler))
  }

  _onDocument(type, handler) {
    document.addEventListener(type, handler)
    this._listeners.push(() => document.removeEventListener(type, handler))
  }

  _defer(name, fn, ms) {
    clearTimeout(this._timers[name])
    this._timers[name] = setTimeout(fn, ms)
  }

  // --- internals: view + url ------------------------------------------

  _currentView() {
    const center = this.map.getCenter()
    return { lng: center.lng, lat: center.lat, zoom: this.map.getZoom() }
  }

  // Both external records of "where the map is" - the address bar and the
  // returning-visit cookie - written from one reading of the view.
  _persistView(view) {
    const View = window.CameraMapView
    const current = view || this._currentView()
    if (this.options.syncViewToUrl) {
      history.replaceState(null, '', `?${View.buildMapViewQuery(current)}`)
    }
    if (this.options.persistViewInCookie) {
      document.cookie = View.viewCookieAssignment(current, { secure: this._secureCookies() })
    }
  }

  // A Secure cookie is silently dropped over plain http, which would make
  // saved state appear to write and then vanish on reload when testing
  // against a dev VM by IP. Both cookie writers ask here.
  _secureCookies() {
    return window.location.protocol === 'https:'
  }

  _bbox() {
    const b = this.map.getBounds()
    return `${b.getWest()},${b.getSouth()},${b.getEast()},${b.getNorth()}`
  }

  // --- internals: camera + memory layers -------------------------------

  _loadImage(id, dataUri, size) {
    // Deliberately not map.loadImage(): that goes through fetch +
    // createImageBitmap, which fails on SVG data URIs that carry no
    // intrinsic size. `new Image(size, size)` supplies the dimensions.
    return new Promise((resolve, reject) => {
      const img = new Image(size, size)
      img.onload = () => {
        if (!this.map.hasImage(id)) this.map.addImage(id, img)
        resolve(id)
      }
      img.onerror = () => reject(new Error(`could not decode icon ${id}`))
      img.src = dataUri
    })
  }

  async _refreshCameras() {
    let cameras
    try {
      cameras = await this.api.fetchCamerasInBbox(this._bbox())
    } catch (err) {
      console.error('could not load camera data', err)
      return
    }
    const source = this._live() && this.map.getSource('cameras')
    if (source) source.setData(cameras)
  }

  // Both sources are added synchronously, before the first await, so a
  // _refreshCameras() started right after this call always finds its source.
  async _installLayers() {
    const Pin = window.CameraPinStyle
    const Icon = window.CameraIcon
    const Target = window.CameraTarget
    const empty = { type: 'FeatureCollection', features: [] }

    this.map.addSource('cameras', {
      type: 'geojson',
      data: empty,
      cluster: true,
      clusterMaxZoom: 15,
      clusterRadius: 40,
    })
    if (this.options.memories) {
      this.map.addSource('memories', { type: 'geojson', data: this._memoriesToGeoJSON() })
    }

    // Kicked off before the icons rather than after them: the memories
    // source already exists, so this request has no reason to wait behind
    // two SVG decodes. Its own failures are handled inside loadMemories().
    const memories = this.options.memories ? this.loadMemories() : null

    // One independent path per icon, so a decode failure costs only its own
    // layers - the camera pins and the memory pins must not be able to take
    // each other down.
    await Promise.all([
      this._withIcon('camera-icon', Icon.cameraIconDataUri(), Icon.ICON_SIZE, () => {
        this.map.addLayer(Pin.cameraClusterLayer('cameras'))
        this.map.addLayer(Pin.cameraClusterCountLayer('cameras'))
        this.map.addLayer(Icon.cameraIconLayer('cameras', 'camera-icon'))
      }),
      this.options.memories
        ? this._withIcon(
            'target-icon',
            Target.targetDataUri({
              fill: this._themeColor('--accent-saved-fill'),
              ring: this._themeColor('--accent-saved'),
            }),
            Target.TARGET_SIZE,
            () => {
              this.map.addLayer(
                Target.memoryLayer('memories', 'target-icon', {
                  text: this._themeColor('--accent-saved'),
                  halo: this._themeColor('--halo'),
                }),
              )
            },
          )
        : null,
    ])

    if (!this._live()) return // removed mid-flight
    this._wireInteractions()
    await memories
  }

  // Register one SVG data URI as a map image, then add the layers that draw
  // with it. Layers are added only if the image decoded AND the map is still
  // alive, so neither a bad icon nor a teardown mid-decode throws.
  async _withIcon(id, dataUri, size, addLayers) {
    try {
      await this._loadImage(id, dataUri, size)
    } catch (err) {
      console.error(`could not build the ${id}`, err)
      return
    }
    if (this._live()) addLayers()
  }

  _memoriesToGeoJSON() {
    const Memory = window.CameraMemory
    return {
      type: 'FeatureCollection',
      features: this._memories.map((m) => {
        const tags = Memory.parseTags(m.tags)
        return {
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [m.lon, m.lat] },
          properties: {
            ...m,
            slot_label: String(Memory.memorySlotFromTags(tags) ?? ''),
            zoom: tags.zoom,
          },
        }
      }),
    }
  }

  // Whether the map is still usable. `remove()` leaves `this.map` in place
  // but torn down, and an in-flight fetch or icon decode can land after it -
  // note this deliberately does NOT call getStyle(), which serializes every
  // layer and source just to be read as a boolean.
  _live() {
    return !!this.map && !this._removed
  }

  _renderMemories() {
    const source = this._live() && this.map.getSource('memories')
    if (source) source.setData(this._memoriesToGeoJSON())
  }

  // --- internals: memory ownership (cookie-side) ------------------------

  _memoryIds() {
    return window.CameraMemory.readMemoryCookie(document.cookie)
  }

  _saveMemoryIds(ids) {
    document.cookie = window.CameraMemory.memoryCookieAssignment(ids, {
      secure: this._secureCookies(),
    })
  }

  _currentMemory() {
    return window.CameraMemory.memoryAtLocation(this._memories, this.map.getCenter())
  }

  // --- internals: reticle, hint, toast ----------------------------------

  // Read off `this.container`, NOT document.documentElement: maplibre-box.css
  // declares these tokens on `.maplibre-box` (deliberately, so a host page's
  // own palette is untouched), so looking them up on the root element
  // returned '' for every one of them - which is how the pink target reticle
  // and the pink memory pins ended up rendering as plain black SVG defaults.
  // THEME_FALLBACKS is the floor under a missing stylesheet.
  //
  // Colors are sampled when a layer or icon is built and never re-read: the
  // target SVG is baked into map.addImage and the label colors are literal
  // paint values, so a theme flip mid-session needs a remount either way.
  // The CSSStyleDeclaration is live and cheap to hold, so it is resolved
  // once instead of per token.
  _themeColor(name) {
    if (!this._computedStyle) this._computedStyle = getComputedStyle(this.container)
    return this._computedStyle.getPropertyValue(name).trim() || THEME_FALLBACKS[name]
  }

  _addReticle() {
    this._reticleSaved = null
    this._renderReticle(false)

    this._hintEl.textContent = this._bookmarkHint || ''
    this._hintVisible = false

    const RADIUS = 18
    this._on('mousemove', (e) => {
      const canvas = this.map.getCanvas()
      const dx = e.point.x - canvas.clientWidth / 2
      const dy = e.point.y - canvas.clientHeight / 2
      if (Math.hypot(dx, dy) <= RADIUS) {
        this._defer('dwell', () => this._setHint(true), 350)
      } else {
        clearTimeout(this._timers.dwell)
        this._setHint(false)
      }
    })
    this._on('movestart', () => {
      clearTimeout(this._timers.dwell)
      this._setHint(false)
    })
  }

  _setHint(visible) {
    if (!this._hintEl || visible === this._hintVisible) return
    this._hintVisible = visible
    this._hintEl.classList.toggle('is-visible', visible)
  }

  _renderReticle(saved) {
    if (!this._reticleEl || saved === this._reticleSaved) return
    this._reticleSaved = saved
    this._reticleEl.innerHTML = window.CameraTarget.targetSvg({
      fill: this._themeColor(saved ? '--accent-saved-fill' : '--accent-fill'),
      ring: this._themeColor(saved ? '--accent-saved' : '--accent'),
    })
  }

  _refreshTargetState() {
    if (!this.options.memories) return
    const saved = !!this._currentMemory()
    this._renderReticle(saved)
    if (this.navCluster) this.navCluster.setTargetActive(saved)
  }

  _showToast(message) {
    if (!message || !this._toastEl) return
    this._toastEl.textContent = message
    this._toastEl.classList.add('is-visible')
    this._defer('toast', () => this._toastEl.classList.remove('is-visible'), 2200)
  }

  // --- internals: interactions -----------------------------------------

  _hoverCursor(layer) {
    this._onLayer('mouseenter', layer, () => {
      if (!this._drag) this.map.getCanvas().style.cursor = 'pointer'
    })
    this._onLayer('mouseleave', layer, () => {
      if (!this._drag) this.map.getCanvas().style.cursor = ''
    })
  }

  _wireInteractions() {
    this._wireClusters()
    this._wireCameraPins()
    if (this.options.memories) {
      this._wireMemoryPins()
      this._wireMemoryDrag()
    }
  }

  _wireClusters() {
    this._onLayer('click', 'camera-clusters', async (e) => {
      const features = this.map.queryRenderedFeatures(e.point, { layers: ['camera-clusters'] })
      const zoom = await this.map
        .getSource('cameras')
        .getClusterExpansionZoom(features[0].properties.cluster_id)
      this.map.easeTo({ center: features[0].geometry.coordinates, zoom })
    })
    this._hoverCursor('camera-clusters')
  }

  _wireCameraPins() {
    const hover = new maplibregl.Popup({
      closeButton: false,
      closeOnClick: false,
      offset: 12,
      className: 'camera-hover-popup',
    })

    this._onLayer('mousemove', 'camera-pins', (e) => {
      this.map.getCanvas().style.cursor = 'pointer'
      hover
        .setLngLat(e.features[0].geometry.coordinates.slice())
        .setHTML(window.CameraTooltip.tooltipHTML(e.features[0].properties))
        .addTo(this.map)
    })
    this._onLayer('mouseleave', 'camera-pins', () => {
      this.map.getCanvas().style.cursor = ''
      hover.remove()
    })

    this._onLayer('click', 'camera-pins', (e) => {
      const props = e.features[0].properties
      const popup = new maplibregl.Popup()
        .setLngLat(e.features[0].geometry.coordinates.slice())
        .setHTML(window.CameraPopups.cameraPopupHTML(props))
        .addTo(this.map)

      popup.getElement().addEventListener('click', async (evt) => {
        const id = evt.target.getAttribute('data-save-notes')
        if (!id) return
        const field = popup.getElement().querySelector(`textarea[data-pin-id="${id}"]`)
        try {
          await this.api.patchPin(id, { notes: field.value })
          evt.target.textContent = 'Saved'
        } catch (err) {
          console.error(err)
          evt.target.textContent = 'Save failed'
        }
      })
    })
  }

  _wireMemoryPins() {
    this._onLayer('click', 'memory-pins', (e) => {
      // A drag ends with a click too - don't jump the map or open the
      // editor just because a memory was repositioned.
      if (this._dragMoved) {
        this._dragMoved = false
        return
      }
      const props = e.features[0].properties
      this.goToMemory(props)

      const url = window.CameraMemory.memoryUrl(
        `${window.location.origin}${window.location.pathname}`,
        props,
        this.map.getZoom(),
      )
      const popup = new maplibregl.Popup()
        .setLngLat(e.features[0].geometry.coordinates.slice())
        .setHTML(window.CameraPopups.memoryPopupHTML(props, url))
        .addTo(this.map)

      popup.getElement().addEventListener('click', async (evt) => {
        const el = popup.getElement()
        const saveId = evt.target.getAttribute('data-memory-save')
        const deleteId = evt.target.getAttribute('data-memory-delete')

        if (saveId) {
          const field = el.querySelector(`input[data-memory-notes="${saveId}"]`)
          try {
            await this.api.patchPin(saveId, { notes: field.value })
            evt.target.textContent = 'Saved'
            await this.loadMemories()
          } catch (err) {
            console.error(err)
            evt.target.textContent = 'Failed'
          }
        } else if (deleteId) {
          try {
            await this.api.deletePin(deleteId)
          } catch (err) {
            console.error(err)
          }
          this._saveMemoryIds(this._memoryIds().filter((id) => id !== deleteId))
          popup.remove()
          await this.loadMemories()
        }
      })
    })

    this._hoverCursor('memory-pins')
  }

  _wireMemoryDrag() {
    const begin = (e) => {
      e.preventDefault() // stop the map panning under the pointer
      this._drag = e.features[0].properties.id
      this._dragMoved = false
      this.map.getCanvas().style.cursor = 'grabbing'
      this.map.dragPan.disable()
    }

    // Coalesced to one update per painted frame: mousemove outruns the
    // compositor, so uncoalesced setData calls would be overwritten before
    // ever being displayed.
    const flush = () => {
      this._timers.dragFrame = null
      if (!this._pendingLngLat || !this._drag) return
      this._memories = window.CameraMemory.moveMemory(
        this._memories,
        this._drag,
        this._pendingLngLat,
      )
      this._pendingLngLat = null
      this._renderMemories()
    }

    const moveTo = (lngLat) => {
      if (!this._drag) return
      this._dragMoved = true
      this._pendingLngLat = lngLat
      if (this._timers.dragFrame === null) {
        this._timers.dragFrame = requestAnimationFrame(flush)
      }
    }

    const end = async () => {
      if (!this._drag) return
      const id = this._drag
      if (this._timers.dragFrame !== null) {
        cancelAnimationFrame(this._timers.dragFrame)
        flush()
      }
      this._drag = null
      this.map.dragPan.enable()
      this.map.getCanvas().style.cursor = ''

      if (!this._dragMoved) return
      const moved = this._memories.find((m) => m.id === id)
      if (!moved) return
      try {
        // lon/lat only - PATCH leaves tags alone, so the saved zoom survives.
        await this.api.patchPin(id, { lon: moved.lon, lat: moved.lat })
        this._showToast('Memory moved')
      } catch (err) {
        console.error('could not move memory', err)
        this._showToast('Could not move memory')
        await this.loadMemories() // snap back to the stored position
      }
      this._refreshTargetState()
    }

    this._onLayer('mousedown', 'memory-pins', begin)
    this._on('mousemove', (e) => moveTo(e.lngLat))
    this._on('mouseup', end)

    this._onLayer('touchstart', 'memory-pins', (e) => {
      if (e.points.length !== 1) return // leave two-finger gestures to the map
      begin(e)
    })
    this._on('touchmove', (e) => {
      if (!this._drag) return
      e.preventDefault()
      moveTo(e.lngLat)
    })
    this._on('touchend', end)
    this._on('touchcancel', end)
  }

  /** Tear down the map and every listener/timer it installed. */
  remove() {
    this._removed = true
    for (const t of Object.values(this._timers)) if (t) clearTimeout(t)
    if (this._timers.dragFrame) cancelAnimationFrame(this._timers.dragFrame)
    for (const off of this._listeners) off()
    this._listeners = []
    if (this.map) this.map.remove()
    this.container.innerHTML = ''
    this.container.classList.remove('maplibre-box', 'maplibre-box--compact')
  }
}

/* eslint-disable no-undef */
if (typeof module === 'object' && module.exports) {
  module.exports = { MapLibreBox, DEFAULT_VIEW, THEME_FALLBACKS }
}
if (typeof window !== 'undefined') {
  window.MapLibreBox = MapLibreBox
  window.CameraMapLibreBox = { MapLibreBox, DEFAULT_VIEW, THEME_FALLBACKS }
}
