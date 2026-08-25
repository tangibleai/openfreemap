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
//   view           { center: [lng, lat], zoom } starting view
//   readViewFromUrl  honor ?lng=&lat=&zoom= on load          (default true)
//   syncViewToUrl    rewrite the address bar while panning   (default true)
//   memories       enable saved locations + reticle + target (default true)
//   navCluster     show the pan/target cross                 (default true)
//   compact        preset for small embeds: no URL sync, no memories,
//                  no pan cross - just a legible little map   (default false)

const DEFAULT_VIEW = { center: [-117.08684, 32.75364], zoom: 12 };

function resolveContainer(container) {
  const el = typeof container === 'string' ? document.getElementById(container) : container;
  if (!el) throw new Error(`MapLibreBox: container ${container} not found`);
  return el;
}

class MapLibreBox {
  constructor(options = {}) {
    const compact = !!options.compact;
    this.options = {
      view: DEFAULT_VIEW,
      readViewFromUrl: !compact,
      syncViewToUrl: !compact,
      memories: !compact,
      navCluster: !compact,
      ...options,
      compact,
    };

    this.container = resolveContainer(this.options.container);
    this.container.classList.add('maplibre-box');
    if (compact) this.container.classList.add('maplibre-box--compact');

    this.api = window.CameraApi.createApi(
      this.options.apiBase || window.CameraApi.defaultApiBase(window.location)
    );

    this._memories = [];
    this._drag = null;
    this._timers = { toast: null, dwell: null, fetch: null, dragFrame: null };
    this._listeners = [];
    this._cameraLayersReady = false;

    this._buildDom();
    this._createMap();
  }

  // --- setup ---------------------------------------------------------

  _buildDom() {
    // The map canvas and the overlays share a positioned wrapper. Built
    // here rather than expected in the host page's markup, so embedding is
    // a single empty <div>.
    this.container.innerHTML = '';
    this._mapEl = document.createElement('div');
    this._mapEl.className = 'maplibre-box__map';
    this.container.appendChild(this._mapEl);

    if (this.options.memories) {
      this._reticleEl = this._overlay('maplibre-box__reticle');
      this._hintEl = this._overlay('maplibre-box__hint', 'tooltip');
      this._toastEl = this._overlay('maplibre-box__toast', 'status');
    }
  }

  _overlay(className, role) {
    const el = document.createElement('div');
    el.className = className;
    if (role) el.setAttribute('role', role);
    this.container.appendChild(el);
    return el;
  }

  _createMap() {
    const Base = window.CameraBaseStyle;
    const host = window.location.hostname;
    // A self-hosted tile server serves its own /planet and /fonts; anywhere
    // else (local dev, or embedding on a site that isn't a tile host) falls
    // back to the public instance.
    const style = this.options.style
      || (this.options.tileHost
        ? Base.selfHostedStyle(this.options.tileHost)
        : host === 'localhost'
          ? Base.PUBLIC_STYLE_URL
          : Base.selfHostedStyle(window.location.host));

    const view = this.options.readViewFromUrl
      ? window.CameraMapView.parseMapViewFromQuery(window.location.search, this.options.view)
      : this.options.view;

    this.map = new maplibregl.Map({
      container: this._mapEl,
      style,
      center: view.center,
      zoom: view.zoom,
      attributionControl: !this.options.compact,
      ...Base.MAP_INTERACTION_OPTIONS,
    });
    this.map.touchZoomRotate.disableRotation();
    this.map.keyboard.disableRotation();

    this.map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');

    if (this.options.navCluster) this._addNavCluster();
    if (this.options.memories) this._addReticle();
    if (this.options.syncViewToUrl) this._on('moveend', () => this._syncUrl());

    this._on('load', () => {
      this._refreshCameras();
      this._on('moveend', () => {
        if (this.options.memories) this._refreshTargetState();
        this._defer('fetch', () => this._refreshCameras(), 300);
      });
    });
  }

