// Fails if a portal page loads supabase-js any way other than the pinned,
// integrity-checked <script> tag. The old grep in test.sh passed a page that had
// the pinned tag plus a second, unpinned one; this checks every mention.
const fs = require("fs");
const path = require("path");

const PAGES = ["index.html", "home.html", "todos.html", "estimates.html", "money.html", "setup.html", "admin.html", "spotify-selections.html"];
const PINNED = /^<script src="https:\/\/cdn\.jsdelivr\.net\/npm\/@supabase\/supabase-js@\d+\.\d+\.\d+\/[^"]+" integrity="sha384-[^"]+"/;

// Every line that mentions supabase-js must be exactly the pinned tag form.
function badSupabaseTags(html) {
  const mentions = html.split("\n").map((l) => l.trim()).filter((l) => l.includes("supabase-js"));
  if (mentions.length === 0) return ["(no supabase-js tag)"];
  return mentions.filter((l) => !PINNED.test(l));
}

if (require.main === module) {
  const root = path.join(__dirname, "..");
  let failed = false;
  for (const page of PAGES) {
    for (const bad of badSupabaseTags(fs.readFileSync(path.join(root, page), "utf8"))) {
      console.error(`${page}: supabase-js not pinned with an SRI hash: ${bad}`);
      failed = true;
    }
  }
  if (failed) process.exit(1);
}

module.exports = { badSupabaseTags };
