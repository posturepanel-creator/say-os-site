/* End-to-end acceptance for /tools/salon-software-cost-calculator.
 * Serves the repo locally and drives it in headless Chromium. Hermetic: external
 * requests (fonts/GA) are aborted + recorded; nothing real is contacted.
 *
 * Setup: cd tests && npm install && npx playwright install chromium
 * Run:   node tool-acceptance.cjs      (exit 0 = all pass)
 */
const { chromium } = require("playwright");
const http = require("http");
const fs = require("fs");
const path = require("path");

const REPO = path.resolve(__dirname, "..");
const PAGE = "/tools/salon-software-cost-calculator/";
const MIME = { ".html": "text/html", ".css": "text/css", ".js": "application/javascript", ".json": "application/json", ".xml": "application/xml", ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon", ".txt": "text/plain" };

let passed = 0, failed = 0;
function ok(name, cond) { if (cond) { passed++; console.log("  ok  " + name); } else { failed++; console.log("  FAIL " + name); } }

function serve() {
  return http.createServer((req, res) => {
    let p = decodeURIComponent(req.url.split("?")[0]);
    if (p.endsWith("/")) p += "index.html";
    const file = path.join(REPO, p);
    if (!file.startsWith(REPO) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end("404"); }
    res.writeHead(200, { "content-type": MIME[path.extname(file)] || "application/octet-stream" });
    fs.createReadStream(file).pipe(res);
  });
}

async function main() {
  const server = serve();
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = "http://127.0.0.1:" + server.address().port;
  const browser = await chromium.launch();
  const externalHits = [];

  async function newPage(viewport) {
    const ctx = await browser.newContext({ viewport: viewport || { width: 1200, height: 900 } });
    const page = await ctx.newPage();
    await page.route("**/*", (route) => {
      const u = route.request().url();
      if (u.startsWith(base)) return route.continue();
      externalHits.push({ url: u, method: route.request().method(), post: route.request().postData() || "" });
      return route.abort(); // never contact fonts/GA/anything real
    });
    return { ctx, page };
  }
  const txt = (page, id) => page.$eval("#" + id, (e) => e.textContent.trim());

  // ---- 1. Math (rate-mode example) ----
  {
    const { ctx, page } = await newPage();
    await page.goto(base + PAGE, { waitUntil: "domcontentloaded" });
    await page.selectOption("#commissionMode", "rate");
    await page.fill("#base", "40");
    await page.fill("#newRate", "15"); await page.fill("#newSales", "800");
    await page.fill("#keep", "10"); await page.fill("#profit", "40");
    await page.waitForTimeout(100);
    ok("current cost = £160", (await txt(page, "total")) === "£160");
    ok("estimated with SAY = £89", (await txt(page, "after")) === "£89");
    ok("verdict shows £71 lower", (await txt(page, "result")).includes("£71 lower"));
    ok("annual £852 less", (await txt(page, "year")).includes("£852"));
    ok("pct 44.38% lower", (await txt(page, "pct")) === "44.38% lower");
    ok("cover = 2 appointments", (await txt(page, "cover")).startsWith("2 appointment"));
    await ctx.close();
  }

  // ---- 2. Honest when SAY costs more ----
  {
    const { ctx, page } = await newPage();
    await page.goto(base + PAGE, { waitUntil: "domcontentloaded" });
    await page.fill("#base", "50");
    await page.waitForTimeout(80);
    const r = await txt(page, "result");
    ok("SAY-more → 'higher' + honest", r.includes("higher") && /isn.t cheaper/i.test(r));
    ok("annual more shown", (await txt(page, "year")).includes("more"));
    await ctx.close();
  }

  // ---- 3. Plan limits → enquiry, no misleading saving ----
  {
    const { ctx, page } = await newPage();
    await page.goto(base + PAGE, { waitUntil: "domcontentloaded" });
    await page.fill("#team", "6"); await page.fill("#base", "200");
    await page.waitForTimeout(80);
    ok("enquiry block shown when > Standard", !(await page.$eval("#enquiry", (e) => e.hidden)));
    ok("SAY comparison hidden when > Standard", await page.$eval("#compare", (e) => e.hidden));
    ok("current cost still shown", (await txt(page, "total")) === "£200");
    await ctx.close();
  }

  // ---- 3b. Count fields accept thousands separators ("1,200" clients) ----
  {
    const { ctx, page } = await newPage();
    await page.goto(base + PAGE, { waitUntil: "domcontentloaded" });
    await page.fill("#base", "100"); await page.fill("#clients", "1,200");
    await page.waitForTimeout(80);
    ok("comma client count is valid, not an error", (await page.getAttribute("#clients", "aria-invalid")) === "false");
    ok("1,200 clients (>500) still triggers enquiry", !(await page.$eval("#enquiry", (e) => e.hidden)));
    await page.fill("#clients", "1 200");
    await page.waitForTimeout(80);
    ok("spaced client count is valid, not an error", (await page.getAttribute("#clients", "aria-invalid")) === "false");
    await ctx.close();
  }

  // ---- 4. Privacy: no external data, no stored figures ----
  {
    const { ctx, page } = await newPage();
    await page.goto(base + PAGE, { waitUntil: "domcontentloaded" });
    await page.evaluate(() => localStorage.setItem("say_consent_analytics", "denied"));
    await page.fill("#base", "12345.67"); await page.fill("#fee", "98765");
    await page.waitForTimeout(120);
    const posts = externalHits.filter((h) => h.method === "POST");
    const ga = externalHits.filter((h) => /google-analytics|googletagmanager|n8n|analytics/i.test(h.url));
    const carriesFigure = externalHits.some((h) => (h.url + h.post).includes("12345") || (h.url + h.post).includes("98765"));
    ok("no POST of data anywhere", posts.length === 0);
    ok("no GA / n8n / analytics calls after reject", ga.length === 0);
    ok("no request carries a typed figure", !carriesFigure);
    const keys = await page.evaluate(() => Object.keys(localStorage));
    ok("localStorage holds only the consent flag", keys.length === 1 && keys[0] === "say_consent_analytics");
    await ctx.close();
  }

  // ---- 5. Consent banner present; tool works with analytics off ----
  {
    const { ctx, page } = await newPage();
    await page.goto(base + PAGE, { waitUntil: "domcontentloaded" });
    ok("consent banner visible on first visit", await page.$eval("#say-consent-banner", (e) => getComputedStyle(e).display !== "none"));
    await page.evaluate(() => { for (const b of document.querySelectorAll("#say-consent-banner button")) { if (/reject/i.test(b.textContent)) b.click(); } });
    await page.waitForTimeout(60);
    ok("banner hidden after a choice", await page.$eval("#say-consent-banner", (e) => e.style.display === "none"));
    await page.fill("#base", "100");
    await page.waitForTimeout(80);
    ok("computes with analytics rejected", (await txt(page, "total")) === "£100");
    ok("no GA loaded after reject", await page.evaluate(() => !window.__sayGaLoaded));
    await ctx.close();
  }

  // ---- 6. Accessibility: invalid input flags aria-invalid ----
  {
    const { ctx, page } = await newPage();
    await page.goto(base + PAGE, { waitUntil: "domcontentloaded" });
    await page.fill("#base", "abc");
    await page.waitForTimeout(80);
    ok("invalid input → aria-invalid=true", (await page.getAttribute("#base", "aria-invalid")) === "true");
    ok("error verdict announced", (await page.$eval("#result", (e) => e.className)).includes("bad"));
    const labelled = await page.$$eval("main input", (els) => els.every((e) => e.getAttribute("aria-label") || (e.id && document.querySelector('label[for="' + e.id + '"]'))));
    ok("every calculator input is labelled", labelled);
    await ctx.close();
  }

  // ---- 7. Mobile: single column, no horizontal overflow ----
  {
    const { ctx, page } = await newPage({ width: 390, height: 844 });
    await page.goto(base + PAGE, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(80);
    const sw = await page.evaluate(() => document.documentElement.scrollWidth);
    ok("no horizontal overflow at 390px", sw <= 392);
    await ctx.close();
  }

  await browser.close();
  server.close();
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
