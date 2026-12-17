/* SAY — Salon software cost calculator: pure math (UMD).
 * No DOM, no network, no storage. Browser: window.SAYCalc. Node: module.exports.
 * All money is handled as integer PENCE; rates as BASIS POINTS (percent * 100).
 * SAY Standard = £79 / month = 7900 pence (verified: pricing.html / PLAN-LIMITS.md).
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.SAYCalc = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var SAY_STANDARD_PENCE = 7900;
  var MAX_STAFF = 5, MAX_CLIENTS = 500, MAX_LOCATIONS = 1; // Standard published allowances

  function money(pence) {
    var p = Math.round(pence);
    var opts = p % 100 === 0
      ? { minimumFractionDigits: 0, maximumFractionDigits: 0 }
      : { minimumFractionDigits: 2, maximumFractionDigits: 2 };
    return "£" + (p / 100).toLocaleString("en-GB", opts);
  }

  function percent(numPence, denPence) {
    if (!denPence) return "N/A";
    var v = (numPence * 100) / denPence;
    if (v > 0 && v < 0.01) return "<0.01%";
    return v.toFixed(2) + "%";
  }

  /* ---- parsing (returns {empty, invalid, pence|bp|count|value}) ---- */
  function parsePounds(raw) {
    var s = String(raw == null ? "" : raw).trim();
    if (s === "") return { empty: true, invalid: false, pence: 0 };
    var t = s.replace(/^£/, "").replace(/\s/g, "");
    var ok = /^(?:\d{1,3}(?:,\d{3})+|\d+)?(?:\.\d{1,2})?$/.test(t) && t !== "" && t !== ".";
    var n = Number(t.replace(/,/g, ""));
    if (!ok || !isFinite(n) || n < 0 || n > 100000000) return { empty: false, invalid: true, pence: 0 };
    return { empty: false, invalid: false, pence: Math.round(n * 100) };
  }
  function parseRate(raw) {
    var s = String(raw == null ? "" : raw).trim().replace(/%$/, "").trim();
    if (s === "") return { empty: true, invalid: false, bp: 0 };
    var ok = /^\d{1,3}(?:\.\d{1,2})?$/.test(s);
    var n = Number(s);
    if (!ok || !isFinite(n) || n < 0 || n > 100) return { empty: false, invalid: true, bp: 0 };
    return { empty: false, invalid: false, bp: Math.round(n * 100) };
  }
  function parseCount(raw) {
    // Counts are whole numbers but people type them with thousands separators
    // ("1,200" clients) or spaces ("1 200") — accept both, like parsePounds.
    var s = String(raw == null ? "" : raw).trim().replace(/\s/g, "");
    if (s === "") return { empty: true, invalid: false, count: null };
    var ok = /^(?:\d{1,3}(?:,\d{3})+|\d+)$/.test(s);
    var n = Number(s.replace(/,/g, ""));
    if (!ok || !isFinite(n) || n < 0 || n > 9999999) return { empty: false, invalid: true, count: null };
    return { empty: false, invalid: false, count: n };
  }

  /* ---- the pure calculation ---- */
  function compute(s) {
    s = s || {};
    var f = s.filled || {};

    var fee, existing;
    if (s.commissionMode === "rate") {
      var feeNew = Math.round(((s.newSalesPence || 0) * (s.newRateBp || 0)) / 10000);
      var feeRet = Math.round(((s.retSalesPence || 0) * (s.retRateBp || 0)) / 10000);
      fee = feeNew + feeRet;
      existing = feeRet; // returning-client commission is derived — never entered twice
    } else {
      fee = s.feePence || 0;
      existing = s.regularPence || 0;
    }

    var staff = s.staffMode === "calendars"
      ? (s.calCount || 0) * (s.calRatePence || 0)
      : (s.staffTotalPence || 0);

    var current = (s.basePence || 0) + fee + staff + (s.extraPence || 0);
    var sayCost = SAY_STANDARD_PENCE + (s.keepPence || 0);
    var diff = current - sayCost;          // positive = SAY is cheaper
    var annual = diff * 12;

    var exceeds =
      (s.team != null && s.team > MAX_STAFF) ||
      (s.clients != null && s.clients > MAX_CLIENTS) ||
      (s.locations != null && s.locations > MAX_LOCATIONS);
    var planKnown = s.team != null || s.clients != null || s.locations != null;

    var anyCost = !!(f.base || f.fee || f.newSales || f.retSales || f.staff || f.calendars || f.extra);

    // logical (testable) errors — format/invalid errors are handled by the DOM layer
    var error = "";
    if (s.commissionMode === "rate") {
      if (!!f.newRate !== !!f.newSales) error = "Enter both the rate and the sales it applies to for new clients.";
      else if (!!f.retRate !== !!f.retSales) error = "Enter both the rate and the sales it applies to for returning clients.";
    } else if (existing > fee) {
      error = "Existing-client commission cannot exceed total commission.";
    }

    return {
      ok: !error,
      error: error,
      anyCost: anyCost,
      planKnown: planKnown,
      exceeds: exceeds,
      fits: !exceeds,
      feePence: fee,
      staffPence: staff,
      existingPence: existing,
      currentPence: current,
      sayCostPence: sayCost,
      diffPence: diff,
      annualPence: annual,
      pctStr: current > 0 ? percent(Math.abs(diff), current) : null,
      direction: diff > 0 ? "lower" : diff < 0 ? "higher" : "same",
      coverCount: (s.profitPence || 0) > 0 ? Math.ceil(SAY_STANDARD_PENCE / s.profitPence) : null,
      coverIncreaseCount: diff < 0 && (s.profitPence || 0) > 0 ? Math.ceil(-diff / s.profitPence) : null,
      existingPctStr: fee > 0 ? percent(existing, fee) : null,
    };
  }

  return {
    SAY_STANDARD_PENCE: SAY_STANDARD_PENCE,
    MAX_STAFF: MAX_STAFF, MAX_CLIENTS: MAX_CLIENTS, MAX_LOCATIONS: MAX_LOCATIONS,
    money: money, percent: percent,
    parsePounds: parsePounds, parseRate: parseRate, parseCount: parseCount,
    compute: compute,
  };
});
