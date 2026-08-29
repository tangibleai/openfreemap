/**
 * @jest-environment jsdom
 * @jest-environment-options {"url": "https://od.proai.org/"}
 */

// The one _createMap() style-selection case that needs a REAL non-localhost
// origin - window.location's own setter won't accept a plain object and its
// property isn't configurable, so this can't be faked inside a test that
// already has a jsdom instance running (see mapLibreBox.test.js's "tile
// style selection" suite for the other three cases, which don't need this).
// Split into its own file, with its own minimal fake maplibregl.Map, rather
// than pulling in mapLibreBox.test.js's full FakeMap: this test never fires
// 'load', so it only needs enough of the map to survive construction.

require('../api')
require('../baseStyle')
require('../mapLibreBox')

class MinimalFakeMap {
  constructor(options) {
    this.options = options
    this.touchZoomRotate = { disableRotation() {} }
    this.keyboard = { disableRotation() {} }
  }

  addControl() {}
  on() {}
  off() {}
  remove() {}
}

beforeEach(() => {
  window.maplibregl = { Map: MinimalFakeMap, NavigationControl: class {} }
})

test(
  'with no tileHost, embedded on a domain that is not itself a tile server, ' +
    'the component wrongly assumes that domain IS the tile server',
  () => {
    expect(window.location.hostname).toBe('od.proai.org')

    const container = document.createElement('div')
    document.body.appendChild(container)
    // compact: true so construction doesn't need navCluster.js/memory.js's
    // globals - nothing here touches them, only the style-selection branch.
    const box = new window.MapLibreBox({ container, apiBase: 'http://api.test', compact: true })

    // This is the documented (if surprising) default, not a fix - a
    // third-party embedder MUST pass tileHost to avoid landing here. See the
    // `tileHost` entry in mapLibreBox.js's own Options doc block.
    expect(box.map.options.style).toEqual(window.CameraBaseStyle.selfHostedStyle('od.proai.org'))
  },
)
