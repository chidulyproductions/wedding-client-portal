#!/usr/bin/env bash
# Runs every check for the client portal. Run from anywhere.
set -euo pipefail
cd "$(dirname "$0")/.."

# Every portal page loads the pinned, integrity-checked supabase-js.
# Task 11 widens this to the second brochure page once it is pinned.
if grep -l 'supabase-js@2"' index.html home.html todos.html spotify-selections.html 2>/dev/null; then echo "Unpinned supabase-js in the files above"; exit 1; fi

# Database tests need `supabase start` (Docker, via Colima) first.
supabase test db

deno test --allow-read tests/portal/ supabase/functions/
