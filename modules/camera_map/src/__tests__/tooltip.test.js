const { compassPoint, formatHeading, tooltipHTML } = require('../tooltip');

describe('compassPoint', () => {
  test('maps cardinal bearings to their labels', () => {
    expect(compassPoint(0)).toBe('N');
    expect(compassPoint(90)).toBe('E');
    expect(compassPoint(180)).toBe('S');
    expect(compassPoint(270)).toBe('W');
  });

  test('maps intercardinal and secondary-intercardinal bearings', () => {
    expect(compassPoint(45)).toBe('NE');
    expect(compassPoint(135)).toBe('SE');
    expect(compassPoint(225)).toBe('SW');
    expect(compassPoint(315)).toBe('NW');
    expect(compassPoint(22.5)).toBe('NNE');
    expect(compassPoint(247.5)).toBe('WSW');
  });

  test('rounds to the nearest sector rather than truncating', () => {
    expect(compassPoint(11)).toBe('N'); // just under the N/NNE boundary
    expect(compassPoint(12)).toBe('NNE'); // just over it
    expect(compassPoint(350)).toBe('N'); // wraps back to N
  });

  test('normalizes out-of-range and negative bearings', () => {
    expect(compassPoint(360)).toBe('N');
    expect(compassPoint(450)).toBe('E');
    expect(compassPoint(-90)).toBe('W');
  });
});

describe('formatHeading', () => {
  test('renders degrees plus compass point', () => {
    expect(formatHeading(137)).toBe('137° (SE)');
    expect(formatHeading(0)).toBe('0° (N)');
  });

  test('rounds fractional degrees', () => {
    expect(formatHeading(89.6)).toBe('90° (E)');
  });

  test('reports unknown when there is no direction', () => {
    expect(formatHeading(null)).toBe('unknown');
    expect(formatHeading(undefined)).toBe('unknown');
  });

  test('normalizes a negative bearing (real OSM data has these)', () => {
    expect(formatHeading(-70)).toBe('290° (WNW)');
  });
});

describe('tooltipHTML', () => {
  test('always reports the facing direction', () => {
    expect(tooltipHTML({ direction_deg: 90 })).toContain('90° (E)');
    expect(tooltipHTML({})).toContain('unknown');
  });

  test('includes fields that are present', () => {
    const html = tooltipHTML({
      direction_deg: 45,
      manufacturer: 'Flock Safety',
      surveillance_type: 'ALPR',
      surveillance_zone: 'traffic',
      notes: 'behind the sign',
    });
    expect(html).toContain('Flock Safety');
    expect(html).toContain('ALPR');
    expect(html).toContain('traffic');
    expect(html).toContain('behind the sign');
  });

  test('omits rows for absent fields rather than rendering blanks', () => {
    const html = tooltipHTML({ direction_deg: 45 });
    expect(html).not.toContain('Manufacturer:');
    expect(html).not.toContain('Zone:');
    expect(html).not.toContain('Note:');
    expect(html).not.toContain('null');
  });

  test('links to the OSM node when there is an osm_id', () => {
    const html = tooltipHTML({ osm_id: 12345 });
    expect(html).toContain('https://www.openstreetmap.org/node/12345');
  });

  test('marks user-added pins that have no osm_id', () => {
    expect(tooltipHTML({})).toContain('user-added pin');
  });

  test('escapes HTML in user- and OSM-supplied values', () => {
    const html = tooltipHTML({ notes: '<img src=x onerror=alert(1)>' });
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;img');
  });
});
