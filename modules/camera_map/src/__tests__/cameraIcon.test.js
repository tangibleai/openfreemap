const { cameraIconSvg, cameraIconDataUri, cameraIconLayer, ICON_SIZE } = require('../cameraIcon');

// Pull the three points out of the triangle's `d="M x y L x y L x y Z"`.
function trianglePoints(svg) {
  const d = svg.match(/d="([^"]+)"/)[1];
  const nums = d.match(/-?[\d.]+/g).map(Number);
  return [
    { x: nums[0], y: nums[1] },
    { x: nums[2], y: nums[3] },
    { x: nums[4], y: nums[5] },
  ];
}

describe('cameraIconSvg', () => {
  test('embeds the given color into the icon', () => {
    const svg = cameraIconSvg('#e63946');
    expect(svg).toContain('#e63946');
    expect(svg).toContain('<svg');
  });

  test('is an isosceles triangle: the two sides from the apex are equal', () => {
    const [a, b, apex] = trianglePoints(cameraIconSvg('#000'));
    const len = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);
    expect(len(apex, a)).toBeCloseTo(len(apex, b), 6);
  });

  test('base faces up (north at rotation 0) and the apex points down/south', () => {
    const [a, b, apex] = trianglePoints(cameraIconSvg('#000'));
    // SVG y grows downward, so "up" is a smaller y. The two base corners
    // share the top edge; the apex sits below both of them.
    expect(a.y).toBeCloseTo(b.y, 6);
    expect(apex.y).toBeGreaterThan(a.y);
    // ...and the apex is horizontally centered between the base corners.
    expect(apex.x).toBeCloseTo((a.x + b.x) / 2, 6);
  });

  test('stays inside the viewBox so the stroke is not clipped', () => {
    const points = trianglePoints(cameraIconSvg('#000'));
    for (const { x, y } of points) {
      expect(x).toBeGreaterThanOrEqual(0);
      expect(y).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThanOrEqual(ICON_SIZE);
      expect(y).toBeLessThanOrEqual(ICON_SIZE);
    }
  });
});

describe('cameraIconDataUri', () => {
  test('produces a data: URI that decodes back to the SVG', () => {
    const uri = cameraIconDataUri('#457b9d');
    expect(uri.startsWith('data:image/svg+xml;charset=utf-8,')).toBe(true);
    const decoded = decodeURIComponent(uri.split(',')[1]);
    expect(decoded).toContain('#457b9d');
  });

  test('defaults to a color when none is given', () => {
    expect(cameraIconDataUri()).toContain(encodeURIComponent('#e63946'));
  });
});

describe('cameraIconLayer', () => {
  test('is a symbol layer on the given source', () => {
    const layer = cameraIconLayer('cameras', 'camera-icon');
    expect(layer.type).toBe('symbol');
    expect(layer.source).toBe('cameras');
    expect(layer.layout['icon-image']).toBe('camera-icon');
  });

  test('excludes cluster points and saved memory locations', () => {
    const layer = cameraIconLayer('cameras', 'camera-icon');
    expect(layer.filter).toEqual([
      'all',
      ['!', ['has', 'point_count']],
      ['!=', ['get', 'source'], 'memory'],
    ]);
  });

  test('rotates the icon by direction_deg, defaulting to 0 (north) when absent', () => {
    const layer = cameraIconLayer('cameras', 'camera-icon');
    expect(layer.layout['icon-rotate']).toEqual(['coalesce', ['get', 'direction_deg'], 0]);
  });
});
