// Moves dist/assets and dist/portal-helpers.js into dist/v/<content hash>/ and
// points every page and module at the new folder. Run by build.sh.
//
// Why: the chiduly.com Cloudflare zone gives every .js file a 4-hour browser
// cache, which a _headers rule cannot shorten. With fixed URLs, a returning
// visitor after a deploy got an old module next to a new one (a missing export,
// a page stuck on "Loading…"). A new folder per content change means the whole
// set is fetched together, and relative imports ("./nav.js") stay inside it.
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

// What gets versioned, relative to the folder being built.
const VERSIONED = ["assets", "portal-helpers.js"];

function filesUnder(p) {
  if (!fs.existsSync(p)) return [];
  if (!fs.statSync(p).isDirectory()) return [p];
  return fs.readdirSync(p).sort().flatMap((n) => filesUnder(path.join(p, n)));
}

// Hash of names and contents only, so a rebuild of the same code keeps the same
// folder (and the browser's cache of it).
function assetVersion(dir) {
  const h = crypto.createHash("sha256");
  for (const f of VERSIONED.flatMap((p) => filesUnder(path.join(dir, p)))) {
    h.update(path.relative(dir, f).split(path.sep).join("/") + "\0");
    h.update(fs.readFileSync(f));
    h.update("\0");
  }
  return h.digest("hex").slice(0, 10);
}

// An absolute "/assets/" path right after a quote, backtick or "(", and the
// portal-helpers.js script tag (written relative on some pages).
const ASSET_REF = /(["'`(])\/assets\//g;
const HELPERS_REF = /(\bsrc\s*=\s*["'])\/?portal-helpers\.js/g;

function versionRefs(text, prefix) {
  return text.replace(ASSET_REF, `$1${prefix}/assets/`).replace(HELPERS_REF, `$1${prefix}/portal-helpers.js`);
}

function unversionedRefs(text) {
  return [
    ...[...text.matchAll(/["'`(](\/assets\/[^"'`)\s]*)/g)].map((m) => m[1]),
    ...[...text.matchAll(/\bsrc\s*=\s*["'](\/?portal-helpers\.js)/g)].map((m) => m[1]),
  ];
}

// Our own code: pages, and the modules and styles under assets/ (not vendored
// libraries, which only take paths from us).
function rewriteTargets(dist, vdir) {
  const pages = fs.readdirSync(dist).filter((f) => f.endsWith(".html")).map((f) => path.join(dist, f));
  const own = filesUnder(path.join(vdir, "assets"))
    .filter((f) => !path.relative(vdir, f).startsWith(path.join("assets", "vendor")))
    .filter((f) => /\.(js|css)$/.test(f));
  return [...pages, ...own, path.join(vdir, "portal-helpers.js")];
}

function versionDist(dist) {
  const version = assetVersion(dist);
  const vdir = path.join(dist, "v", version);
  fs.mkdirSync(vdir, { recursive: true });
  for (const p of VERSIONED) fs.renameSync(path.join(dist, p), path.join(vdir, p));
  const prefix = `/v/${version}`;
  for (const f of rewriteTargets(dist, vdir)) {
    fs.writeFileSync(f, versionRefs(fs.readFileSync(f, "utf8"), prefix));
  }
  return version;
}

if (require.main === module) {
  const dist = path.resolve(process.argv[2] || "dist");
  console.log(`assets versioned as /v/${versionDist(dist)}/`);
}

module.exports = { assetVersion, versionRefs, unversionedRefs, rewriteTargets, versionDist };
