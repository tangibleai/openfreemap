const { cameraPopupHTML, memoryPopupHTML } = require('../popups');

describe('cameraPopupHTML', () => {
  test('embeds the tooltip body plus a note editor keyed by pin id', () => {
    const html = cameraPopupHTML({ id: 'pin-1', direction_deg: 90, notes: 'by the sign' });
    expect(html).toContain('90° (E)');           // reuses tooltipHTML
    expect(html).toContain('data-pin-id="pin-1"');
    expect(html).toContain('data-save-notes="pin-1"');
    expect(html).toContain('by the sign');
  });

  test('escapes note text rather than injecting it', () => {
    const html = cameraPopupHTML({ id: 'x', notes: '<img src=x onerror=alert(1)>' });
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;img');
  });
});

describe('memoryPopupHTML', () => {
  const props = { id: 'm-1', tags: { memory: 'yes', memory3: 'yes' }, notes: 'home' };
  const url = 'https://example.org/cameras/?lng=1&lat=2&zoom=3';

  test('shows the slot, the label, and save/delete actions', () => {
    const html = memoryPopupHTML(props, url);
    expect(html).toContain('Memory 3');
    expect(html).toContain('value="home"');
    expect(html).toContain('data-memory-save="m-1"');
    expect(html).toContain('data-memory-delete="m-1"');
  });

  test('renders the view as a real anchor so it can be copied or shared', () => {
    const html = memoryPopupHTML(props, url);
    expect(html).toMatch(/<a class="memory-link" href="[^"]*lng=1[^"]*"/);
  });

  test('falls back to ? when the slot tag is absent', () => {
    expect(memoryPopupHTML({ id: 'x', tags: {} }, url)).toContain('Memory ?');
  });

  test('escapes a hostile label instead of injecting it', () => {
    const html = memoryPopupHTML({ id: 'x', tags: {}, notes: '"><script>bad()</script>' }, url);
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
  });
});
