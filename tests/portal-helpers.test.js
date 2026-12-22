// Run from the repo root: node --test tests/*.test.js
// Covers the pure helpers in portal-helpers.js that spotify-selections.html loads.
const test = require('node:test');
const assert = require('node:assert/strict');
const { saveErrorMessage, momentProgress, progressLabel, esc, jsArg, safeHttpUrl, adminViewUrl, adminGate } = require('../portal-helpers.js');
const vm = require('node:vm');

test('saveErrorMessage: offline wins over whatever the error says', () => {
  assert.equal(saveErrorMessage({ message: 'duplicate key' }, false), 'Offline — not saved');
});

test('saveErrorMessage: fetch failures read as a connection error in every browser', () => {
  for (const message of [
    'TypeError: Failed to fetch',                                   // Chrome
    'NetworkError when attempting to fetch resource.',              // Firefox
    'Load failed',                                                  // Safari
    'Network request failed',
  ]) {
    assert.equal(saveErrorMessage({ message }, true), 'Connection error — not saved', message);
  }
  assert.equal(saveErrorMessage('connection unavailable', true), 'Connection error — not saved');
});

test('saveErrorMessage: server-side errors never leak raw codes to the client', () => {
  assert.equal(saveErrorMessage({ code: '23505', message: 'duplicate key value violates unique constraint' }, true),
    'Save failed — try again');
  assert.equal(saveErrorMessage({ code: 'PGRST301' }, true), 'Save failed — try again');
  assert.equal(saveErrorMessage(undefined, true), 'Save failed — try again');
});

test('momentProgress: a saved link or an attached edit both count as selected', () => {
  assert.deepEqual(momentProgress([
    { hasLink: true },
    { hasAudio: true },                  // audio-only moment, no link
    { hasLink: true, hasAudio: true },   // edit with its Spotify backup — still one moment
    {},
  ]), { selected: 3, total: 4 });
});

test('momentProgress: removed and retired moments leave the program entirely', () => {
  assert.deepEqual(momentProgress([
    { hasLink: true },
    { removed: true, hasLink: true },    // removed after choosing — not in the program any more
    { removed: true },                   // e.g. the retired ceremony-exit, hidden by default
    {},
  ]), { selected: 1, total: 2 });
});

test('momentProgress: nothing to count', () => {
  assert.deepEqual(momentProgress([]), { selected: 0, total: 0 });
  assert.deepEqual(momentProgress(undefined), { selected: 0, total: 0 });
});

test('progressLabel wording', () => {
  assert.equal(progressLabel({ selected: 0, total: 18 }), '0 of 18 moments selected');
  assert.equal(progressLabel({ selected: 7, total: 18 }), '7 of 18 moments selected');
  assert.equal(progressLabel({ selected: 18, total: 18 }), 'All 18 moments selected');
  assert.equal(progressLabel({ selected: 0, total: 1 }), '0 of 1 moment selected');
  assert.equal(progressLabel({ selected: 1, total: 1 }), 'Your moment is selected');
  assert.equal(progressLabel({ selected: 0, total: 0 }), '');
});

test('esc: markup in a stored note renders as text', () => {
  assert.equal(esc('<img src=x onerror=alert(1)>'), '&lt;img src=x onerror=alert(1)&gt;');
  assert.equal(esc('</textarea><script>x</script>'), '&lt;/textarea&gt;&lt;script&gt;x&lt;/script&gt;');
  assert.equal(esc('a "quoted" & \'single\''), 'a &quot;quoted&quot; &amp; &#39;single&#39;');
  assert.equal(esc(null), '');
  assert.equal(esc(undefined), '');
  assert.equal(esc(42), '42');
});

// Decode the entities the way the HTML parser does for an attribute value.
const decodeAttr = s => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

