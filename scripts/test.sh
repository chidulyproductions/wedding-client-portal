#!/usr/bin/env bash
# Runs every check for the client portal. Run from anywhere.
set -euo pipefail
cd "$(dirname "$0")/.."

# Every portal page loads the pinned, integrity-checked supabase-js.
# Tasks 10 and 11 widen this to ./*.html once they pin the two brochure pages.
if grep -l 'supabase-js@2"' index.html home.html todos.html 2>/dev/null; then echo "Unpinned supabase-js in the files above"; exit 1; fi

# Database tests need `supabase start` (Docker, via Colima) first.
supabase test db

deno test --allow-read tests/portal/ supabase/functions/
