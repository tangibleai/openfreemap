const {
  MAX_MEMORY_SLOTS,
  memorySlotTag,
  memorySlotFromTags,
  nextFreeSlot,
  parseMemoryCookie,
  serializeMemoryCookie,
  readMemoryCookie,
  memoryCookieAssignment,
  sameLocation,
  memoryAtLocation,
  moveMemory,
  memoryView,
  memoryUrl,
} = require('../memory');

describe('slot tags', () => {
  test('tag name matches the backend convention', () => {
    expect(memorySlotTag(0)).toBe('memory0');
    expect(memorySlotTag(9)).toBe('memory9');
  });

  test('reads the slot back out of a pin\'s tags', () => {
    expect(memorySlotFromTags({ memory: 'yes', memory3: 'yes' })).toBe(3);
    expect(memorySlotFromTags({ memory: 'yes', memory0: 'yes' })).toBe(0);
  });

  test('returns null for tags with no slot', () => {
    expect(memorySlotFromTags({ memory: 'yes' })).toBeNull();
    expect(memorySlotFromTags({})).toBeNull();
    expect(memorySlotFromTags()).toBeNull();
  });
});

describe('nextFreeSlot', () => {
  test('picks the lowest unused slot', () => {
    expect(nextFreeSlot([])).toBe(0);
    expect(nextFreeSlot([0, 1, 2])).toBe(3);
    expect(nextFreeSlot([1, 2])).toBe(0); // fills the gap
  });

  test('returns null when all ten slots are taken', () => {
    const all = Array.from({ length: MAX_MEMORY_SLOTS }, (_, i) => i);
    expect(nextFreeSlot(all)).toBeNull();
  });
});

describe('cookie round-trip', () => {
  test('serialize then parse returns the same ids', () => {
    const ids = ['aaa', 'bbb', 'ccc'];
    expect(parseMemoryCookie(serializeMemoryCookie(ids))).toEqual(ids);
  });

  test('caps the stored list at the slot count', () => {
    const many = Array.from({ length: 25 }, (_, i) => `id${i}`);
    expect(parseMemoryCookie(serializeMemoryCookie(many))).toHaveLength(MAX_MEMORY_SLOTS);
  });

  test('a missing or corrupt cookie degrades to an empty list', () => {
    expect(parseMemoryCookie(null)).toEqual([]);
    expect(parseMemoryCookie('')).toEqual([]);
    expect(parseMemoryCookie('not json')).toEqual([]);
    expect(parseMemoryCookie(encodeURIComponent('{"not":"an array"}'))).toEqual([]);
  });

  test('drops non-string entries rather than trusting them', () => {
    const raw = encodeURIComponent(JSON.stringify(['ok', 42, null, '']));
    expect(parseMemoryCookie(raw)).toEqual(['ok']);
  });

  test('readMemoryCookie picks its cookie out of a full cookie string', () => {
    const assignment = memoryCookieAssignment(['x', 'y']);
    const value = assignment.split(';')[0].split('=')[1];
    const cookieString = `other=1; ofm_camera_memories=${value}; another=2`;
    expect(readMemoryCookie(cookieString)).toEqual(['x', 'y']);
  });

  test('readMemoryCookie returns empty when the cookie is absent', () => {
    expect(readMemoryCookie('other=1; another=2')).toEqual([]);
    expect(readMemoryCookie('')).toEqual([]);
  });

  test('the cookie assignment is scoped and reasonably long-lived', () => {
    const assignment = memoryCookieAssignment(['x']);
    expect(assignment).toContain('path=/');
    expect(assignment).toContain('SameSite=Lax');
    expect(assignment).toMatch(/max-age=\d+/);
  });
});

describe('sameLocation / memoryAtLocation', () => {
  test('treats sub-meter differences as the same place', () => {
    expect(sameLocation({ lng: -117.08684, lat: 32.75364 }, { lng: -117.086841, lat: 32.753641 })).toBe(true);
  });

  test('treats a clearly different place as different', () => {
    expect(sameLocation({ lng: -117.08, lat: 32.75 }, { lng: -118.24, lat: 34.05 })).toBe(false);
  });

  test('handles missing operands', () => {
    expect(sameLocation(null, { lng: 0, lat: 0 })).toBe(false);
    expect(sameLocation({ lng: 0, lat: 0 }, undefined)).toBe(false);
  });

  test('finds the memory saved at the current center', () => {
    const memories = [
      { id: 'a', lon: -118.24, lat: 34.05 },
      { id: 'b', lon: -117.08684, lat: 32.75364 },
    ];
    expect(memoryAtLocation(memories, { lng: -117.08684, lat: 32.75364 }).id).toBe('b');
    expect(memoryAtLocation(memories, { lng: 0, lat: 0 })).toBeNull();
    expect(memoryAtLocation([], { lng: 0, lat: 0 })).toBeNull();
  });
});

describe('moveMemory', () => {
  const memories = [
    { id: 'a', lon: -118.24, lat: 34.05, tags: { memory: 'yes', memory0: 'yes', zoom: '12.00' }, notes: 'home' },
    { id: 'b', lon: -117.08, lat: 32.75, tags: { memory: 'yes', memory1: 'yes', zoom: '15.00' } },
  ];

  test('moves only the named memory', () => {
    const moved = moveMemory(memories, 'a', { lng: -120, lat: 35 });
    expect(moved[0]).toMatchObject({ id: 'a', lon: -120, lat: 35 });
    expect(moved[1]).toEqual(memories[1]);
  });

  test('preserves the saved zoom - dragging repositions, it does not rezoom', () => {
    const moved = moveMemory(memories, 'a', { lng: -120, lat: 35 });
    expect(moved[0].tags.zoom).toBe('12.00');
    expect(moved[0].tags).toEqual(memories[0].tags);
  });

  test('preserves every other field', () => {
    const moved = moveMemory(memories, 'a', { lng: -120, lat: 35 });
    expect(moved[0].notes).toBe('home');
  });

  test('does not mutate the input', () => {
    const before = JSON.parse(JSON.stringify(memories));
    moveMemory(memories, 'a', { lng: -120, lat: 35 });
    expect(memories).toEqual(before);
  });

  test('is a no-op for an unknown id', () => {
    expect(moveMemory(memories, 'nope', { lng: 0, lat: 0 })).toEqual(memories);
  });
});

describe('memoryView / memoryUrl', () => {
  const memory = { id: 'a', lon: -117.08684, lat: 32.75364, tags: { zoom: '12.05' } };

  test('restores the zoom the memory was saved at', () => {
    expect(memoryView(memory, 9)).toEqual({ lng: -117.08684, lat: 32.75364, zoom: 12.05 });
  });

  test('accepts zoom already flattened onto feature properties', () => {
    expect(memoryView({ lon: 1, lat: 2, zoom: '15.5' }, 9).zoom).toBe(15.5);
  });

  test('falls back when a memory has no saved zoom', () => {
    expect(memoryView({ lon: 1, lat: 2, tags: {} }, 9).zoom).toBe(9);
    expect(memoryView({ lon: 1, lat: 2 }, 9).zoom).toBe(9);
  });

  test('builds a shareable url carrying that view', () => {
    expect(memoryUrl('https://example.org/cameras/', memory, 9)).toBe(
      'https://example.org/cameras/?lng=-117.08684&lat=32.75364&zoom=12.05'
    );
  });
});
