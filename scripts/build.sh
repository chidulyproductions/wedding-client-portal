#!/usr/bin/env bash
# Assembles dist/ exactly as Cloudflare Pages publishes it. A new top-level
# file or folder is not served until it is listed here.
set -euo pipefail
cd "$(dirname "$0")/.."
rm -rf dist && mkdir -p dist
cp index.html home.html todos.html booking.html estimates.html money.html setup.html admin.html spotify-selections.html 404.html dist/
cp chi-duly-logo.svg logo2.png portal-helpers.js dist/
cp _headers _redirects dist/
cp -r assets dist/
# The contract renderer is shared with the Edge Functions; pages load it from /assets/contract/.
mkdir -p dist/assets/contract
cp supabase/functions/_shared/contract/render.js supabase/functions/_shared/contract/template-2026-v*.js dist/assets/contract/
# So is what an estimate or invoice says (/assets/estimate/doc.js).
mkdir -p dist/assets/estimate
cp supabase/functions/_shared/estimate/doc.js dist/assets/estimate/
# Scripts and styles move to /v/<content hash>/ (see the script for why).
node scripts/version-assets.js dist
# Fail the build (Cloudflare then keeps the last good deploy) on a missing file
# or a reference the versioning missed.
node scripts/check-dist.js dist
echo "dist/ ready:" && ls dist
