const { PUBLIC_STYLE_URL, selfHostedStyle, MAP_INTERACTION_OPTIONS } = require('../baseStyle');

describe('selfHostedStyle', () => {
  test('points glyphs and the vector source at the given domain', () => {
    const style = selfHostedStyle('map.totalgood.org');
    expect(style.glyphs).toBe('https://map.totalgood.org/fonts/{fontstack}/{range}.pbf');
    expect(style.sources.ofm.url).toBe('https://map.totalgood.org/planet');
  });

  test('is a valid-shaped MapLibre style with no sprite dependency', () => {
    const style = selfHostedStyle('example.com');
    expect(style.version).toBe(8);
    expect(style.sprite).toBeUndefined();
    expect(Array.isArray(style.layers)).toBe(true);
    expect(style.layers.length).toBeGreaterThan(0);
  });

  test('every non-background layer reads from the ofm source', () => {
    const style = selfHostedStyle('example.com');
    for (const layer of style.layers) {
      if (layer.type === 'background') continue;
      expect(layer.source).toBe('ofm');
    }
  });
});

describe('MAP_INTERACTION_OPTIONS', () => {
  test('locks pitch/rotation for a flat, north-up view', () => {
    expect(MAP_INTERACTION_OPTIONS.pitch).toBe(0);
    expect(MAP_INTERACTION_OPTIONS.maxPitch).toBe(0);
    expect(MAP_INTERACTION_OPTIONS.dragRotate).toBe(false);
    expect(MAP_INTERACTION_OPTIONS.touchPitch).toBe(false);
    expect(MAP_INTERACTION_OPTIONS.pitchWithRotate).toBe(false);
  });

  test('enables cooperative gestures so a plain scroll scrolls the page', () => {
    // Without this, a two-finger swipe over the map is swallowed as a zoom
    // and the (taller-than-viewport) page cannot be scrolled past the map.
    expect(MAP_INTERACTION_OPTIONS.cooperativeGestures).toBe(true);
  });

  test('leaves scrollZoom enabled so ctrl/cmd+scroll still zooms', () => {
    expect(MAP_INTERACTION_OPTIONS.scrollZoom).toBeUndefined();
  });
});

test('PUBLIC_STYLE_URL is the tiles.openfreemap.org positron style', () => {
  expect(PUBLIC_STYLE_URL).toBe('https://tiles.openfreemap.org/styles/positron');
});

describe('style validity', () => {
  // The style is hand-written rather than fetched, so nothing else would
  // catch a typo'd paint property or a malformed expression until it silently
  // dropped a layer in a real browser. This runs MapLibre's own validator.
  test('passes the MapLibre style specification', () => {
    const { validateStyleMin } = require('@maplibre/maplibre-gl-style-spec');
    const errors = validateStyleMin(selfHostedStyle('map.totalgood.org'));
    expect(errors.map((e) => e.message)).toEqual([]);
  });

  test('every layer id is unique', () => {
    const ids = selfHostedStyle('example.com').layers.map((l) => l.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  test('only uses font stacks the /fonts endpoint actually serves', () => {
    // "Noto Sans Medium" is NOT one of them - asking for it 404s and the
    // labels silently disappear.
    const served = new Set(['Noto Sans Regular', 'Noto Sans Bold', 'Noto Sans Italic']);
    for (const layer of selfHostedStyle('example.com').layers) {
      for (const font of layer.layout?.['text-font'] ?? []) {
        expect(served).toContain(font);
      }
    }
  });
});

describe('map detail', () => {
  const layers = selfHostedStyle('example.com').layers;
  const byId = (id) => layers.find((l) => l.id === id);
  const sourceLayers = new Set(layers.map((l) => l['source-layer']).filter(Boolean));

  // The map used to render roads with no names on them, because street names
  // live in `transportation_name` - a different source-layer from the
  // `transportation` geometry, so drawing the roads does not draw the labels.
  test('labels streets from the transportation_name source-layer', () => {
    const roads = byId('road-labels');
    expect(roads['source-layer']).toBe('transportation_name');
    expect(roads.layout['symbol-placement']).toBe('line');
  });

  test('labels places, water and points of interest', () => {
    expect(sourceLayers).toContain('place');
    expect(sourceLayers).toContain('water_name');
    expect(sourceLayers).toContain('poi');
  });

  test('draws a road hierarchy, each class with a casing under its fill', () => {
    for (const id of ['road-motorway', 'road-major', 'road-minor', 'road-path']) {
      expect(byId(id)).toBeDefined();
      expect(byId(`${id}-casing`)).toBeDefined();
      // The casing has to be painted first or it would cover the fill.
      expect(layers.indexOf(byId(`${id}-casing`))).toBeLessThan(layers.indexOf(byId(id)));
    }
  });

  test('paints every label above every piece of geometry', () => {
    const lastGeometry = Math.max(
      ...layers.filter((l) => l.type !== 'symbol').map((l) => layers.indexOf(l))
    );
    const firstLabel = Math.min(
      ...layers.filter((l) => l.type === 'symbol').map((l) => layers.indexOf(l))
    );
    expect(firstLabel).toBeGreaterThan(lastGeometry);
  });

  // Verified against a real tile from this server: every labelled layer
  // carries `name` and the normalized `name_en`, but `name:en` exists only on
  // `place` - reading it everywhere would have silently labelled nothing in
  // English outside city names.
  test('labels in English, falling back to the local name', () => {
    for (const layer of layers.filter((l) => l.type === 'symbol')) {
      const field = layer.layout['text-field'];
      expect(field[0]).toBe('coalesce');
      expect(field.slice(1, 3)).toEqual([['get', 'name_en'], ['get', 'name']]);
    }
  });

  // `transportation_name` mixes named streets with ref-only motorway junction
  // rows; both are wanted, but a feature with neither must not take up a slot
  // in the label collision budget.
  test('road labels fall through to the route number and skip empty rows', () => {
    const roads = byId('road-labels');
    expect(roads.layout['text-field']).toEqual([
      'coalesce', ['get', 'name_en'], ['get', 'name'], ['get', 'ref'],
    ]);
    expect(roads.filter).toEqual(['any', ['has', 'name'], ['has', 'ref']]);
  });

  // The busiest layers are held back so a zoomed-out view stays a map rather
  // than a smear. Tiles stop at z14 and MapLibre overzooms above that, so a
  // minzoom past 14 is legitimate - it just reuses the z14 tile.
  test('holds the densest layers back to high zoom', () => {
    expect(byId('building').minzoom).toBeGreaterThanOrEqual(13);
    expect(byId('poi-labels').minzoom).toBeGreaterThanOrEqual(15);
    expect(byId('road-labels').minzoom).toBeGreaterThanOrEqual(13);
    // Motorways, by contrast, have to be visible at country scale.
    expect(byId('road-motorway').minzoom).toBeLessThanOrEqual(6);
  });
});
