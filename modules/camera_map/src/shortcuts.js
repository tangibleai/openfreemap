// Keyboard shortcut matching for the "remember this location" action, so
// Ctrl+D (Cmd+D on macOS) also saves a map memory.
//
// These predicates only decide whether the keystroke is interesting. The
// listener in index.html deliberately does NOT preventDefault() - the
// browser's own bookmark dialog still opens as the user expects, and the
// memory save happens alongside it rather than replacing it.
//
// Pure predicates over event-shaped objects - no DOM, no listeners - so the
// matching rules are unit-testable; index.html attaches the actual listener.
//
// Only the plain Ctrl/Cmd+D combination is claimed. Ctrl+Shift+D is left
// alone deliberately: in Chrome and Firefox that means "bookmark all tabs",
// a different intent that this page has no equivalent for.

const SHORTCUT_KEY = 'd';

function isEditableTarget(target) {
  if (!target) return false;
  if (target.isContentEditable) return true;
  const tag = String(target.tagName || '').toUpperCase();
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}

// ctrlKey OR metaKey covers the browser-dependent half of this: Windows and
// Linux browsers bookmark on Ctrl+D, macOS on Cmd+D.
function isMemoryShortcut(event) {
  if (!event || event.repeat) return false;
  if (!(event.ctrlKey || event.metaKey)) return false;
  if (event.altKey || event.shiftKey) return false;
  return String(event.key || '').toLowerCase() === SHORTCUT_KEY;
}

// The listener should act only when the shortcut matches AND the user isn't
// typing - otherwise the key would be stolen from the note/label fields.
function shouldHandleShortcut(event) {
  return isMemoryShortcut(event) && !isEditableTarget(event.target);
}

// How to spell the shortcut for this platform when telling the user about it.
function shortcutLabel(platform) {
  return /mac|iphone|ipad|ipod/i.test(String(platform || '')) ? '⌘D' : 'Ctrl+D';
}

// Hover text shown on both the map's center reticle and the target button.
function bookmarkHint(platform) {
  return `${shortcutLabel(platform)} to bookmark`;
}

const CameraShortcuts = {
  SHORTCUT_KEY,
  isEditableTarget,
  isMemoryShortcut,
  shouldHandleShortcut,
  shortcutLabel,
  bookmarkHint,
};

/* eslint-disable no-undef */
if (typeof module === 'object' && module.exports) {
  module.exports = CameraShortcuts;
}
if (typeof window !== 'undefined') {
  window.CameraShortcuts = CameraShortcuts;
}
