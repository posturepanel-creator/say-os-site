/**
 * IndexNow submitter (local Netlify Build plugin, zero dependencies).
 *
 * After a successful PRODUCTION deploy, works out which page URLs changed in
 * this deploy (git diff between the previously-deployed commit and this one)
 * and pings the IndexNow API. api.indexnow.org fans the ping out to every
 * participating engine (Bing, Yandex, Seznam, Naver, …), so one call covers
 * Bing. Preview / branch deploys are skipped. Any failure is logged but never
 * fails the deploy.
 *
 * Key file: /f2f748bf7e78a318040f1007705fe0ad.txt (served at the site root).
 */
const { execSync } = require("child_process");
const https = require("https");

const SITE = "say-salon.com";
const KEY = "f2f748bf7e78a318040f1007705fe0ad";
const KEY_LOCATION = `https://${SITE}/${KEY}.txt`;
const ENDPOINT = "https://api.indexnow.org/indexnow";

// Map a changed repo file to its canonical https URL, or null if it is not a page.
function fileToUrl(f) {
  // The /pitch deck is deliberately noindex (meta + X-Robots-Tag) and kept out
  // of the sitemap — never submit it to IndexNow, or we would ask the engines
  // to index a page we are telling them not to.
  if (f.startsWith("pitch/")) return null;
  // Blog atoms are generated from markdown — a changed .md means its page changed.
  if (f.startsWith("content/answers/") && f.endsWith(".md")) {
    return `https://${SITE}/blog/${f.slice("content/answers/".length, -3)}`;
  }
  if (f.startsWith("blog/") && f.endsWith(".html")) {
    if (f === "blog/index.html") return `https://${SITE}/blog/`;
    return `https://${SITE}/blog/${f.slice("blog/".length, -5)}`;
  }
  // Sub-directory landing pages: dir/index.html -> /dir/
  const sub = f.match(/^([a-z0-9-]+)\/index\.html$/);
  if (sub) return `https://${SITE}/${sub[1]}/`;
  // Root pages: foo.html -> /foo (index.html -> /)
  if (f.endsWith(".html") && !f.includes("/")) {
    return f === "index.html" ? `https://${SITE}/` : `https://${SITE}/${f.slice(0, -5)}`;
  }
  return null;
}

function submit(urls) {
  return new Promise((resolve) => {
    const body = JSON.stringify({ host: SITE, key: KEY, keyLocation: KEY_LOCATION, urlList: urls });
    const req = https.request(
      ENDPOINT,
      { method: "POST", headers: { "Content-Type": "application/json; charset=utf-8", "Content-Length": Buffer.byteLength(body) } },
      (res) => {
        let data = "";
        res.on("data", (c) => (data += c));
        res.on("end", () => {
          console.log(`IndexNow: submitted ${urls.length} URL(s) — HTTP ${res.statusCode}. ${res.statusCode === 200 || res.statusCode === 202 ? "OK" : data.slice(0, 200)}`);
          resolve();
        });
      }
    );
    req.on("error", (e) => { console.log("IndexNow: request failed — " + e.message); resolve(); });
    req.write(body);
    req.end();
  });
}

module.exports = {
  async onSuccess() {
    const ctx = process.env.CONTEXT || "unknown";
    if (ctx !== "production") {
      console.log(`IndexNow: skipped (context=${ctx}; only runs on production deploys).`);
      return;
    }
    const cur = process.env.COMMIT_REF;
    const prev = process.env.CACHED_COMMIT_REF;
    if (!cur || !prev || prev === cur) {
      console.log("IndexNow: no previous deploy commit to diff against — skipping (avoids resubmitting the whole site).");
      return;
    }
    let files = [];
    try {
      files = execSync(`git diff --name-only ${prev} ${cur}`, { encoding: "utf8" })
        .split("\n").map((s) => s.trim()).filter(Boolean);
    } catch (e) {
      console.log("IndexNow: could not compute changed files (" + e.message + ") — skipping.");
      return;
    }
    const urls = [...new Set(files.map(fileToUrl).filter(Boolean))];
    if (!urls.length) {
      console.log("IndexNow: no page URLs changed in this deploy — nothing to submit.");
      return;
    }
    // IndexNow accepts up to 10,000 URLs per request; this site will never approach that.
    await submit(urls);
  },
};
