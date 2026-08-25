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
