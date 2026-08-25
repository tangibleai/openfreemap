/**
 * @jest-environment jsdom
 */
const { NavClusterControl, CLUSTER_BUTTONS, PAN_STEP } = require('../navCluster');

function fakeMap({ width = 800, height = 600 } = {}) {
  const calls = { panBy: [], zoomIn: 0, zoomOut: 0 };
  return {
    calls,
    getCanvas: () => ({ clientWidth: width, clientHeight: height }),
    panBy: (offset) => calls.panBy.push(offset),
    zoomIn: () => calls.zoomIn++,
    zoomOut: () => calls.zoomOut++,
  };
}

const byTitle = (el, title) => [...el.querySelectorAll('button')].find((b) => b.title === title);

describe('CLUSTER_BUTTONS layout', () => {
  test('leaves the center cell for the target toggle', () => {
    const center = CLUSTER_BUTTONS.find(([, , , row, col]) => row === 2 && col === 2);
    expect(center[0]).toBe('target');
  });

  test('places the four pan arrows around that center as a cross', () => {
    const at = (row, col) => CLUSTER_BUTTONS.find(([, , , r, c]) => r === row && c === col)[0];
    expect(at(1, 2)).toBe('north');
    expect(at(3, 2)).toBe('south');
    expect(at(2, 1)).toBe('west');
    expect(at(2, 3)).toBe('east');
  });

  test('holds only the arrows plus the target - zoom is a separate control', () => {
    expect(CLUSTER_BUTTONS).toHaveLength(5);
    const keys = CLUSTER_BUTTONS.map(([key]) => key);
    expect(keys).not.toContain('zoomIn');
    expect(keys).not.toContain('zoomOut');
  });

  test('leaves the corner cells empty so the cross shape reads clearly', () => {
    const cells = new Set(CLUSTER_BUTTONS.map(([, , , r, c]) => `${r}/${c}`));
    for (const corner of ['1/1', '1/3', '3/1', '3/3']) {
      expect(cells.has(corner)).toBe(false);
    }
  });

  test('every cell is unique', () => {
    const cells = CLUSTER_BUTTONS.map(([, , , r, c]) => `${r}/${c}`);
    expect(new Set(cells).size).toBe(cells.length);
  });
});

describe('NavClusterControl', () => {
  test('renders one button per cluster entry', () => {
    const el = new NavClusterControl().onAdd(fakeMap());
    expect(el.querySelectorAll('button')).toHaveLength(CLUSTER_BUTTONS.length);
  });

  test('is not a fused ctrl-group, so each button can be embossed separately', () => {
    const el = new NavClusterControl().onAdd(fakeMap());
    expect(el.className).toContain('maplibregl-ctrl');
    expect(el.className).not.toContain('maplibregl-ctrl-group');
  });

  test('north pans up-screen by a fraction of the viewport height', () => {
    const map = fakeMap({ width: 800, height: 600 });
    const el = new NavClusterControl().onAdd(map);
    byTitle(el, 'Pan north').click();
    expect(map.calls.panBy[0]).toEqual([0, -600 * PAN_STEP]);
  });

  test('opposite arrows produce exactly opposite offsets', () => {
    const map = fakeMap();
    const el = new NavClusterControl().onAdd(map);
    byTitle(el, 'Pan west').click();
    byTitle(el, 'Pan east').click();
    const [west, east] = map.calls.panBy;
    expect(west[0]).toBe(-east[0]);
  });

  test('the target button invokes the callback rather than moving the map', () => {
    const map = fakeMap();
    let calls = 0;
    const control = new NavClusterControl({ onTargetClick: () => calls++ });
    const el = control.onAdd(map);
    byTitle(el, 'Remember this location').click();
    expect(calls).toBe(1);
    expect(map.calls.panBy).toHaveLength(0);
  });

  test('a missing target callback is not an error', () => {
    const el = new NavClusterControl().onAdd(fakeMap());
    expect(() => byTitle(el, 'Remember this location').click()).not.toThrow();
  });

  test('setTargetActive toggles the styling and the accessible state', () => {
    const control = new NavClusterControl();
    const el = control.onAdd(fakeMap());
    const target = el.querySelector('.nav-cluster-target');

    expect(target.classList.contains('is-active')).toBe(false);

    control.setTargetActive(true);
    expect(target.classList.contains('is-active')).toBe(true);
    expect(target.getAttribute('aria-pressed')).toBe('true');
    expect(target.getAttribute('aria-label')).toBe('Forget this location');

    control.setTargetActive(false);
    expect(target.classList.contains('is-active')).toBe(false);
    expect(target.getAttribute('aria-pressed')).toBe('false');
    expect(target.getAttribute('aria-label')).toBe('Remember this location');
  });

  test('the target tooltip is the bookmark hint', () => {
    const control = new NavClusterControl({ targetHint: 'Ctrl+D to bookmark' });
    const el = control.onAdd(fakeMap());
    const target = el.querySelector('.nav-cluster-target');
    expect(target.title).toBe('Ctrl+D to bookmark');
  });

  test('the hint stays put while the state moves to the accessible name', () => {
    const control = new NavClusterControl({ targetHint: 'Ctrl+D to bookmark' });
    const el = control.onAdd(fakeMap());
    const target = el.querySelector('.nav-cluster-target');

    control.setTargetActive(true);
    // Tooltip keeps telling the user about the shortcut...
    expect(target.title).toBe('Ctrl+D to bookmark');
    // ...while screen readers still get the toggle state.
    expect(target.getAttribute('aria-label')).toBe('Forget this location');
  });

  test('falls back to the plain label when no hint is supplied', () => {
    const el = new NavClusterControl().onAdd(fakeMap());
    expect(el.querySelector('.nav-cluster-target').title).toBe('Remember this location');
  });

  test('step size is configurable', () => {
    const map = fakeMap({ width: 800, height: 600 });
    const el = new NavClusterControl({ step: 0.25 }).onAdd(map);
    byTitle(el, 'Pan east').click();
    expect(map.calls.panBy[0]).toEqual([200, 0]);
  });

  test('onRemove detaches the container', () => {
    const control = new NavClusterControl();
    const el = control.onAdd(fakeMap());
    document.body.appendChild(el);
    expect(document.querySelector('.nav-cluster')).not.toBeNull();
    control.onRemove();
    expect(document.querySelector('.nav-cluster')).toBeNull();
  });
});
