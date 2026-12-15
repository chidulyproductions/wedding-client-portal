// The build serves scripts from /v/<content hash>/ so a browser can never mix an
// old cached module with a new one (TODOS.md, "Asset caching", 2026-12-15).
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync, spawnSync } = require("child_process");
const { assetVersion, versionRefs, unversionedRefs, versionDist } = require("../scripts/version-assets.js");
const ROOT = path.join(__dirname, "..");

// A tiny dist/ as build.sh leaves it before versioning.
function fixture(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "va-"));
  for (const [name, body] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), body);
  }
  return dir;
}

const P = "/v/abc123";

test("versionRefs: static and dynamic imports, links", () => {
  assert.strictEqual(versionRefs(`import { a } from "/assets/portal/nav.js";`, P),
    `import { a } from "/v/abc123/assets/portal/nav.js";`);
  assert.strictEqual(versionRefs(`await import('/assets/portal/brochure-mode.js')`, P),
    `await import('/v/abc123/assets/portal/brochure-mode.js')`);
  assert.strictEqual(versionRefs(`<link rel="stylesheet" href="/assets/portal/nav.css">`, P),
    `<link rel="stylesheet" href="/v/abc123/assets/portal/nav.css">`);
  assert.strictEqual(versionRefs("x = `/assets/a.js`", P), "x = `/v/abc123/assets/a.js`");
});

test("versionRefs: portal-helpers.js, relative or absolute", () => {
  assert.strictEqual(versionRefs(`<script src="portal-helpers.js"></script>`, P),
    `<script src="/v/abc123/portal-helpers.js"></script>`);
  assert.strictEqual(versionRefs(`<script src="/portal-helpers.js"></script>`, P),
    `<script src="/v/abc123/portal-helpers.js"></script>`);
});

test("versionRefs leaves relative module imports, CDN links and prose alone", () => {
  const same = [
    `import { sb } from "./config.js";`,
    `<script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0/dist/umd/supabase.js"></script>`,
    `// files live in assets/portal`,
    `<img src="/chi-duly-logo.svg">`,
    // Vendored libraries keep their versioned folder name and stay put, so a
    // Setup tab open across a deploy still finds pdf.js's worker and wasm.
    'const PDFJS = "/assets/vendor/pdfjs-6.5.438/";',
    'await import("/assets/vendor/pdfjs-6.5.438/pdf.min.js")',
  ];
  for (const s of same) assert.strictEqual(versionRefs(s, P), s);
});

test("versionRefs does not double-prefix", () => {
  const once = versionRefs(`import "/assets/portal/nav.js"; <script src="portal-helpers.js">`, P);
  assert.strictEqual(versionRefs(once, P), once);
});

test("unversionedRefs finds what the rewrite missed, however it is written", () => {
  const v = "/v/0123456789";
  assert.deepStrictEqual(unversionedRefs(`import "${v}/assets/portal/nav.js"; <script src="${v}/portal-helpers.js">`), []);
  assert.deepStrictEqual(unversionedRefs(`import "/assets/portal/nav.js"`), ["/assets/portal/nav.js"]);
  assert.deepStrictEqual(unversionedRefs(`<script src="portal-helpers.js">`), ["portal-helpers.js"]);
  // Forms versionRefs leaves alone must still be caught.
  assert.deepStrictEqual(unversionedRefs(`<link href=/assets/a.css>`), ["/assets/a.css"]);
  assert.deepStrictEqual(unversionedRefs(`<img srcset="${v}/assets/a.png 1x, /assets/b.png 2x">`), ["/assets/b.png"]);
  assert.deepStrictEqual(unversionedRefs(`import "/portal-helpers.js"`), ["portal-helpers.js"]);
  assert.deepStrictEqual(unversionedRefs(`// see my-portal-helpers.js`), []);
  assert.deepStrictEqual(unversionedRefs(`const PDFJS = "/assets/vendor/pdfjs-6.5.438/";`), []);
});

test("versionDist moves files, rewrites our code and leaves vendored code alone", () => {
  const dir = fixture({
    "home.html": `<link href="/assets/portal/a.css"><script src="portal-helpers.js"></script>`,
    "assets/portal/a.css": `.x { background: url("/assets/portal/bg.png"); }`,
    "assets/portal/bg.png": "png",
    "assets/admin/b.js": `import { c } from "/assets/portal/c.js";`,
    "assets/portal/c.js": `export const c = 1;`,
    "assets/vendor/lib/lib.js": `const base = "/assets/";`,
    "portal-helpers.js": `var h = "/assets/portal/c.js";`,
  });
  const version = versionDist(dir);
  const v = path.join(dir, "v", version);
  const read = (f) => fs.readFileSync(path.join(v, f), "utf8");
  assert.deepStrictEqual(fs.readdirSync(path.join(dir, "assets")), ["vendor"], "only vendor/ stays unversioned");
  assert.ok(!fs.existsSync(path.join(dir, "portal-helpers.js")));
  assert.ok(!fs.existsSync(path.join(v, "assets", "vendor")));
  assert.strictEqual(fs.readFileSync(path.join(dir, "home.html"), "utf8"),
    `<link href="/v/${version}/assets/portal/a.css"><script src="/v/${version}/portal-helpers.js"></script>`);
  assert.strictEqual(read("assets/portal/a.css"), `.x { background: url("/v/${version}/assets/portal/bg.png"); }`);
  assert.strictEqual(read("assets/admin/b.js"), `import { c } from "/v/${version}/assets/portal/c.js";`);
  assert.strictEqual(read("portal-helpers.js"), `var h = "/v/${version}/assets/portal/c.js";`);
  assert.strictEqual(fs.readFileSync(path.join(dir, "assets", "vendor", "lib", "lib.js"), "utf8"),
    `const base = "/assets/";`, "vendored code stays put, untouched");
  fs.rmSync(dir, { recursive: true });
});

