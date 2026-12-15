#!/usr/bin/env node
/**
 * scripts/storage-watch.js
 *
 * Reports how full the `client-audio` bucket is against its 500 MB budget
 * (Chris's call, 2026-11-04) and how much of it no wedding_selections row
 * points at. Also the Setup Plan's `setup-files` bucket against its 400 MB
 * (the rest of the free plan's 1 GB; setup_upload_room() refuses uploads
 * past it), from setup_files_usage(). Run daily by
 * .github/workflows/storage-watch.yml.
 *
 * Exit code: 0 under the warning line, 1 at or over it. A failed scheduled run
 * is what makes GitHub send the notification email.
 *
 * Read-only. Uses the public anon key, the same one in the pages. The totals
 * (what the budget check uses) come from the client_audio_usage() database
 * function, which counts every file. The public key can't list switched-on
 * weddings' folders or read their rows, so the list of unreferenced file
 * names below covers only what it can see. It never uploads, deletes or
 * writes anything.
 *
 *   SUPABASE_ANON_KEY=... node scripts/storage-watch.js
 */

const SUPABASE_URL = process.env.SUPABASE_URL || 'https://lfnlftxqdelcrmbceiob.supabase.co';
const BUCKET = 'client-audio';
const MB = 1024 * 1024;
const BUDGET_BYTES = 500 * MB;
const WARN_BYTES = 400 * MB;   // 80% of budget: room to clean up before it fills
const PAGE = 1000;
const SETUP_BUDGET_BYTES = 400 * MB;
const SETUP_WARN_BYTES = 320 * MB;

// ── Pure logic (tested in tests/storage-watch.test.js) ──

// Totals for a list of objects ({ name, size }), split by whether any
// audio_url points at them. `referencedNames` holds object names (not URLs).
function summarize(objects, referencedNames) {
  const refs = referencedNames instanceof Set ? referencedNames : new Set(referencedNames || []);
  let totalBytes = 0, unreferencedBytes = 0;
  const unreferenced = [];
  for (const o of objects || []) {
    const size = Number(o.size) || 0;
    totalBytes += size;
    if (!refs.has(o.name)) { unreferencedBytes += size; unreferenced.push(o); }
  }
  return { count: (objects || []).length, totalBytes, unreferenced, unreferencedBytes };
}

// 'ok' | 'warn' | 'over'. 'warn' and 'over' both fail the run.
function level(totalBytes, budget = BUDGET_BYTES, warn = WARN_BYTES) {
  if (totalBytes >= budget) return 'over';
  if (totalBytes >= warn) return 'warn';
  return 'ok';
}

// The setup-files lines: totals only (its files are private, so names stay out of the log).
function setupReport(t) {
  const pct = Math.round(100 * t.totalBytes / SETUP_BUDGET_BYTES);
  const lines = [
    `setup-files: ${formatMB(t.totalBytes)} of ${formatMB(SETUP_BUDGET_BYTES)} (${pct}%), ${t.count} file(s).`,
    `Not referenced by any floorplan or photo: ${t.unreferencedCount} file(s), ${formatMB(t.unreferencedBytes)}.`,
  ];
  const l = level(t.totalBytes, SETUP_BUDGET_BYTES, SETUP_WARN_BYTES);
  if (l === 'over') lines.push('FULL. Uploads to the Setup page are refused until files are deleted.');
  else if (l === 'warn') lines.push(`Past the ${formatMB(SETUP_WARN_BYTES)} warning line.`);
  return lines.join('\n');
}

// Object name inside the bucket for a stored audio_url, or null if the URL is
// not one of ours. Mirrors audioPathFromUrl in spotify-selections.html.
function objectNameFromUrl(url, supabaseUrl = SUPABASE_URL) {
  const prefix = supabaseUrl + '/storage/v1/object/public/' + BUCKET + '/';
  if (typeof url !== 'string' || !url.startsWith(prefix)) return null;
  try { return decodeURIComponent(url.slice(prefix.length).split('?')[0]); } catch (e) { return null; }
}

function formatMB(bytes) {
  return (bytes / MB).toFixed(1) + ' MB';
}

function report(summary) {
  const pct = Math.round(100 * summary.totalBytes / BUDGET_BYTES);
  const lines = [
    `client-audio: ${formatMB(summary.totalBytes)} of ${formatMB(BUDGET_BYTES)} budget (${pct}%), ${summary.count} file(s).`,
    `Not referenced by any wedding_selections row: ${summary.unreferencedCount ?? summary.unreferenced.length} file(s), ${formatMB(summary.unreferencedBytes)}.`,
  ];
  if (summary.unreferenced.length) {
    lines.push('Unreferenced files visible to the public key (likely junk, or orphans from a failed save; check before deleting):');
    for (const o of summary.unreferenced.slice(0, 50)) lines.push(`  - ${o.name} (${formatMB(Number(o.size) || 0)})`);
    if (summary.unreferenced.length > 50) lines.push(`  …and ${summary.unreferenced.length - 50} more`);
  }
  const l = level(summary.totalBytes);
  if (l === 'over') lines.push(`OVER BUDGET. Clear unreferenced files first, then decide whether to raise the budget.`);
  else if (l === 'warn') lines.push(`Past the ${formatMB(WARN_BYTES)} warning line.`);
  return lines.join('\n');
}

