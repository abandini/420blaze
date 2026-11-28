// rise-overrides.js — overlay for the RISE pages (inject AFTER _f_rise.js or _e_rise.js).
//
// 1. Pacing floor. The Cowork runs have been pacing RISE at ~450 ms listings / ~330 ms details
//    (11-27, 11-28 notes: all HTTP 200, no 429). _f_rise.js on disk still sleeps 120/80 ms, and a
//    100 ms cadence tripped a Cloudflare 429 ban on 2026-09-01 with a silent under-count. The floor
//    applies to every SLEEP() call on this page.
// 2. Lineage rule (flower only; the "RCAT2" rule from terrasana/_scratch_run1123/NOTES.md). RSCAN on
//    disk looks back at most RNEAR=3000 chars for a product's own "category", but a product object
//    with a full lab panel is longer than that, so ~100 products fell through to the unlimited "type"
//    fallback and picked up a neighbour's lineage. Working rule: for each "product_id" take the LAST
//    "category" / "brand" that sits AFTER the PREVIOUS "product_id" (no distance limit, no "type"
//    fallback), then majority-vote per id as before. Result on 11-23..11-28: 0 mixed, 0 without lineage.
// 3. RSHOW: records every listing's "Showing N products" so the runner can check completeness.
(() => {
  const W = window;
  const FLOOR = W.PW_RISE_FLOOR || 400;
  const _sleep = W.SLEEP;
  W.SLEEP = ms => new Promise(r => setTimeout(r, Math.max(ms || 0, FLOOR)));

  W.RSHOW = W.RSHOW || {};
  if (typeof W.RFETCH === "function") {
    const _rf = W.RFETCH;
    W.RFETCH = async arg => {
      const t = await _rf(arg);
      const m = typeof t === "string" ? t.match(/Showing\s+(\d+)\s+product/i) : null;
      if (m) W.RSHOW[String(arg)] = parseInt(m[1], 10);
      return t;
    };
  }

  if (typeof W.RSCAN === "function" && W.RS) {
    W.RSCAN = (t, brand) => {
      const idRe = /\\?"product_id\\?"\s*:\s*(\d+)/g;
      const slugRe = /\\?"url_slug\\?"\s*:\s*\\?"([^"\\]+)/g;
      const brandRe = /\\?"brand\\?"\s*:\s*\\?"([^"\\]+)/g;      // facet "brand":[ never matches
      const catRe = /\\?"category\\?"\s*:\s*\\?"(indica|sativa|hybrid)/gi;
      const ids = [], slugs = [], brands = [], cats = [];
      let m;
      while ((m = idRe.exec(t)) !== null) ids.push([m.index, m[1]]);
      while ((m = slugRe.exec(t)) !== null) slugs.push([m.index, m[1]]);
      while ((m = brandRe.exec(t)) !== null) brands.push([m.index, m[1]]);
      while ((m = catRe.exec(t)) !== null) cats.push([m.index, m[1].toLowerCase()]);
      const lastBetween = (arr, lo, hi) => { let v = null; for (const [p, x] of arr) { if (p >= hi) break; if (p > lo) v = x; } return v; };
      let added = 0;
      for (let i = 0; i < ids.length; i++) {
        const [pos, id] = ids[i], prevPos = i > 0 ? ids[i - 1][0] : -1;
        let slug = null;
        for (const [sp, sv] of slugs) if (sp > pos) { slug = sv; break; }
        const inlineBrand = lastBetween(brands, prevPos, pos);
        const typ = lastBetween(cats, prevPos, pos);
        if (!W.RS[id]) { W.RS[id] = { slugv: {}, typev: {}, brand: inlineBrand || brand || "" }; added++; }
        const e = W.RS[id];
        if (inlineBrand) e.brand = inlineBrand; else if (brand && !e.brand) e.brand = brand;
        if (slug) e.slugv[slug] = (e.slugv[slug] || 0) + 1;
        if (typ) e.typev[typ] = (e.typev[typ] || 0) + 1;
      }
      return { hits: ids.length, uniq: new Set(ids.map(x => x[1])).size, added };
    };
  }

  W.PWRISE = () => {
    const out = { show: W.RSHOW };
    if (W.RS && W.RROWS) {
      const ids = Object.keys(W.RS);
      out.ids = ids.length;
      out.noLineage = ids.filter(id => !Object.keys(W.RS[id].typev || {}).length).length;
      out.mixed = ids.filter(id => Object.keys(W.RS[id].typev || {}).length > 1).length;
      out.rows = Object.values(W.RROWS).filter(Boolean);
      out.resolved = Object.keys(W.RROWS).length;
    }
    if (W.RSEEN && typeof W.RMKROW === "function") {
      const ks = Object.keys(W.RSEEN).sort();
      out.n = ks.length;
      out.brands = typeof W.RVALS === "function" ? W.RVALS("brand").length : null;
      out.erows = ks.map(k => W.RMKROW(W.RSEEN[k]));
      out.storeIds = [...new Set(ks.map(k => String(W.RSEEN[k].store_id)))];
    }
    return out;
  };
  return "rise overrides ready (floor " + FLOOR + "ms)";
})();
