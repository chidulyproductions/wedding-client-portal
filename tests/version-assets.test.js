// The build serves scripts from /v/<content hash>/ so a browser can never mix an
// old cached module with a new one (TODOS.md, "Asset caching", 2026-12-15).
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { assetVersion, versionRefs, unversionedRefs } = require("../scripts/version-assets.js");

const P = "/v/abc123";

test("versionRefs: static and dynamic imports, links and pdf.js folder", () => {
  assert.strictEqual(versionRefs(`import { a } from "/assets/portal/nav.js";`, P),
    `import { a } from "/v/abc123/assets/portal/nav.js";`);
  assert.strictEqual(versionRefs(`await import('/assets/portal/brochure-mode.js')`, P),
    `await import('/v/abc123/assets/portal/brochure-mode.js')`);
  assert.strictEqual(versionRefs(`<link rel="stylesheet" href="/assets/portal/nav.css">`, P),
    `<link rel="stylesheet" href="/v/abc123/assets/portal/nav.css">`);
  assert.strictEqual(versionRefs('const PDFJS = "/assets/vendor/pdfjs-6.5.438/";', P),
    'const PDFJS = "/v/abc123/assets/vendor/pdfjs-6.5.438/";');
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
  ];
  for (const s of same) assert.strictEqual(versionRefs(s, P), s);
});

test("versionRefs is safe to run twice", () => {
  const once = versionRefs(`import "/assets/portal/nav.js"; <script src="portal-helpers.js">`, P);
  assert.strictEqual(versionRefs(once, P), once);
});

test("unversionedRefs finds what the rewrite missed", () => {
  assert.deepStrictEqual(unversionedRefs(`import "/v/abc123/assets/portal/nav.js"; <script src="/v/abc123/portal-helpers.js">`), []);
  assert.deepStrictEqual(unversionedRefs(`import "/assets/portal/nav.js"`), ["/assets/portal/nav.js"]);
  assert.deepStrictEqual(unversionedRefs(`<script src="portal-helpers.js">`), ["portal-helpers.js"]);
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
  assert.notStrictEqual(assetVersion(dir), v1, "a changed module gets a new folder");
  fs.rmSync(dir, { recursive: true });
});

test("the build leaves no page or module pointing at an unversioned path", () => {
  const root = path.join(__dirname, "..");
  require("child_process").execFileSync("bash", ["scripts/build.sh"], { cwd: root, stdio: "ignore" });
  const dist = path.join(root, "dist");
  assert.ok(!fs.existsSync(path.join(dist, "assets")), "no unversioned assets/ folder");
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
});
