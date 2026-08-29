const fs = require('fs');
const path = require('path');

// index.html loads these as plain <script> tags, which all share ONE global
// scope - so two files declaring the same top-level name is a redeclaration
// SyntaxError that silently kills the second file. That really happened
// (popups.js destructured `escapeHtml`, colliding with tooltip.js's own
// function), and the page came up missing a module with no obvious cause.
// This guards the whole class of mistake rather than that one instance.

const SRC = path.join(__dirname, '..');
const DECLARATION = /^(?:function|const|let|var|class)\s+([A-Za-z_$][\w$]*)/;
const DESTRUCTURE = /^const\s*\{([^}]*)\}/;

function topLevelNames(source) {
  const names = [];
  for (const line of source.split('\n')) {
    const declared = line.match(DECLARATION);
    if (declared) names.push(declared[1]);

    const destructured = line.match(DESTRUCTURE);
    if (destructured) {
      for (const part of destructured[1].split(',')) {
        const name = part.trim().split(':').pop().trim();
        if (name) names.push(name);
      }
    }
  }
  return names;
}

test('no two browser-loaded modules declare the same top-level name', () => {
  const files = fs
    .readdirSync(SRC)
    .filter((f) => f.endsWith('.js') && f !== 'browserBundle.js');

  const owners = new Map();
  const collisions = [];

  for (const file of files) {
    for (const name of topLevelNames(fs.readFileSync(path.join(SRC, file), 'utf8'))) {
      if (owners.has(name) && owners.get(name) !== file) {
        collisions.push(`${name}: ${owners.get(name)} and ${file}`);
      } else {
        owners.set(name, file);
      }
    }
  }

  expect(collisions).toEqual([]);
});

// THEME_FALLBACKS mirrors maplibre-box.css's light-theme tokens by hand:
// getComputedStyle().getPropertyValue() has no fallback mechanism, so a JS
// copy is the only way an embed survives a missing stylesheet. That copy
// cannot be shared across the CSS/JS boundary, but it can be checked - and
// silent drift here is exactly the class of bug (a pin rendering in a stale
// color, only when the stylesheet is late) the fallbacks exist to prevent.
test('THEME_FALLBACKS matches the light-theme tokens in maplibre-box.css', () => {
  const { THEME_FALLBACKS } = require('../mapLibreBox');
  const css = fs.readFileSync(path.join(SRC, 'maplibre-box.css'), 'utf8');
  // The first `.maplibre-box { ... }` block is the light-theme declaration;
  // the dark overrides live in a later prefers-color-scheme media block.
  const lightBlock = css.slice(css.indexOf('.maplibre-box {'));

  for (const [token, expected] of Object.entries(THEME_FALLBACKS)) {
    const declared = lightBlock.match(new RegExp(`\\${token}:\\s*([^;]+);`));
    expect(declared && declared[1].trim()).toBe(expected);
  }
});
