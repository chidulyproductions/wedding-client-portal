// Run from the repo root: node --test tests/*.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const { summarize, level, objectNameFromUrl, report, BUDGET_BYTES, WARN_BYTES, MB } = require('../scripts/storage-watch.js');

const BASE = 'https://lfnlftxqdelcrmbceiob.supabase.co';

test('objectNameFromUrl: only our bucket URLs map to an object name', () => {
  assert.equal(objectNameFromUrl(BASE + '/storage/v1/object/public/client-audio/abc.mp3', BASE), 'abc.mp3');
  assert.equal(objectNameFromUrl(BASE + '/storage/v1/object/public/client-audio/abc.mp3?download=First%20Dance.mp3', BASE), 'abc.mp3');
  assert.equal(objectNameFromUrl(BASE + '/storage/v1/object/public/client-audio/a%20b.wav', BASE), 'a b.wav');
  assert.equal(objectNameFromUrl('https://evil.example/storage/v1/object/public/client-audio/abc.mp3', BASE), null);
  assert.equal(objectNameFromUrl(BASE + '/storage/v1/object/public/other-bucket/abc.mp3', BASE), null);
  assert.equal(objectNameFromUrl(null, BASE), null);
});

test('summarize: totals, and what no row points at', () => {
  const s = summarize(
    [{ name: 'a.mp3', size: 10 * MB }, { name: 'b.mp3', size: 5 * MB }, { name: 'junk.mp3', size: 2 * MB }, { name: 'nosize.mp3' }],
    new Set(['a.mp3', 'b.mp3', 'gone.mp3']));
  assert.equal(s.count, 4);
  assert.equal(s.totalBytes, 17 * MB);
  assert.deepEqual(s.unreferenced.map(o => o.name), ['junk.mp3', 'nosize.mp3']);
  assert.equal(s.unreferencedBytes, 2 * MB);
});

test('level: warns at 400 MB, over at the 500 MB budget', () => {
  assert.equal(BUDGET_BYTES, 500 * MB);
  assert.equal(level(0), 'ok');
  assert.equal(level(WARN_BYTES - 1), 'ok');
  assert.equal(level(WARN_BYTES), 'warn');
  assert.equal(level(BUDGET_BYTES - 1), 'warn');
  assert.equal(level(BUDGET_BYTES), 'over');
});

test('report: states usage against the budget and lists unreferenced files', () => {
  const text = report(summarize([{ name: 'a.mp3', size: 250 * MB }, { name: 'junk.mp3', size: 1 * MB }], ['a.mp3']));
  assert.match(text, /251\.0 MB of 500\.0 MB budget \(50%\), 2 file\(s\)/);
  assert.match(text, /Not referenced .*: 1 file\(s\), 1\.0 MB/);
  assert.match(text, /- junk\.mp3 \(1\.0 MB\)/);
  assert.doesNotMatch(text, /OVER BUDGET|warning line/);
  assert.match(report(summarize([{ name: 'a', size: 450 * MB }], ['a'])), /Past the 400\.0 MB warning line/);
  assert.match(report(summarize([{ name: 'a', size: 600 * MB }], ['a'])), /OVER BUDGET/);
});

test('withTotals: the budget check uses the exact totals, not the visible files', () => {
  const { withTotals, summarize, level, MB } = require('../scripts/storage-watch.js');
  const visible = summarize([{ name: 'a.mp3', size: 1 * MB }], new Set());
  const s = withTotals(visible, { count: 30, totalBytes: 450 * MB, unreferencedCount: 2, unreferencedBytes: 3 * MB });
  assert.equal(s.totalBytes, 450 * MB);
  assert.equal(level(s.totalBytes), 'warn');
  assert.equal(s.unreferenced.length, 1);   // names still come from what is visible
});

test('setup-files: its own 400 MB line, warning at 320 MB', () => {
  const { setupReport, level, SETUP_BUDGET_BYTES, SETUP_WARN_BYTES, MB } = require('../scripts/storage-watch.js');
  assert.equal(SETUP_BUDGET_BYTES, 400 * MB);
  assert.equal(level(SETUP_WARN_BYTES - 1, SETUP_BUDGET_BYTES, SETUP_WARN_BYTES), 'ok');
  assert.equal(level(SETUP_WARN_BYTES, SETUP_BUDGET_BYTES, SETUP_WARN_BYTES), 'warn');
  assert.equal(level(SETUP_BUDGET_BYTES, SETUP_BUDGET_BYTES, SETUP_WARN_BYTES), 'over');
  const t = { count: 3, totalBytes: 100 * MB, unreferencedCount: 1, unreferencedBytes: 2 * MB };
  assert.match(setupReport(t), /setup-files: 100\.0 MB of 400\.0 MB \(25%\), 3 file\(s\)/);
  assert.match(setupReport(t), /Not referenced by any floorplan or photo: 1 file\(s\), 2\.0 MB/);
  assert.match(setupReport({ ...t, totalBytes: 330 * MB }), /Past the 320\.0 MB warning line/);
  assert.match(setupReport({ ...t, totalBytes: 400 * MB }), /FULL/);
});

test('the 400 MB setup budget matches setup_upload_room() in the migration', () => {
  const fs = require('fs');
  const sql = fs.readFileSync(require('path').join(__dirname, '../supabase/migrations/20261215001500_setup_plan.sql'), 'utf8');
  assert.match(sql, /bucket_id = 'setup-files'\) < 400 \* 1048576/);
});
