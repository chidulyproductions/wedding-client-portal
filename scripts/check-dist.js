// Fails if a page that build.sh copies references a local file that is not in dist/,
// or if a page or our own module still points at a path outside /v/<hash>/.
// Cloudflare serves only dist/, so a missing file works locally and breaks live.
// Usage: node scripts/check-dist.js [dist folder]
const fs = require("fs");
const path = require("path");
const root = path.join(__dirname, "..");
const dist = path.resolve(process.argv[2] || path.join(root, "dist"));
const pages = fs.readdirSync(dist).filter((f) => f.endsWith(".html"));
const missing = [];
const { unversionedRefs, rewriteTargets } = require("./version-assets.js");
const versions = fs.existsSync(path.join(dist, "v")) ? fs.readdirSync(path.join(dist, "v")) : [];
if (versions.length !== 1) {
  console.error(`dist/v/ should hold exactly one versioned folder, found: ${versions.join(", ") || "none"}`);
  process.exit(1);
}
const vdir = path.join(dist, "v", versions[0]);
const unversioned = [];
for (const f of rewriteTargets(dist, vdir)) {
  if (!fs.existsSync(f)) continue;
  for (const ref of unversionedRefs(fs.readFileSync(f, "utf8"))) unversioned.push(`${path.relative(dist, f)} -> ${ref}`);
}

function check(ref, from) {
  if (!ref || /^(https?:|data:|mailto:|tel:|#|\/\/|javascript:)/i.test(ref)) return;
  const clean = ref.split(/[?#]/)[0];
  if (!clean) return;
  const target = clean.startsWith("/") ? path.join(dist, clean) : path.join(path.dirname(from), clean);
  // Extensionless routes (/home, /music) come from _redirects or Cloudflare's
  // .html handling; only check references that name a file with an extension.
  if (!path.extname(clean)) return;
  if (!fs.existsSync(target)) missing.push(`${path.relative(dist, from)} -> ${ref}`);
}

for (const page of pages) {
  const file = path.join(dist, page);
  const html = fs.readFileSync(file, "utf8");
  for (const m of html.matchAll(/<(?:script|link|img|source|audio|video)\b[^>]*?\b(?:src|href)\s*=\s*["']([^"']+)["']/gi)) check(m[1], file);
  for (const m of html.matchAll(/\bimport\s*(?:[^'"()]*?\bfrom\s*)?\(?\s*["']([^"']+)["']/g)) check(m[1], file);
}
(function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const f = path.join(dir, e.name);
    // Vendored libraries stay in dist/assets/vendor, outside this walk: they are
    // third-party builds with their own dynamic imports.
    if (e.isDirectory()) walk(f);
    else if (f.endsWith(".js")) {
      const js = fs.readFileSync(f, "utf8");
      for (const m of js.matchAll(/\bimport\s*(?:[^'"()]*?\bfrom\s*)?\(?\s*["']([^"']+)["']/g)) check(m[1], f);
    }
  }
})(path.join(vdir, "assets"));

// setup.html hands these to pdf.js by folder, which no regex above can see.
for (const f of ["pdf.worker.min.js", "wasm/jbig2.wasm", "wasm/openjpeg.wasm", "wasm/qcms_bg.wasm",
  "standard_fonts/FoxitSerif.pfb", "cmaps/LICENSE", "iccs/CGATS001Compat-v2-micro.icc"]) {
  check("/assets/vendor/pdfjs-6.5.438/" + f, path.join(dist, "setup.html"));
}

if (unversioned.length) {
  console.error("These point outside /v/<hash>/, so they 404 (scripts live only there now; see scripts/version-assets.js):\n  " + unversioned.join("\n  "));
  process.exit(1);
}
if (missing.length) {
  console.error("dist/ is missing files that served pages reference:\n  " + missing.join("\n  "));
  process.exit(1);
}
console.log(`dist check ok (${pages.length} pages)`);