test('jsArg: an inline handler receives the exact original string, quotes and all', () => {
  for (const value of ["O'Brien & Sons", 'say "hi"', "'); alert(1); ('", '</script><b>', 'back\\slash', 'line\nbreak']) {
    const attr = jsArg(value);
    assert.doesNotMatch(attr, /["<>]/, 'nothing that could end the attribute or open a tag');
    let received;
    vm.runInNewContext('fn(' + decodeAttr(attr) + ')', { fn: v => { received = v; } });
    assert.equal(received, value);
  }
});

test('safeHttpUrl: only absolute http(s) links survive', () => {
  assert.equal(safeHttpUrl('https://www.dropbox.com/scl/fo/abc?dl=0'), 'https://www.dropbox.com/scl/fo/abc?dl=0');
  assert.equal(safeHttpUrl('  http://example.com/x  '), 'http://example.com/x');
  for (const bad of ['javascript:alert(1)', ' JavaScript:alert(1)', 'data:text/html,<script>1</script>', 'vbscript:x', '/relative/path', 'not a url', '', null, undefined]) {
    assert.equal(safeHttpUrl(bad), '', String(bad));
  }
});

// ── batch fixes, 2026-12-13 ──
const { orderCustomDefs, withTimeout } = require('../portal-helpers.js');
const def = (id, anchor) => ({ section_id: 'custom-def-' + id, anchor_before: anchor || null });

test('orderCustomDefs: a moment anchored before another custom moment comes after it', () => {
  const out = orderCustomDefs([def('custom-2', 'custom-1'), def('custom-1', 'first-dance')]);
  assert.deepEqual(out.map(r => r.section_id), ['custom-def-custom-1', 'custom-def-custom-2']);
});

test('orderCustomDefs: chains resolve and unrelated rows keep their order', () => {
  const out = orderCustomDefs([def('c3', 'c2'), def('x'), def('c2', 'c1'), def('c1')]);
  assert.deepEqual(out.map(r => r.section_id), ['custom-def-x', 'custom-def-c1', 'custom-def-c2', 'custom-def-c3']);
});

test('orderCustomDefs: a cycle or a missing anchor never drops a row', () => {
  const out = orderCustomDefs([def('a', 'b'), def('b', 'a'), def('c', 'gone')]);
  assert.equal(out.length, 3);
  assert.deepEqual(new Set(out.map(r => r.section_id)), new Set(['custom-def-a', 'custom-def-b', 'custom-def-c']));
});

test('withTimeout: a promise that settles in time passes through', async () => {
  assert.equal(await withTimeout(Promise.resolve(7), 50), 7);
});

test('withTimeout: a hung promise rejects so the pill can show an error', async () => {
  await assert.rejects(withTimeout(new Promise(() => {}), 20), /timed out/);
});

test('saveErrorMessage: a timeout reads as a connection error', () => {
  assert.equal(saveErrorMessage(new Error('Save timed out'), true), 'Connection error — not saved');
});

test('withTimeout: on timeout it calls onTimeout so the request can be aborted', async () => {
  let aborted = false;
  await assert.rejects(withTimeout(new Promise(() => {}), 10, () => { aborted = true; }), /timed out/);
  assert.equal(aborted, true);
});

test('adminViewUrl: every active wedding opens its Home preview, portal on or off', () => {
  assert.equal(adminViewUrl({ id: 'a b&c', portal_on: true, deleted_at: null }, '/music?x'), '/home?w=a%20b%26c');
  assert.equal(adminViewUrl({ id: 'c1', portal_on: false, deleted_at: null }, '/music?x'), '/home?w=c1');
});

test('adminViewUrl: archived weddings keep the music page', () => {
  assert.equal(adminViewUrl({ id: 'c1', portal_on: false, deleted_at: '2026-01-01' }, '/music?x'), '/music?x');
  assert.equal(adminViewUrl({ id: 'c1', portal_on: true, deleted_at: '2026-01-01' }, '/music?x'), '/music?x');
});

test('adminGate: an admin gets the dashboard', () => {
  assert.deepEqual(adminGate({ data: true, error: null }, 'chris@x.test', false), { show: 'dashboard' });
});

test('adminGate: any other account is told which one it is, never an empty client list', () => {
  for (const data of [false, null, undefined, 'true']) {
    const g = adminGate({ data, error: null }, 'planner@x.test', false);
    assert.equal(g.show, 'login');
    assert.match(g.message, /signed in as planner@x\.test/);
    assert.match(g.message, /isn't an admin/);
  }
  assert.equal(adminGate({ data: false, error: null }, 'planner@x.test', true).show, 'login', 'account switched in another tab');
  assert.doesNotMatch(adminGate({ data: false, error: null }, undefined, false).message, /undefined/);
});

test('adminGate: a failed check says so, and never closes an open dashboard', () => {
  const g = adminGate({ data: null, error: { message: 'Failed to fetch' } }, 'chris@x.test', false);
  assert.equal(g.show, 'login');
  assert.match(g.message, /Refresh to try again/);
  assert.doesNotMatch(g.message, /isn't an admin/);
  assert.deepEqual(adminGate({ data: null, error: { message: 'x' } }, 'chris@x.test', true), { show: 'unchanged' });
});
