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