  _addNavCluster() {
    this._bookmarkHint = window.CameraShortcuts.bookmarkHint(
      navigator.userAgentData?.platform ?? navigator.platform
    );
    this.navCluster = new window.CameraNavCluster.NavClusterControl({
      onTargetClick: async () => this._showToast(await this.toggleMemoryAtCenter()),
      targetHint: this._bookmarkHint,
    });
    this.map.addControl(this.navCluster, 'top-right');

    // Ctrl/Cmd+D also saves a memory. No preventDefault: the browser's own
    // bookmark dialog still opens, and the two are complementary.
    this._onDocument('keydown', async (event) => {
      if (!window.CameraShortcuts.shouldHandleShortcut(event)) return;
      this._showToast(await this.toggleMemoryAtCenter());
    });
  }

  // --- public API ----------------------------------------------------

  getMap() {
    return this.map;
  }

  getMemories() {
    return this._memories.slice();
  }

  /** Move to a saved memory, restoring the zoom it was saved at. */
  goToMemory(memoryLike) {
    const view = window.CameraMemory.memoryView(memoryLike, this.map.getZoom());
    this.map.jumpTo({ center: [view.lng, view.lat], zoom: view.zoom });
    if (this.options.syncViewToUrl) this._syncUrl(view);
    this._refreshTargetState();
  }

  /** Save the current center as a memory, or forget it if already saved. */
  async toggleMemoryAtCenter() {
    const Memory = window.CameraMemory;
    const existing = this._currentMemory();
    if (existing) {
      const slot = Memory.memorySlotFromTags(existing.tags);
      try {
        await this.api.deletePin(existing.id);
      } catch (err) {
        console.error('could not delete memory', err);
      }
      this._saveMemoryIds(this._memoryIds().filter((id) => id !== existing.id));
      await this.loadMemories();
      return `Forgot memory ${slot ?? ''}`.trim();
    }

    const slot = Memory.nextFreeSlot(
      this._memories.map((m) => Memory.memorySlotFromTags(m.tags)).filter((s) => s != null)
    );
    if (slot === null) {
      return `All ${Memory.MAX_MEMORY_SLOTS} memory slots are used - remove one first`;
    }

    const center = this.map.getCenter();
    try {
      const created = await this.api.createMemory({
        lng: center.lng, lat: center.lat, zoom: this.map.getZoom(), slot,
      });
      this._saveMemoryIds([...this._memoryIds(), created.id]);
      await this.loadMemories();
      return `Saved as memory ${slot}`;
    } catch (err) {
      console.error(err);
      return 'Could not save this location';
    }
  }

  async loadMemories() {
    const Memory = window.CameraMemory;
    const ids = this._memoryIds();
    try {
      this._memories = await this.api.fetchPinsByIds(ids);
      // Prune ids the server no longer knows about, so a cookie holding a
      // since-deleted memory doesn't stay stale forever.
      const live = new Set(this._memories.map((m) => m.id));
      if (live.size !== ids.length) this._saveMemoryIds(ids.filter((id) => live.has(id)));
    } catch (err) {
      console.error('could not load saved memories', err);
      this._memories = [];
    }
    this._renderMemories();
    this._refreshTargetState();
    void Memory;
  }

  // --- internals: lifecycle bookkeeping -------------------------------
  // Every listener and timer is registered through these so remove() can
  // undo all of them - an embedded component that leaks handlers onto
  // document/window would keep firing after its host unmounts it.

  _on(type, handler) {
    this.map.on(type, handler);
    this._listeners.push(() => this.map.off(type, handler));
  }

  _onLayer(type, layer, handler) {
    this.map.on(type, layer, handler);
    this._listeners.push(() => this.map.off(type, layer, handler));
  }

  _onDocument(type, handler) {
    document.addEventListener(type, handler);
    this._listeners.push(() => document.removeEventListener(type, handler));
  }

  _defer(name, fn, ms) {
    clearTimeout(this._timers[name]);
    this._timers[name] = setTimeout(fn, ms);
  }

  // --- internals: view + url ------------------------------------------

  _syncUrl(view) {
    const center = this.map.getCenter();
    const qs = window.CameraMapView.buildMapViewQuery(
      view || { lng: center.lng, lat: center.lat, zoom: this.map.getZoom() }
    );
    history.replaceState(null, '', `?${qs}`);
  }

  _bbox() {
    const b = this.map.getBounds();
    return `${b.getWest()},${b.getSouth()},${b.getEast()},${b.getNorth()}`;
  }

  // --- internals: camera + memory layers -------------------------------

