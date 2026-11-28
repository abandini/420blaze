// overrides.js — Dutchie TRANSPORT overlay for the code-driven pull (terrasana/pw/pull.mjs).
//
// Inject AFTER _f_helpers.js (flower) or _e_helpers.js (edibles) on a dutchie.com or dacut.com
// page, with window.PW_JOB set to "flower" or "edibles" first. It replaces only the transport
// layer (GQL / LISTALL / DETAIL / GO). Row SHAPING (MKROW, CL, NUM, CANON, INFUSED, M, P) stays
// in the shared helpers so the wire format cannot drift from _f_relay2rows.py / _build_edibles.py.
//
// Why an overlay and not a fix to the helpers: the Cowork tasks have been repairing these same
// things in-page every night since 2026-11-20 without touching the files on disk (see
// terrasana/_scratch_run11*/NOTES.md and _scratch/edibles_pull/_NOTES_11*.md). During the
// side-by-side week the shared helpers stay as they are so the Cowork baseline is unchanged.
//
// What it carries:
//   1. The persisted-query hashes that work as of 2026-11-25..28 (the HL/HD in the helpers are dead):
//        FilteredProducts            91c683bf…afd35  (productsFilter.ignoreQuantityThresholds=false,
//                                                     no top-level includeCannabinoids)
//        IndividualFilteredProduct   a9aeee34…dafcb  (flower;  variables {includeEnterpriseSpecials:false, productsFilter})
//                                    d8cd8bcb…67b3   (edibles; variables {productsFilter})
//   2. Self-repair: on PersistedQueryNotFound the query text is recovered from the storefront's
//      _next chunk (CORS-readable), sha256'd with crypto.subtle, and the request is re-sent as a
//      POST carrying the text (Apollo registration). If the hash changed, the new one is adopted.
//   3. Retries: list pages retry transient GraphQL errors; DETAIL retries 4x with backoff and
//      returns null only when it truly failed, so GO can leave the slot EMPTY (resumable) instead
//      of silently writing a list-only row. window.PWFILL(key) fills the leftovers at the end and
//      reports how many.
//   4. Counters in window.PW: pqnf, posts, hashFixes, fails[key], meta[key].
(() => {
  const W = window;
  const JOB = W.PW_JOB === "edibles" ? "edibles" : "flower";
  const STATE = JOB === "edibles" ? (W.EJOB = W.EJOB || { rows: {}, prods: {} })
                                  : (W.FJOB = W.FJOB || { rows: {}, prods: {}, meta: {} });
  if (JOB === "flower" && !W.FJOB.meta) W.FJOB.meta = {};
  W.PW = W.PW || { job: JOB, pqnf: 0, posts: 0, hashFixes: [], fails: {}, meta: {}, listRetries: 0 };

  W.HL = "91c683bfbce943059b6c958264577c1cff4a2623889a1c9db0be4a10ca7afd35";
  W.HD = JOB === "edibles"
    ? "d8cd8bcbb8a03ed155bdeb6c9409cf84021e3885a5f57e89c5db6936baae67b3"
    : "a9aeee341745c36db4bf0df6865bce8e06eefb4385b67aed2697edcf2c6dafcb";

  const IS4 = location.hostname === "dacut.com";
  const BASE = IS4 ? "https://dacut.com/api-4/graphql" : "https://dutchie.com/api-3/graphql";
  // a storefront page on THIS origin whose HTML lists the _next chunks (for query-text recovery)
  const STOREFRONT = IS4 ? "/stores/dacut-monroe/products/flower" : "/dispensary/terrasana-cleveland";

  W.SHA256 = async s => {
    const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
    return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join("");
  };

  // Recover the GraphQL query text for an operation from the storefront JS. The text sits in a
  // single-quoted  body:'…'  literal that contains "query <op>(" (fragments in front).
  W.QTEXT = W.QTEXT || {};
  W.FETCHQTEXT = async op => {
    if (W.QTEXT[op]) return W.QTEXT[op];
    let html = "";
    try { html = await (await fetch(STOREFRONT, { credentials: "omit" })).text(); } catch (e) { return null; }
    const urls = [...new Set([...html.matchAll(/(?:https?:\/\/[^"' ]+)?\/_next\/static\/[^"' ]+?\.js/g)]
      .map(m => { try { return new URL(m[0], location.origin).href; } catch (e) { return null; } }).filter(Boolean))];
    urls.sort((a, b) => (/_app-/.test(b) ? 1 : 0) - (/_app-/.test(a) ? 1 : 0));   // _app chunk first
    for (const u of urls) {
      let js = "";
      try { js = await (await fetch(u)).text(); } catch (e) { continue; }
      const i = js.indexOf("query " + op + "(");
      if (i < 0) continue;
      const b = js.lastIndexOf("body:'", i);
      if (b < 0 || i - b > 20000) continue;
      let j = b + 6, s = "";
      while (j < js.length) {
        const c = js[j];
        if (c === "\\") { s += c + js[j + 1]; j += 2; continue; }
        if (c === "'") break;
        s += c; j++;
      }
      let text = null;
      try { text = (0, eval)("'" + s + "'"); } catch (e) {
        try { text = JSON.parse('"' + s.replace(/\\'/g, "'").replace(/"/g, '\\"') + '"'); } catch (e2) {}
      }
      if (text && text.includes("query " + op)) { W.QTEXT[op] = text; W.QTEXT[op + "_src"] = u; return text; }
    }
    return null;
  };

  const isPQNF = j => !!(j && j.errors && j.errors.some(e => /PersistedQueryNotFound/i.test((e && e.message) || JSON.stringify(e))));

  W.GQL = async (api, op, hash, v) => {
    const headers = { "content-type": "application/json", "x-apollo-operation-name": op };
    const opts = { headers };
    if (api === "api-4") opts.referrer = W.API4_REFERRER;
    const ext = { persistedQuery: { version: 1, sha256Hash: hash } };
    const url = BASE + "?operationName=" + op + "&variables=" + encodeURIComponent(JSON.stringify(v))
      + "&extensions=" + encodeURIComponent(JSON.stringify(ext));
    let j;
    try { j = await (await fetch(url, opts)).json(); } catch (e) { j = { errors: [{ message: "fetch " + String(e).slice(0, 80) }] }; }
    if (!isPQNF(j)) return j;
    W.PW.pqnf++;
    const text = await W.FETCHQTEXT(op);
    if (!text) return j;
    const h2 = await W.SHA256(text);
    if (h2 !== hash) {
      W.PW.hashFixes.push(op + " " + hash.slice(0, 8) + "->" + h2.slice(0, 8));
      if (op === "FilteredProducts") W.HL = h2; else W.HD = h2;
    }
    W.PW.posts++;
    try {
      const r = await fetch(BASE, { ...opts, method: "POST",
        body: JSON.stringify({ operationName: op, variables: v, query: text, extensions: { persistedQuery: { version: 1, sha256Hash: h2 } } }) });
      return await r.json();
    } catch (e) { return { errors: [{ message: "post " + String(e).slice(0, 80) }] }; }
  };

  W.LISTALL = async (api, id, pt) => {
    let all = [], page = 0, perPage = 100, total = null, retries = 0;
    while (page < 25) {
      const pf = JOB === "edibles"
        ? { dispensaryId: id, pricingType: pt, strainTypes: [], subcategories: [], Status: "Active", types: ["Edible", "Tincture"],
            useCache: false, isDefaultSort: true, sortDirection: 1, sortBy: null, bypassOnlineThresholds: false, isKioskMenu: false,
            removeProductsBelowOptionThresholds: true, ignoreQuantityThresholds: false }
        : { productIds: [], dispensaryId: id, pricingType: pt, strainTypes: [], subcategories: [], Status: "Active", types: ["Flower"],
            useCache: false, isDefaultSort: false, sortBy: "relevance", sortDirection: 1, bypassOnlineThresholds: false, isKioskMenu: false,
            removeProductsBelowOptionThresholds: true, platformType: "ONLINE_MENU", preOrderType: null, ignoreQuantityThresholds: false };
      const v = { includeEnterpriseSpecials: false, productsFilter: pf, page, perPage };
      const j = await W.GQL(api, "FilteredProducts", W.HL, v);
      if (j.errors) {
        if (retries < 3) { retries++; W.PW.listRetries++; await W.SLEEP(1500 * retries); continue; }   // transient GraphQL errors clear on retry
        return { error: JSON.stringify(j.errors).slice(0, 200), all };
      }
      const fp = j.data && j.data.filteredProducts;
      const prods = (fp && fp.products) || [];
      all = all.concat(prods);
      const t = fp && fp.queryInfo && fp.queryInfo.totalCount;
      if (t != null) total = t;
      // Only stop on an empty page or once totalCount is reached — Dutchie returns short pages mid-catalog.
      if (prods.length === 0 || (total && all.length >= total)) return { all, total };
      page++; await W.SLEEP(150);
    }
    return { all, total };
  };

  // null = failed after retries (slot stays empty, resumable); false = product gone (0 results).
  W.DETAIL = async (api, id, cName) => {
    const pf = { cName, dispensaryId: id, removeProductsBelowOptionThresholds: false, isKioskMenu: false,
                 bypassKioskThresholds: false, bypassOnlineThresholds: true, Status: "All", platformType: "ONLINE_MENU" };
    const v = JOB === "edibles" ? { productsFilter: pf } : { includeEnterpriseSpecials: false, productsFilter: pf };
    for (let a = 0; a < 4; a++) {
      let j = null;
      try { j = await W.GQL(api, "IndividualFilteredProduct", W.HD, v); } catch (e) {}
      const ps = j && j.data && j.data.filteredProducts && j.data.filteredProducts.products;
      if (ps && ps.length) return ps[0];
      if (ps && ps.length === 0 && !(j && j.errors)) return false;
      await W.SLEEP(400 * (a + 1));
    }
    return null;
  };

  W.GO = (key, api, id, pt) => {
    if (W.PROG[key] && /^run/.test(W.PROG[key])) return "busy " + key + " " + W.PROG[key];
    W.PROG[key] = "run list";
    W.PW.fails[key] = 0;
    (async () => {
      try {
        if (!STATE.prods[key]) {
          const res = await W.LISTALL(api, id, pt);
          if (res.error) { W.PROG[key] = "LISTERR " + res.error.replace(/[?&=]/g, "_").slice(0, 160); return; }
          const prods = JOB === "flower" ? res.all.filter(p => !W.INFUSED.test(p.Name || "")) : res.all;
          STATE.prods[key] = prods; STATE.rows[key] = [];
          const meta = { listed: res.all.length, total: prods.length, reported: res.total };
          W.PW.meta[key] = meta;
          if (JOB === "flower") W.FJOB.meta[key] = meta;
        }
        const prods = STATE.prods[key], rows = STATE.rows[key];
        const CH = JOB === "flower" ? 8 : 4;
        for (let i = 0; i < prods.length; i += CH) {
          const idxs = [];
          for (let k = i; k < Math.min(i + CH, prods.length); k++) if (rows[k] === undefined) idxs.push(k);
          if (idxs.length) {
            await Promise.all(idxs.map(async k => {
              let d = null;
              try { d = await W.DETAIL(api, id, prods[k].cName); } catch (e) { d = null; }
              if (d === null) { W.PW.fails[key]++; return; }          // leave empty => resumable
              rows[k] = W.MKROW(prods[k], d || null);                 // flower: null = no terpene data
            }));
          }
          W.PROG[key] = "run " + Math.min(i + CH, prods.length) + "/" + prods.length;
          await W.SLEEP(JOB === "flower" ? 80 : 100);
        }
        let miss = 0;
        for (let k = 0; k < prods.length; k++) if (rows[k] === undefined) miss++;
        const tested = rows.filter(Boolean).length;
        const meta = W.PW.meta[key] || {};
        meta.tested = tested; meta.noterp = prods.length - miss - tested; meta.missing = miss;
        W.PROG[key] = (miss ? "PARTIAL " : "DONE ") + prods.length + " tested " + tested + (miss ? " missing " + miss : "");
      } catch (e) { W.PROG[key] = "EX " + String(e).replace(/[?&=]/g, "_").slice(0, 160); }
    })();
    return "fired " + key;
  };

  // Fill slots that never got a detail with a list-only row; returns how many were filled.
  W.PWFILL = key => {
    const prods = STATE.prods[key] || [], rows = STATE.rows[key] || [];
    let n = 0;
    for (let k = 0; k < prods.length; k++) if (rows[k] === undefined) { rows[k] = W.MKROW(prods[k], null); n++; }
    const meta = W.PW.meta[key];
    if (meta) { meta.tested = rows.filter(Boolean).length; meta.noterp = prods.length - meta.tested; meta.missing = 0; meta.listOnly = n; }
    return n;
  };

  // Rows out, no console relay: the runner reads this with page.evaluate.
  W.PWROWS = key => (STATE.rows[key] || []).filter(Boolean);
  W.PWSTATUS = () => ({ pqnf: W.PW.pqnf, posts: W.PW.posts, hashFixes: W.PW.hashFixes, listRetries: W.PW.listRetries,
                        fails: W.PW.fails, meta: W.PW.meta, HL: W.HL, HD: W.HD, qtextSrc: Object.keys(W.QTEXT).filter(k => k.endsWith("_src")).map(k => W.QTEXT[k]) });
  return "pw overrides ready (" + JOB + ")";
})();
