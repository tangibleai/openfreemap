// Popup markup for the two clickable pin kinds. Pure string builders with
// no DOM or MapLibre dependency, so they're unit-testable - MapLibreBox
// feeds the result to a maplibregl.Popup and delegates clicks off the
// data-* attributes these emit.

// Resolved lazily rather than destructured at module scope. Loaded as plain
// <script> tags these files share one global scope, so a top-level
// `const { escapeHtml } = ...` here collides with tooltip.js's own
// `function escapeHtml` and kills the whole file with a redeclaration
// SyntaxError. Looking the deps up inside the functions also means script
// order stops mattering.
function deps() {
  const cjs = typeof module === 'object' && module.exports;
  return {
    tooltip: cjs ? require('./tooltip') : window.CameraTooltip,
    memory: cjs ? require('./memory') : window.CameraMemory,
  };
}

// Camera details plus a note editor. Reuses the hover tooltip's body rather
// than formatting the same fields a second way.
function cameraPopupHTML(props) {
  const { tooltip } = deps();
  const esc = tooltip.escapeHtml;
  return `
    ${tooltip.tooltipHTML(props)}
    <div class="popup-notes">
      <textarea rows="3" data-pin-id="${esc(props.id)}">${esc(props.notes || '')}</textarea><br>
      <button data-save-notes="${esc(props.id)}">Save note</button>
    </div>
  `;
}

// A saved memory: its slot, an editable label, and a real anchor to the view
// it restores - clickable, right-click-copyable, shareable.
function memoryPopupHTML(props, url) {
  const { tooltip, memory } = deps();
  const esc = tooltip.escapeHtml;
  const id = esc(props.id);
  const slot = memory.memorySlotFromTags(props.tags) ?? '?';
  return `
    <div class="memory-popup">
      <div><strong>Memory ${esc(slot)}</strong></div>
      <label>Label<input type="text" data-memory-notes="${id}"
        value="${esc(props.notes || '')}"></label>
      <a class="memory-link" href="${esc(url)}">${esc(url)}</a>
      <div class="memory-actions">
        <button data-memory-save="${id}">Save label</button>
        <button data-memory-delete="${id}">Delete</button>
      </div>
    </div>
  `;
}

const CameraPopups = { cameraPopupHTML, memoryPopupHTML };

/* eslint-disable no-undef */
if (typeof module === 'object' && module.exports) {
  module.exports = CameraPopups;
}
if (typeof window !== 'undefined') {
  window.CameraPopups = CameraPopups;
}