  _loadImage(id, dataUri, size) {
    // Deliberately not map.loadImage(): that goes through fetch +
    // createImageBitmap, which fails on SVG data URIs that carry no
    // intrinsic size. `new Image(size, size)` supplies the dimensions.
    return new Promise((resolve, reject) => {
      const img = new Image(size, size);
      img.onload = () => {
        if (!this.map.hasImage(id)) this.map.addImage(id, img);
        resolve(id);
      };
      img.onerror = () => reject(new Error(`could not decode icon ${id}`));
      img.src = dataUri;
    });
  }

  async _refreshCameras() {
    let cameras;
    try {
      cameras = await this.api.fetchCamerasInBbox(this._bbox());
    } catch (err) {
      console.error('could not load camera data', err);
      return;
    }
    if (!this.map || !this.map.getStyle()) return; // removed mid-flight

    if (this._cameraLayersReady) {
      this.map.getSource('cameras').setData(cameras);
      return;
    }
    this._cameraLayersReady = true;
    await this._installLayers(cameras);
  }

  async _installLayers(cameras) {
    const Pin = window.CameraPinStyle;
    const Icon = window.CameraIcon;
    const Target = window.CameraTarget;

    this.map.addSource('cameras', {
      type: 'geojson', data: cameras, cluster: true, clusterMaxZoom: 15, clusterRadius: 40,
    });
    if (this.options.memories) {
      this.map.addSource('memories', { type: 'geojson', data: this._memoriesToGeoJSON() });
    }

    const images = [this._loadImage('camera-icon', Icon.cameraIconDataUri(), Icon.ICON_SIZE)];
    if (this.options.memories) {
      images.push(this._loadImage('target-icon', Target.targetDataUri({
        fill: this._themeColor('--accent-saved-fill'),
        ring: this._themeColor('--accent-saved'),
      }), Target.TARGET_SIZE));
    }

    try {
      await Promise.all(images);
    } catch (err) {
      console.error('could not build map icons', err);
      return;
    }
    if (!this.map || !this.map.getStyle()) return;

    this.map.addLayer(Pin.cameraClusterLayer('cameras'));
    this.map.addLayer(Pin.cameraClusterCountLayer('cameras'));
    this.map.addLayer(Icon.cameraIconLayer('cameras', 'camera-icon'));
    if (this.options.memories) {
      this.map.addLayer(Target.memoryLayer('memories', 'target-icon'));
    }

    this._wireInteractions();
    if (this.options.memories) this.loadMemories();
  }

