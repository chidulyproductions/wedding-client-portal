#!/usr/bin/env bash
# Runs every check for the client portal. Run from anywhere.
set -euo pipefail
cd "$(dirname "$0")/.."

# Every portal page loads the pinned, integrity-checked supabase-js.
if grep -l 'supabase-js@2"' index.html home.html todos.html admin.html spotify-selections.html 2>/dev/null; then echo "Unpinned supabase-js in the files above"; exit 1; fi
for f in index.html home.html todos.html admin.html spotify-selections.html; do
  grep -q 'supabase-js@2\.[0-9]*\.[0-9]*/[^"]*" integrity="sha384-' "$f" || { echo "$f: supabase-js is not pinned with an SRI hash"; exit 1; }
done

# What Cloudflare serves is dist/, so check that every local file a page loads is in it.
bash scripts/build.sh >/dev/null
node scripts/check-dist.js

# Database tests need `supabase start` (Docker, via Colima) first.
supabase test db

deno test --allow-read tests/portal/ supabase/functions/

node --test tests/*.test.js
