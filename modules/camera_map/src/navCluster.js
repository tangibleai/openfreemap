// A MapLibre IControl adding a D-pad of pan arrows around a center cell
// holding the "remember this location" target toggle:
//
//         ↑
//     ←   ⊙   →
//         ↓
//
// Zoom is deliberately NOT here - the built-in NavigationControl provides
// +/- as its own separate widget, and this sits below it. MapLibre ships no
// pan control and no way to inject a button into NavigationControl, hence
// this custom one.

const PAN_STEP = 0.5; // fraction of the viewport moved per arrow press

// [key, label, title, gridRow, gridColumn]
const CLUSTER_BUTTONS = [
  ['north', '↑', 'Pan north', 1, 2],
  ['west', '←', 'Pan west', 2, 1],
  ['target', '', 'Remember this location', 2, 2],
  ['east', '→', 'Pan east', 2, 3],
  ['south', '↓', 'Pan south', 3, 2],
];

// Screen-space offsets as fractions of the viewport. Panning north moves the
// viewport up-screen, which is a NEGATIVE y in MapLibre's panBy coordinates.
const PAN_VECTORS = {
  north: [0, -1],
  south: [0, 1],
  west: [-1, 0],
  east: [1, 0],
};

class NavClusterControl {
  /**
   * @param {object} options
   * @param {number} options.step  fraction of the viewport per pan press
   * @param {function} options.onTargetClick  called when the center target
   *   button is pressed; receives the control so it can re-render state.
   */
  /**
   * @param {string} options.targetHint  hover text for the target button,
   *   e.g. "Ctrl+D to bookmark". Shown as the `title` so the shortcut is
   *   discoverable; the saved/unsaved state lives in `aria-label` instead,
   *   so screen readers still get it while the tooltip stays short.
   */
  constructor({ step = PAN_STEP, onTargetClick = null, targetHint = '' } = {}) {
    this.step = step;
    this.onTargetClick = onTargetClick;
    this.targetHint = targetHint;
    this._buttons = {};
  }

  _targetLabel(active) {
    return active ? 'Forget this location' : 'Remember this location';
  }

  onAdd(map) {
    this._map = map;
    this._container = document.createElement('div');
    // Deliberately NOT maplibregl-ctrl-group: that class fuses its children
    // into one seamless box, whereas these arrows are individually embossed
    // with gaps between them (see the .nav-cluster CSS in index.html).
    this._container.className = 'maplibregl-ctrl nav-cluster';

    for (const [key, label, title, row, column] of CLUSTER_BUTTONS) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = key === 'target' ? 'nav-cluster-btn nav-cluster-target' : 'nav-cluster-btn';
      button.textContent = label;
      button.title = key === 'target' ? this.targetHint || title : title;
      button.setAttribute('aria-label', title);
      button.style.gridArea = `${row} / ${column}`;
      button.addEventListener('click', () => this._handle(key));
      this._container.appendChild(button);
      this._buttons[key] = button;
    }

    return this._container;
  }

  _handle(key) {
    if (key === 'target') return this.onTargetClick && this.onTargetClick(this);

    const [dx, dy] = PAN_VECTORS[key];
    const canvas = this._map.getCanvas();
    this._map.panBy([dx * canvas.clientWidth * this.step, dy * canvas.clientHeight * this.step]);
  }

  // Greyed out until the current center is a saved memory, at which point
  // the button lights up to match the darkened center reticle.
  setTargetActive(active) {
    const button = this._buttons.target;
    if (!button) return;
    button.classList.toggle('is-active', !!active);
    // title stays the shortcut hint; the state goes to the accessible name.
    button.setAttribute('aria-label', this._targetLabel(!!active));
    button.setAttribute('aria-pressed', active ? 'true' : 'false');
  }

  onRemove() {
    this._container.remove();
    this._map = undefined;
  }
}

const CameraNavCluster = { NavClusterControl, CLUSTER_BUTTONS, PAN_VECTORS, PAN_STEP };

/* eslint-disable no-undef */
if (typeof module === 'object' && module.exports) {
  module.exports = CameraNavCluster;
}
if (typeof window !== 'undefined') {
  window.CameraNavCluster = CameraNavCluster;
}