  _memoriesToGeoJSON() {
    const Memory = window.CameraMemory;
    return {
      type: 'FeatureCollection',
      features: this._memories.map((m) => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [m.lon, m.lat] },
        properties: {
          ...m,
          slot_label: String(Memory.memorySlotFromTags(m.tags) ?? ''),
          zoom: m.tags && m.tags.zoom,
        },
      })),
    };
  }

  _renderMemories() {
    const source = this.map && this.map.getSource('memories');
    if (source) source.setData(this._memoriesToGeoJSON());
  }

  // --- internals: memory ownership (cookie-side) ------------------------

  _memoryIds() {
    return window.CameraMemory.readMemoryCookie(document.cookie);
  }

  _saveMemoryIds(ids) {
    document.cookie = window.CameraMemory.memoryCookieAssignment(ids);
  }

  _currentMemory() {
    return window.CameraMemory.memoryAtLocation(this._memories, this.map.getCenter());
  }

  // --- internals: reticle, hint, toast ----------------------------------

  _themeColor(name) {
    if (!this._themeCache) this._themeCache = {};
    if (this._themeCache[name] === undefined) {
      this._themeCache[name] = getComputedStyle(document.documentElement)
        .getPropertyValue(name).trim();
    }
    return this._themeCache[name];
  }

  _addReticle() {
    this._reticleSaved = null;
    this._renderReticle(false);

    this._hintEl.textContent = this._bookmarkHint || '';
    this._hintVisible = false;

    const RADIUS = 18;
    this._on('mousemove', (e) => {
      const canvas = this.map.getCanvas();
      const dx = e.point.x - canvas.clientWidth / 2;
      const dy = e.point.y - canvas.clientHeight / 2;
      if (Math.hypot(dx, dy) <= RADIUS) {
        this._defer('dwell', () => this._setHint(true), 350);
      } else {
        clearTimeout(this._timers.dwell);
        this._setHint(false);
      }
    });
    this._on('movestart', () => {
      clearTimeout(this._timers.dwell);
      this._setHint(false);
    });
  }

  _setHint(visible) {
    if (!this._hintEl || visible === this._hintVisible) return;
    this._hintVisible = visible;
    this._hintEl.classList.toggle('is-visible', visible);
  }

  _renderReticle(saved) {
    if (!this._reticleEl || saved === this._reticleSaved) return;
    this._reticleSaved = saved;
    this._reticleEl.innerHTML = window.CameraTarget.targetSvg({
      fill: this._themeColor(saved ? '--accent-saved-fill' : '--accent-fill'),
      ring: this._themeColor(saved ? '--accent-saved' : '--accent'),
    });
  }

  _refreshTargetState() {
    if (!this.options.memories) return;
    const saved = !!this._currentMemory();
    this._renderReticle(saved);
    if (this.navCluster) this.navCluster.setTargetActive(saved);
  }

  _showToast(message) {
    if (!message || !this._toastEl) return;
    this._toastEl.textContent = message;
    this._toastEl.classList.add('is-visible');
    this._defer('toast', () => this._toastEl.classList.remove('is-visible'), 2200);
  }

  // --- internals: interactions -----------------------------------------

  _hoverCursor(layer) {
    this._onLayer('mouseenter', layer, () => {
      if (!this._drag) this.map.getCanvas().style.cursor = 'pointer';
    });
    this._onLayer('mouseleave', layer, () => {
      if (!this._drag) this.map.getCanvas().style.cursor = '';
    });
  }

  _wireInteractions() {
    this._wireClusters();
    this._wireCameraPins();
    if (this.options.memories) {
      this._wireMemoryPins();
      this._wireMemoryDrag();
    }
  }

  _wireClusters() {
    this._onLayer('click', 'camera-clusters', async (e) => {
      const features = this.map.queryRenderedFeatures(e.point, { layers: ['camera-clusters'] });
      const zoom = await this.map.getSource('cameras')
        .getClusterExpansionZoom(features[0].properties.cluster_id);
      this.map.easeTo({ center: features[0].geometry.coordinates, zoom });
    });
    this._hoverCursor('camera-clusters');
  }

  _wireCameraPins() {
    const hover = new maplibregl.Popup({
      closeButton: false, closeOnClick: false, offset: 12, className: 'camera-hover-popup',
    });

    this._onLayer('mousemove', 'camera-pins', (e) => {
      this.map.getCanvas().style.cursor = 'pointer';
      hover.setLngLat(e.features[0].geometry.coordinates.slice())
        .setHTML(window.CameraTooltip.tooltipHTML(e.features[0].properties))
        .addTo(this.map);
    });
    this._onLayer('mouseleave', 'camera-pins', () => {
      this.map.getCanvas().style.cursor = '';
      hover.remove();
    });

    this._onLayer('click', 'camera-pins', (e) => {
      const props = e.features[0].properties;
      const popup = new maplibregl.Popup()
        .setLngLat(e.features[0].geometry.coordinates.slice())
        .setHTML(window.CameraPopups.cameraPopupHTML(props))
        .addTo(this.map);

      popup.getElement().addEventListener('click', async (evt) => {
        const id = evt.target.getAttribute('data-save-notes');
        if (!id) return;
        const field = popup.getElement().querySelector(`textarea[data-pin-id="${id}"]`);
        try {
          await this.api.patchPin(id, { notes: field.value });
          evt.target.textContent = 'Saved';
        } catch (err) {
          console.error(err);
          evt.target.textContent = 'Save failed';
        }
      });
    });
  }

  _wireMemoryPins() {
    this._onLayer('click', 'memory-pins', (e) => {
      // A drag ends with a click too - don't jump the map or open the
      // editor just because a memory was repositioned.
      if (this._dragMoved) {
        this._dragMoved = false;
        return;
      }
      const props = e.features[0].properties;
      this.goToMemory(props);

      const url = window.CameraMemory.memoryUrl(
        `${window.location.origin}${window.location.pathname}`, props, this.map.getZoom()
      );
      const popup = new maplibregl.Popup()
        .setLngLat(e.features[0].geometry.coordinates.slice())
        .setHTML(window.CameraPopups.memoryPopupHTML(props, url))
        .addTo(this.map);

      popup.getElement().addEventListener('click', async (evt) => {
        const el = popup.getElement();
        const saveId = evt.target.getAttribute('data-memory-save');
        const deleteId = evt.target.getAttribute('data-memory-delete');

        if (saveId) {
          const field = el.querySelector(`input[data-memory-notes="${saveId}"]`);
          try {
            await this.api.patchPin(saveId, { notes: field.value });
            evt.target.textContent = 'Saved';
            await this.loadMemories();
          } catch (err) {
            console.error(err);
            evt.target.textContent = 'Failed';
          }
        } else if (deleteId) {
          try {
            await this.api.deletePin(deleteId);
          } catch (err) {
            console.error(err);
          }
          this._saveMemoryIds(this._memoryIds().filter((id) => id !== deleteId));
          popup.remove();
          await this.loadMemories();
        }
      });
    });

    this._hoverCursor('memory-pins');
  }

  _wireMemoryDrag() {
    const begin = (e) => {
      e.preventDefault(); // stop the map panning under the pointer
      this._drag = e.features[0].properties.id;
      this._dragMoved = false;
      this.map.getCanvas().style.cursor = 'grabbing';
      this.map.dragPan.disable();
    };

    // Coalesced to one update per painted frame: mousemove outruns the
    // compositor, so uncoalesced setData calls would be overwritten before
    // ever being displayed.
    const flush = () => {
      this._timers.dragFrame = null;
      if (!this._pendingLngLat || !this._drag) return;
      this._memories = window.CameraMemory.moveMemory(this._memories, this._drag, this._pendingLngLat);
      this._pendingLngLat = null;
      this._renderMemories();
    };

    const moveTo = (lngLat) => {
      if (!this._drag) return;
      this._dragMoved = true;
      this._pendingLngLat = lngLat;
      if (this._timers.dragFrame === null) {
        this._timers.dragFrame = requestAnimationFrame(flush);
      }
    };

    const end = async () => {
      if (!this._drag) return;
      const id = this._drag;
      if (this._timers.dragFrame !== null) {
        cancelAnimationFrame(this._timers.dragFrame);
        flush();
      }
      this._drag = null;
      this.map.dragPan.enable();
      this.map.getCanvas().style.cursor = '';

      if (!this._dragMoved) return;
      const moved = this._memories.find((m) => m.id === id);
      if (!moved) return;
      try {
        // lon/lat only - PATCH leaves tags alone, so the saved zoom survives.
        await this.api.patchPin(id, { lon: moved.lon, lat: moved.lat });
        this._showToast('Memory moved');
      } catch (err) {
        console.error('could not move memory', err);
        this._showToast('Could not move memory');
        await this.loadMemories(); // snap back to the stored position
      }
      this._refreshTargetState();
    };

    this._onLayer('mousedown', 'memory-pins', begin);
    this._on('mousemove', (e) => moveTo(e.lngLat));
    this._on('mouseup', end);

    this._onLayer('touchstart', 'memory-pins', (e) => {
      if (e.points.length !== 1) return; // leave two-finger gestures to the map
      begin(e);
    });
    this._on('touchmove', (e) => {
      if (!this._drag) return;
      e.preventDefault();
      moveTo(e.lngLat);
    });
    this._on('touchend', end);
    this._on('touchcancel', end);
  }

  /** Tear down the map and every listener/timer it installed. */
  remove() {
    for (const t of Object.values(this._timers)) if (t) clearTimeout(t);
    if (this._timers.dragFrame) cancelAnimationFrame(this._timers.dragFrame);
    for (const off of this._listeners) off();
    this._listeners = [];
    if (this.map) this.map.remove();
    this.container.innerHTML = '';
    this.container.classList.remove('maplibre-box', 'maplibre-box--compact');
  }
}

/* eslint-disable no-undef */
if (typeof module === 'object' && module.exports) {
  module.exports = { MapLibreBox, DEFAULT_VIEW };
}
if (typeof window !== 'undefined') {
  window.MapLibreBox = MapLibreBox;
  window.CameraMapLibreBox = { MapLibreBox, DEFAULT_VIEW };
}
