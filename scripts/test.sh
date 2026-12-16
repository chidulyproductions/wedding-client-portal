#!/usr/bin/env bash
# Runs every check for the client portal. Run from anywhere.
set -euo pipefail
cd "$(dirname "$0")/.."

# Every portal page loads the pinned, integrity-checked supabase-js, and nothing else.
node scripts/check-sri.js

# What Cloudflare serves is dist/, so check that every local file a page loads is in it.
bash scripts/build.sh >/dev/null
node scripts/check-dist.js

# Database tests need `supabase start` (Docker, via Colima) first.
supabase test db

deno test --allow-read --allow-net tests/portal/ supabase/functions/

node --test tests/*.test.js
