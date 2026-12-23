// Regression: the admin Contract section printed "nullnullnullnull" and "null".
// DOM replaceChildren() turns a null argument into the text "null" (el() filters
// nulls, replaceChildren does not), so a `cond ? node : null` passed straight to
// it shows up on the page. Found by /qa on 2026-12-16.
// Run from the repo root: node --test tests/*.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// Top-level arguments of every `.replaceChildren(` call in a source file.
function replaceChildrenArgs(src) {
  const out = [];
  const re = /\.replaceChildren\(/g;
  let m;
  while ((m = re.exec(src))) {
    let depth = 1, i = re.lastIndex, start = i, quote = null;
    const args = [];
    for (; i < src.length && depth > 0; i++) {
      const c = src[i];
      if (quote) { if (c === '\\') i++; else if (c === quote) quote = null; continue; }
      if (c === '"' || c === "'" || c === '`') quote = c;
      else if ('([{'.includes(c)) depth++;
      else if (')]}'.includes(c)) { depth--; if (depth === 0) args.push(src.slice(start, i)); }
      else if (c === ',' && depth === 1) { args.push(src.slice(start, i)); start = i + 1; }
    }
    out.push(...args.map((a) => a.trim()).filter(Boolean));
  }
  return out;
}

const mayBeNull = (arg) => arg === 'null' || /\?\s*null\s*:/.test(arg) || /\?[\s\S]*:\s*null$/.test(arg);

test('the checker spots a ternary null and ignores nulls inside objects', () => {
  assert.deepEqual(replaceChildrenArgs('b.replaceChildren(a, x ? y : null, f({ k: null }))').map(mayBeNull), [false, true, false]);
  assert.equal(mayBeNull('done ? null : btn("x", () => {})'), true);
});

for (const file of ['contract-admin.js', 'estimate-maker.js', 'money-admin.js', 'portal-admin.js']) {
  test(`${file} never hands replaceChildren a possible null`, () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'assets', 'admin', file), 'utf8');
    assert.deepEqual(replaceChildrenArgs(src).filter(mayBeNull), []);
  });
}
