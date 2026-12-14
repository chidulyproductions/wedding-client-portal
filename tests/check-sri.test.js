// Run from the repo root: node --test tests/*.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const { badSupabaseTags } = require('../scripts/check-sri.js');

const PINNED = '<script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0/dist/umd/supabase.js" integrity="sha384-abc" crossorigin="anonymous"></script>';

test('a page with only the pinned, hashed tag passes', () => {
  assert.deepEqual(badSupabaseTags(PINNED), []);
});

test('a page with no supabase-js at all is reported', () => {
  assert.deepEqual(badSupabaseTags('<script src="/x.js"></script>'), ['(no supabase-js tag)']);
});

test('an extra unpinned tag next to a pinned one is caught', () => {
  const html = PINNED + '\n<script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.js"></script>';
  assert.equal(badSupabaseTags(html).length, 1);
});

test('a pinned version without an integrity hash is caught', () => {
  const html = '<script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0/dist/umd/supabase.js"></script>';
  assert.equal(badSupabaseTags(html).length, 1);
});

test('a bare import of the package (module script, esm.sh) is caught', () => {
  const html = PINNED + '\n<script type="module">import { createClient } from "https://esm.sh/@supabase/supabase-js@2";</script>';
  assert.equal(badSupabaseTags(html).length, 1);
});