// check-dist on a fixture, so its failures are tested, not just its success.
function checkDist(dir) {
  const r = spawnSync("node", [path.join(ROOT, "scripts", "check-dist.js"), dir], { encoding: "utf8" });
  return { code: r.status, out: r.stdout + r.stderr };
}

test("check-dist fails on an unversioned reference the rewrite missed", () => {
  const dir = fixture({ "home.html": `<link href=/assets/portal/a.css>`, "assets/portal/a.css": "", "portal-helpers.js": "" });
  versionDist(dir);
  const r = checkDist(dir);
  assert.strictEqual(r.code, 1);
  assert.match(r.out, /home\.html -> \/assets\/portal\/a\.css/);
  fs.rmSync(dir, { recursive: true });
});

test("check-dist fails unless there is exactly one versioned folder", () => {
  const none = fixture({ "home.html": "" });
  assert.match(checkDist(none).out, /exactly one versioned folder, found: none/);
  fs.mkdirSync(path.join(none, "v", "aaaaaaaaaa"), { recursive: true });
  fs.mkdirSync(path.join(none, "v", "bbbbbbbbbb"), { recursive: true });
  const two = checkDist(none);
  assert.strictEqual(two.code, 1);
  assert.match(two.out, /found: aaaaaaaaaa, bbbbbbbbbb/);
  fs.rmSync(none, { recursive: true });
});

test("assetVersion follows the files' contents, not their dates", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "va-"));
  fs.mkdirSync(path.join(dir, "assets", "portal"), { recursive: true });
  fs.writeFileSync(path.join(dir, "assets", "portal", "nav.js"), "export const a = 1;");
  fs.writeFileSync(path.join(dir, "portal-helpers.js"), "var h = 1;");
  const v1 = assetVersion(dir);
  assert.match(v1, /^[0-9a-f]{10}$/);
  fs.utimesSync(path.join(dir, "portal-helpers.js"), new Date(0), new Date(0));
  assert.strictEqual(assetVersion(dir), v1, "touching a file changes nothing");
  fs.writeFileSync(path.join(dir, "assets", "portal", "nav.js"), "export const a = 2;");
  const v2 = assetVersion(dir);
  assert.notStrictEqual(v2, v1, "a changed module gets a new folder");
  fs.renameSync(path.join(dir, "assets", "portal", "nav.js"), path.join(dir, "assets", "portal", "menu.js"));
  assert.notStrictEqual(assetVersion(dir), v2, "a renamed module gets a new folder");
  fs.rmSync(dir, { recursive: true });
});

test("the build leaves no page or module pointing at an unversioned path", () => {
  execFileSync("bash", ["scripts/build.sh"], { cwd: ROOT, stdio: "pipe" });
  const check = checkDist(path.join(ROOT, "dist"));
  assert.strictEqual(check.code, 0, check.out);
  const dist = path.join(ROOT, "dist");
  assert.deepStrictEqual(fs.readdirSync(path.join(dist, "assets")), ["vendor"], "only vendor/ stays unversioned");
  assert.ok(fs.existsSync(path.join(dist, "assets", "vendor", "pdfjs-6.5.438", "pdf.worker.min.js")));
  assert.ok(!fs.existsSync(path.join(dist, "portal-helpers.js")));
  const [version] = fs.readdirSync(path.join(dist, "v"));
  const vdir = path.join(dist, "v", version);
  assert.ok(fs.existsSync(path.join(vdir, "assets", "portal", "nav.js")));
  assert.ok(fs.existsSync(path.join(vdir, "portal-helpers.js")));
  const html = fs.readFileSync(path.join(dist, "home.html"), "utf8");
  assert.ok(html.includes(`from "/v/${version}/assets/portal/nav.js"`));
  const admin = fs.readFileSync(path.join(vdir, "assets", "admin", "portal-admin.js"), "utf8");
  assert.ok(admin.includes(`from "/v/${version}/assets/admin/money-admin.js"`));
  const headers = fs.readFileSync(path.join(dist, "_headers"), "utf8");
  assert.match(headers, /^\/v\/\*\n\s+Cache-Control: public, max-age=31536000, immutable/m);
  assert.match(headers, /^\/assets\/vendor\/\*\n\s+Cache-Control: public, max-age=31536000, immutable/m);
  const setup = fs.readFileSync(path.join(dist, "setup.html"), "utf8");
  assert.ok(setup.includes('const PDFJS = "/assets/vendor/pdfjs-6.5.438/";'));
});
