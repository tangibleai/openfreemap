const {
  isEditableTarget,
  isMemoryShortcut,
  shouldHandleShortcut,
  shortcutLabel,
  bookmarkHint,
} = require('../shortcuts');

// Event-shaped plain object with sensible defaults.
const ev = (over = {}) => ({
  key: 'd',
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  shiftKey: false,
  repeat: false,
  target: null,
  ...over,
});

describe('isMemoryShortcut', () => {
  test('matches Ctrl+D (Windows/Linux)', () => {
    expect(isMemoryShortcut(ev({ ctrlKey: true }))).toBe(true);
  });

  test('matches Cmd+D (macOS)', () => {
    expect(isMemoryShortcut(ev({ metaKey: true }))).toBe(true);
  });

  test('matches regardless of key letter case', () => {
    expect(isMemoryShortcut(ev({ ctrlKey: true, key: 'D' }))).toBe(true);
  });

  test('requires a modifier - bare "d" is just typing', () => {
    expect(isMemoryShortcut(ev())).toBe(false);
  });

  test('requires the d key', () => {
    expect(isMemoryShortcut(ev({ ctrlKey: true, key: 's' }))).toBe(false);
  });

  test('ignores Ctrl+Shift+D - that is "bookmark all tabs", a different action', () => {
    expect(isMemoryShortcut(ev({ ctrlKey: true, shiftKey: true }))).toBe(false);
  });

  test('ignores Ctrl+Alt+D', () => {
    expect(isMemoryShortcut(ev({ ctrlKey: true, altKey: true }))).toBe(false);
  });

  test('ignores auto-repeat so holding the keys saves only once', () => {
    expect(isMemoryShortcut(ev({ ctrlKey: true, repeat: true }))).toBe(false);
  });

  test('tolerates a missing or malformed event', () => {
    expect(isMemoryShortcut(null)).toBe(false);
    expect(isMemoryShortcut(undefined)).toBe(false);
    expect(isMemoryShortcut({ ctrlKey: true })).toBe(false); // no key
  });
});

describe('isEditableTarget', () => {
  test('detects form fields the user might be typing in', () => {
    expect(isEditableTarget({ tagName: 'INPUT' })).toBe(true);
    expect(isEditableTarget({ tagName: 'TEXTAREA' })).toBe(true);
    expect(isEditableTarget({ tagName: 'SELECT' })).toBe(true);
  });

  test('detects contenteditable elements', () => {
    expect(isEditableTarget({ tagName: 'DIV', isContentEditable: true })).toBe(true);
  });

  test('is false for ordinary elements and for nothing at all', () => {
    expect(isEditableTarget({ tagName: 'DIV' })).toBe(false);
    expect(isEditableTarget({ tagName: 'CANVAS' })).toBe(false);
    expect(isEditableTarget(null)).toBe(false);
  });

  test('is case-insensitive about the tag name', () => {
    expect(isEditableTarget({ tagName: 'input' })).toBe(true);
  });
});

describe('shouldHandleShortcut', () => {
  test('handles the shortcut over the map', () => {
    expect(shouldHandleShortcut(ev({ ctrlKey: true, target: { tagName: 'CANVAS' } }))).toBe(true);
  });

  test('does NOT steal the key while typing in the memory label field', () => {
    expect(shouldHandleShortcut(ev({ ctrlKey: true, target: { tagName: 'INPUT' } }))).toBe(false);
  });

  test('does NOT steal the key while typing a camera note', () => {
    expect(shouldHandleShortcut(ev({ ctrlKey: true, target: { tagName: 'TEXTAREA' } }))).toBe(false);
  });

  test('does nothing for an unrelated key press', () => {
    expect(shouldHandleShortcut(ev({ key: 'x', target: { tagName: 'CANVAS' } }))).toBe(false);
  });
});

describe('shortcutLabel', () => {
  test('uses the command symbol on Apple platforms', () => {
    expect(shortcutLabel('MacIntel')).toBe('⌘D');
    expect(shortcutLabel('iPhone')).toBe('⌘D');
  });

  test('uses Ctrl elsewhere', () => {
    expect(shortcutLabel('Win32')).toBe('Ctrl+D');
    expect(shortcutLabel('Linux x86_64')).toBe('Ctrl+D');
  });

  test('falls back to Ctrl when the platform is unknown', () => {
    expect(shortcutLabel(undefined)).toBe('Ctrl+D');
    expect(shortcutLabel('')).toBe('Ctrl+D');
  });
});

describe('bookmarkHint', () => {
  test('reads as bookmark guidance using the platform shortcut', () => {
    expect(bookmarkHint('Win32')).toBe('Ctrl+D to bookmark');
    expect(bookmarkHint('MacIntel')).toBe('⌘D to bookmark');
  });
});