// ── Network ──

async function api(path, key, init = {}) {
  const res = await fetch(SUPABASE_URL + path, {
    ...init,
    headers: { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json', ...(init.headers || {}) },
  });
  const body = await res.text();
  if (!res.ok) throw new Error(`${init.method || 'GET'} ${path} -> HTTP ${res.status}: ${body.slice(0, 300)}`);
  return body ? JSON.parse(body) : null;
}

// Every object in the bucket, descending into folders (entries with id null).
async function listObjects(key, prefix = '') {
  const out = [];
  for (let offset = 0; ; offset += PAGE) {
    const page = await api(`/storage/v1/object/list/${BUCKET}`, key, {
      method: 'POST',
      body: JSON.stringify({ prefix, limit: PAGE, offset, sortBy: { column: 'name', order: 'asc' } }),
    });
    for (const e of page || []) {
      const name = prefix ? `${prefix}/${e.name}` : e.name;
      if (e.id === null) out.push(...await listObjects(key, name));
      else out.push({ name, size: e.metadata && e.metadata.size });
    }
    if (!page || page.length < PAGE) break;
  }
  return out;
}

async function referencedObjectNames(key) {
  const names = new Set();
  for (let offset = 0; ; offset += PAGE) {
    const rows = await api(
      `/rest/v1/wedding_selections?select=audio_url&audio_url=not.is.null&order=client_key,section_id&limit=${PAGE}&offset=${offset}`, key);
    for (const r of rows || []) { const n = objectNameFromUrl(r.audio_url); if (n) names.add(n); }
    if (!rows || rows.length < PAGE) break;
  }
  return names;
}

// Exact totals across a whole bucket (counts and sizes, no names).
async function usageTotals(key, fn = 'client_audio_usage') {
  const rows = await api('/rest/v1/rpc/' + fn, key, { method: 'POST', body: '{}' });
  const r = Array.isArray(rows) ? rows[0] : rows;
  return {
    count: Number(r.object_count), totalBytes: Number(r.total_bytes),
    unreferencedCount: Number(r.unreferenced_count), unreferencedBytes: Number(r.unreferenced_bytes),
  };
}

// The visible-file summary with its totals replaced by the exact ones.
function withTotals(visible, totals) {
  return {
    ...visible,
    count: totals.count,
    totalBytes: totals.totalBytes,
    unreferencedBytes: totals.unreferencedBytes,
    unreferencedCount: totals.unreferencedCount,
  };
}

async function main() {
  const key = process.env.SUPABASE_ANON_KEY;
  if (!key) { console.error('SUPABASE_ANON_KEY is not set.'); process.exit(2); }
  const [objects, refs, totals, setup] = await Promise.all([
    listObjects(key), referencedObjectNames(key), usageTotals(key), usageTotals(key, 'setup_files_usage')]);
  const summary = withTotals(summarize(objects, refs), totals);
  const text = report(summary) + '\n\n' + setupReport(setup);
  console.log(text);
  if (process.env.GITHUB_STEP_SUMMARY) {
    require('fs').appendFileSync(process.env.GITHUB_STEP_SUMMARY, '```\n' + text + '\n```\n');
  }
  const l = level(summary.totalBytes);
  const ls = level(setup.totalBytes, SETUP_BUDGET_BYTES, SETUP_WARN_BYTES);
  if (l !== 'ok') {
    console.log(`::error::client-audio is at ${formatMB(summary.totalBytes)} (${l === 'over' ? 'over the' : 'near the'} ${formatMB(BUDGET_BYTES)} budget)`);
  }
  if (ls !== 'ok') {
    console.log(`::error::setup-files is at ${formatMB(setup.totalBytes)} (${ls === 'over' ? 'full at' : 'near'} ${formatMB(SETUP_BUDGET_BYTES)})`);
  }
  if (l !== 'ok' || ls !== 'ok') process.exit(1);
}

if (require.main === module) {
  main().catch(err => { console.error(err.message || err); process.exit(2); });
}

module.exports = { withTotals, summarize, level, objectNameFromUrl, report, setupReport, formatMB, BUDGET_BYTES, WARN_BYTES,
  SETUP_BUDGET_BYTES, SETUP_WARN_BYTES, MB };
