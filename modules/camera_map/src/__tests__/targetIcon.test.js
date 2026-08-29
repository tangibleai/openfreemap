const { TARGET_SIZE, targetSvg, targetDataUri, memoryLayer } = require('../targetIcon');

function circles(svg) {
  return [...svg.matchAll(/<circle[^>]*>/g)].map((m) => m[0]);
}

function attr(tag, name) {
  const match = tag.match(new RegExp(`${name}="([^"]*)"`));
  return match ? match[1] : null;
}

describe('targetSvg', () => {
  const svg = targetSvg({ fill: 'rgba(31,111,235,0.3)', ring: '#1f6feb' });

  test('draws exactly two concentric circles', () => {
    const found = circles(svg);
    expect(found).toHaveLength(2);
    const [inner, outer] = found;
    // Concentric: same center.
    expect(attr(inner, 'cx')).toBe(attr(outer, 'cx'));
    expect(attr(inner, 'cy')).toBe(attr(outer, 'cy'));
  });

  test('the inner disc is filled and smaller than the outer ring', () => {
    const [inner, outer] = circles(svg);
    expect(Number(attr(inner, 'r'))).toBeLessThan(Number(attr(outer, 'r')));
    expect(attr(inner, 'fill')).toBe('rgba(31,111,235,0.3)');
  });

  test('the outer circle is a thin unfilled ring', () => {
    const [, outer] = circles(svg);
    expect(attr(outer, 'fill')).toBe('none');
    expect(attr(outer, 'stroke')).toBe('#1f6feb');
    expect(Number(attr(outer, 'stroke-width'))).toBeLessThanOrEqual(2);
  });

  test('the ring stays inside the viewBox so its stroke is not clipped', () => {
    const [, outer] = circles(svg);
    const c = Number(attr(outer, 'cx'));
    const r = Number(attr(outer, 'r'));
    const strokeWidth = Number(attr(outer, 'stroke-width'));
    expect(r + strokeWidth / 2).toBeLessThanOrEqual(c);
  });

  test('size is configurable and centers correctly', () => {
    const big = targetSvg({ fill: '#000', ring: '#000', size: 40 });
    expect(big).toContain('width="40"');
    const [inner] = circles(big);
    expect(Number(attr(inner, 'cx'))).toBe(20);
  });

  test('defaults to the shared target size', () => {
    expect(targetSvg({ fill: '#000', ring: '#000' })).toContain(`width="${TARGET_SIZE}"`);
  });
});

describe('targetDataUri', () => {
  test('encodes the svg into a data URI', () => {
    const uri = targetDataUri({ fill: '#abcdef', ring: '#123456' });
    expect(uri.startsWith('data:image/svg+xml;charset=utf-8,')).toBe(true);
    expect(decodeURIComponent(uri.split(',')[1])).toContain('#abcdef');
  });
});

// memoryLayer takes its colors from the caller's resolved theme; these are
// the light-theme values from maplibre-box.css.
const THEME = { text: '#b5179e', halo: '#f8fafb' };

describe('memoryLayer', () => {
  test('is a symbol layer bound to the given source and image', () => {
    const layer = memoryLayer('memories', 'target-icon', THEME);
    expect(layer.type).toBe('symbol');
    expect(layer.source).toBe('memories');
    expect(layer.layout['icon-image']).toBe('target-icon');
  });

  test('labels each memory with its slot', () => {
    const layer = memoryLayer('memories', 'target-icon', THEME);
    expect(layer.layout['text-field']).toEqual(['coalesce', ['get', 'slot_label'], '']);
  });

  test('has a distinct id from the camera pin layer', () => {
    expect(memoryLayer('memories', 'target-icon', THEME).id).toBe('memory-pins');
  });
});
