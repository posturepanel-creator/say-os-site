/* Unit tests for the salon software cost calculator's pure math (tools/.../calc.js).
   Run: node --test tests/calc.test.cjs   (no deps; UMD module → require works in Node). */
const { test } = require("node:test");
const assert = require("node:assert/strict");
const C = require("../tools/salon-software-cost-calculator/calc.js");

const P = C.parsePounds, R = C.parseRate, N = C.parseCount;

test("parsePounds: empty / valid / commas / decimals / invalid / negative", () => {
  assert.deepEqual(P(""), { empty: true, invalid: false, pence: 0 });
  assert.equal(P("79").pence, 7900);
  assert.equal(P("£1,234.50").pence, 123450);
  assert.equal(P("0").pence, 0);
  assert.equal(P("12.345").invalid, true);   // >2 decimals
  assert.equal(P("-5").invalid, true);
  assert.equal(P("abc").invalid, true);
  assert.equal(P(".").invalid, true);
});

test("parseRate: 0–100 only, 2 decimals", () => {
  assert.equal(R("15").bp, 1500);
  assert.equal(R("12.5%").bp, 1250);
  assert.equal(R("100").bp, 10000);
  assert.equal(R("100.01").invalid, true);
  assert.equal(R("-1").invalid, true);
  assert.deepEqual(R(""), { empty: true, invalid: false, bp: 0 });
});

test("parseCount: non-negative integers, with thousands separators", () => {
  assert.equal(N("5").count, 5);
  assert.equal(N("1200").count, 1200);
  assert.equal(N("1,200").count, 1200);   // comma thousands separator
  assert.equal(N("1 200").count, 1200);   // space thousands separator
  assert.equal(N("12,345").count, 12345);
  assert.equal(N("5.5").invalid, true);   // counts are whole numbers
  assert.equal(N("12,00").invalid, true); // malformed grouping
  assert.equal(N("-1").invalid, true);
  assert.equal(N("abc").invalid, true);
  assert.equal(N("").empty, true);
});

test("money formatting: whole vs decimals", () => {
  assert.equal(C.money(7900), "£79");
  assert.equal(C.money(123450), "£1,234.50");
  assert.equal(C.money(0), "£0");
});

test("percent: ratio, tiny, N/A", () => {
  assert.equal(C.percent(7100, 16000), "44.38%");
  assert.equal(C.percent(0, 100), "0.00%");
  assert.equal(C.percent(100, 0), "N/A");
});

test("compute total mode: SAY cheaper, annual, pct, direction", () => {
  const r = C.compute({
    commissionMode: "total", basePence: 4000, feePence: 12000, staffMode: "total",
    staffTotalPence: 0, extraPence: 0, keepPence: 0,
    filled: { base: true, fee: true },
  });
  assert.equal(r.ok, true);
  assert.equal(r.currentPence, 16000);     // £160
  assert.equal(r.sayCostPence, 7900);      // £79
  assert.equal(r.diffPence, 8100);         // £81 lower
  assert.equal(r.annualPence, 97200);      // £972
  assert.equal(r.direction, "lower");
  assert.equal(r.pctStr, "50.63%");
});

test("compute: SAY costs more → honest 'higher'", () => {
  const r = C.compute({ commissionMode: "total", basePence: 5000, staffMode: "total", keepPence: 0, filled: { base: true } });
  assert.equal(r.direction, "higher");     // £50 current vs £79 SAY
  assert.equal(r.diffPence, -2900);
  assert.equal(r.annualPence, -34800);
});

test("compute rate mode: fee = new + returning; existing = returning portion", () => {
  const r = C.compute({
    commissionMode: "rate",
    newRateBp: 1500, newSalesPence: 80000,  // 15% of £800 = £120
    retRateBp: 500, retSalesPence: 40000,   // 5% of £400 = £20
    staffMode: "total", keepPence: 0,
    filled: { newRate: true, newSales: true, retRate: true, retSales: true },
  });
  assert.equal(r.feePence, 14000);         // £140
  assert.equal(r.existingPence, 2000);     // £20 returning
  assert.equal(r.currentPence, 14000);
});

test("compute: existing-client commission cannot exceed total (total mode)", () => {
  const r = C.compute({ commissionMode: "total", feePence: 1000, regularPence: 2000, staffMode: "total", filled: { fee: true } });
  assert.equal(r.ok, false);
  assert.match(r.error, /cannot exceed/);
});

test("compute: rate/sales pairing error", () => {
  const r = C.compute({ commissionMode: "rate", newRateBp: 1500, newSalesPence: 0, staffMode: "total", filled: { newRate: true } });
  assert.equal(r.ok, false);
  assert.match(r.error, /both the rate and the sales/);
});

test("plan limits: exceeds when over published allowances; fits otherwise/unknown", () => {
  const over = C.compute({ team: 6, commissionMode: "total", staffMode: "total", basePence: 10000, filled: { base: true } });
  assert.equal(over.exceeds, true);
  assert.equal(over.fits, false);
  assert.equal(C.compute({ clients: 501, staffMode: "total", commissionMode: "total", filled: {} }).exceeds, true);
  assert.equal(C.compute({ locations: 2, staffMode: "total", commissionMode: "total", filled: {} }).exceeds, true);
  const fit = C.compute({ team: 5, clients: 500, locations: 1, commissionMode: "total", staffMode: "total", basePence: 10000, filled: { base: true } });
  assert.equal(fit.exceeds, false);
  const unknown = C.compute({ commissionMode: "total", staffMode: "total", basePence: 10000, filled: { base: true } });
  assert.equal(unknown.planKnown, false);
  assert.equal(unknown.exceeds, false);
});

test("staff per-calendar: count × rate", () => {
  const r = C.compute({ commissionMode: "total", staffMode: "calendars", calCount: 3, calRatePence: 1000, basePence: 0, filled: { calendars: true } });
  assert.equal(r.staffPence, 3000);        // 3 × £10
});

test("appointment cover: ceil(79 / profit)", () => {
  const r = C.compute({ commissionMode: "total", staffMode: "total", basePence: 16000, profitPence: 4000, filled: { base: true } });
  assert.equal(r.coverCount, 2);           // ceil(7900/4000)
});

test("fictional example from the loader", () => {
  const r = C.compute({
    commissionMode: "rate", basePence: 4000,
    newRateBp: 1500, newSalesPence: 80000, retRateBp: 0, retSalesPence: 20000,
    staffMode: "total", keepPence: 1000, profitPence: 4000,
    team: 2, clients: 120, locations: 1,
    filled: { base: true, newRate: true, newSales: true },
  });
  assert.equal(r.currentPence, 16000);     // £40 + £120 = £160
  assert.equal(r.sayCostPence, 8900);      // £79 + £10 keep
  assert.equal(r.diffPence, 7100);         // £71 lower
  assert.equal(r.direction, "lower");
  assert.equal(r.coverCount, 2);
  assert.equal(r.exceeds, false);
});
