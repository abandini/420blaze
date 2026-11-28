#!/usr/bin/env node
// pull.mjs — code-driven dispensary menu pull (Playwright), the counterpart of the Cowork tasks
// terrasana-cleveland-terpene-grid / swfl-terpene-grid / the edibles task / the Story task.
//
// It does exactly what those tasks do, without a model in the loop: open a lightweight same-origin
// page (robots.txt) on each menu platform, inject the SAME helpers the tasks paste
// (_f_helpers.js, _f_rise.js, _e_helpers.js, _e_rise.js) plus the transport overlays in this folder,
// fire window.GO per store, poll window.P, read the rows back with page.evaluate (no console relay,
// no downloads), decode with _f_relay2rows.py, and run the SAME builders. Story is a plain Python
// pull (_story_pull_*.py) and runs here too.
//
//   node pull.mjs --workdir <terrasana copy> [--jobs flower,swfl,edibles,story] [--only key,key]
//                 [--headless] [--channel chrome] [--python python3.11] [--no-build] [--out DIR]
//
// --workdir is REQUIRED and must be a staged COPY of terrasana (see stage.sh): the builders write
// the xlsx into it and this script deletes last run's intermediates there first. It refuses to run
// inside the git repo so a test can never overwrite the production workbooks the feed builder ships.
import { chromium } from "playwright";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ARGS = parseArgs(process.argv.slice(2));
if (ARGS.help || !ARGS.workdir) {
  console.log("usage: node pull.mjs --workdir <staged terrasana copy> [--jobs flower,swfl,edibles,story] [--only k1,k2] [--headless] [--channel chrome] [--python BIN] [--no-build] [--out DIR] [--conc N]");
  process.exit(ARGS.help ? 0 : 2);
}
const WORK = path.resolve(ARGS.workdir);
if (!ARGS["allow-repo"] && (fs.existsSync(path.join(WORK, "..", ".git")) || fs.existsSync(path.join(WORK, ".git")))) {
  console.error(`refusing: ${WORK} looks like the git working tree (the feed builder ships what is in there). Stage a copy with stage.sh, or pass --allow-repo.`);
  process.exit(2);
}
const OUT_ROOT = path.resolve(ARGS.out || path.join(HERE, "out"));
const RUN_ID = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
const OUT = path.join(OUT_ROOT, RUN_ID);
const PY = ARGS.python || process.env.PY || "python3";
const HEADLESS = !!ARGS.headless;
const JOBS = String(ARGS.jobs || "flower,swfl,edibles,story").split(",").map(s => s.trim()).filter(Boolean);
const ONLY = ARGS.only ? new Set(String(ARGS.only).split(",")) : null;
const CONC = Number(ARGS.conc || 0);
const STORE_TIMEOUT = Number(ARGS["store-timeout"] || 25) * 60 * 1000;
const STORES = JSON.parse(fs.readFileSync(path.join(HERE, "stores.json"), "utf8"));

fs.mkdirSync(OUT, { recursive: true });
fs.mkdirSync(path.join(WORK, "_scratch", "edibles_pull"), { recursive: true });
const LOG = fs.createWriteStream(path.join(OUT, "run.log"), { flags: "a" });
const run = { id: RUN_ID, host: os.hostname(), started: iso(), headless: HEADLESS, jobs: JOBS, workdir: WORK,
              stores: {}, transport: [], builds: [], errors: [], story: null };

log(`=== pw pull ${RUN_ID} on ${run.host} jobs=${JOBS.join(",")} headless=${HEADLESS} workdir=${WORK}`);

const picked = {
  flower: pick(STORES.dutchie_flower), swfl: pick(STORES.dutchie_flower_swfl),
  riseFlower: pick(STORES.rise_flower), edibles: pick(STORES.dutchie_edibles), riseEdibles: pick(STORES.rise_edibles),
};
// Clear LAST run's intermediates for every store in scope, so a failed store can never be rebuilt
// from stale input stamped with today's date (the trap _e_agent_readme.md describes).
for (const s of [...(JOBS.includes("flower") ? picked.flower : []), ...(JOBS.includes("swfl") ? picked.swfl : []),
                 ...(JOBS.includes("flower") || JOBS.includes("swfl") ? picked.riseFlower.filter(r => JOBS.includes(r.key === "rise" ? "flower" : "swfl")) : [])])
  rmf(path.join(WORK, `_${s.key}_rows.json`));
if (JOBS.includes("edibles")) for (const s of [...picked.edibles, ...picked.riseEdibles]) rmf(path.join(WORK, "_scratch", "edibles_pull", `_e_${s.key}.txt`));

const launchOpts = {
  headless: HEADLESS,
  viewport: { width: 1200, height: 800 },
  args: ["--disable-background-timer-throttling", "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows",
         "--disable-blink-features=AutomationControlled", "--no-first-run", "--no-default-browser-check"],
  ignoreDefaultArgs: ["--enable-automation"],
};
if (ARGS.channel) launchOpts.channel = ARGS.channel;
const PROFILE = path.join(OUT_ROOT, "..", "profile");
let context;
try {
  context = await chromium.launchPersistentContext(PROFILE, launchOpts);
  context.on("close", () => { if (!run.closing) log("browser context closed unexpectedly"); });
} catch (e) {
  log(`browser launch failed: ${e.message}`); run.errors.push("launch " + e.message); finish(1);
}
const T0 = Date.now();
try {
  if (JOBS.includes("flower")) {
    await dutchieJob("flower", picked.flower, CONC || 2);
    for (const s of picked.riseFlower.filter(r => r.key === "rise")) await riseFlowerStore("flower", s);
  }
  if (JOBS.includes("swfl")) {
    await dutchieJob("swfl", picked.swfl, CONC || 2);
    for (const s of picked.riseFlower.filter(r => r.key === "rise_bonita")) await riseFlowerStore("swfl", s);
  }
  if (JOBS.includes("edibles")) {
    await dutchieJob("edibles", picked.edibles, CONC || 3);
    for (const s of picked.riseEdibles) await riseEdiblesStore(s);
  }
} catch (e) {
  log(`job error: ${e.stack || e}`); run.errors.push("job " + String(e.message || e).slice(0, 300));
}
run.closing = true;
try { await context.close(); } catch (e) {}
if (JOBS.includes("story")) storyJob();
run.pullSeconds = sec(T0);
if (!ARGS["no-build"]) build();
finish(run.errors.length ? 1 : 0);

// ------------------------------------------------------------------ jobs
async function dutchieJob(job, list, conc) {
  const helpers = job === "edibles" ? "_e_helpers.js" : "_f_helpers.js";
  const pwJob = job === "edibles" ? "edibles" : "flower";
  for (const api of ["api-3", "api-4"]) {
    const group = list.filter(s => s.api === api);
    if (!group.length) continue;
    const origin = api === "api-4" ? "https://dacut.com" : "https://dutchie.com";
    let todo = group;
    for (let round = 1; round <= 3 && todo.length; round++) {
    const page = await context.newPage();
    const t0 = Date.now();
    try {
      await page.goto(origin + "/robots.txt", { waitUntil: "domcontentloaded", timeout: 60000 });
      await page.evaluate(j => { window.PW_JOB = j; }, pwJob);
      await inject(page, path.join(WORK, helpers));
      await inject(page, path.join(HERE, "overrides.js"));
      log(`${job}/${api}: page ready, ${todo.length} store(s), concurrency ${conc}${round > 1 ? ` (round ${round})` : ""}`);
      await pool(todo, conc, s => pullDutchieStore(page, job, s));
      // a tab that died mid-pull (crash, close) takes its stores with it: give them a fresh page
      const died = todo.filter(s => /closed/i.test(run.stores[`${job}:${s.key}`]?.error || ""));
      if (died.length) { for (const s of died) { run.errors = run.errors.filter(e => !e.startsWith(`${job}:${s.key} `)); delete run.stores[`${job}:${s.key}`]; } log(`${job}/${api}: page died under ${died.map(s => s.key).join(",")}; retrying on a new page`); }
      todo = died;
      if (page.isClosed()) continue;
      const st = await page.evaluate(() => window.PWSTATUS());
      run.transport.push({ job, api, seconds: sec(t0), pqnf: st.pqnf, posts: st.posts, hashFixes: st.hashFixes, listRetries: st.listRetries,
                           HL: st.HL.slice(0, 8), HD: st.HD.slice(0, 8), qtextSrc: st.qtextSrc });
      if (st.pqnf) log(`${job}/${api}: PersistedQueryNotFound x${st.pqnf}, registered by POST x${st.posts}${st.hashFixes.length ? ", hash fixes " + st.hashFixes.join("; ") : ""}`);
    } catch (e) {
      log(`${job}/${api}: page error ${e.message}`);
      if (round === 3 || !/closed/i.test(e.message)) {
        run.errors.push(`${job}/${api} ${String(e.message).slice(0, 200)}`);
        for (const s of todo) if (!run.stores[`${job}:${s.key}`]) run.stores[`${job}:${s.key}`] = { job, key: s.key, status: "failed", error: "page " + String(e.message).slice(0, 200) };
        todo = [];
      }
    }
    await page.close().catch(() => {});
    }
  }
}

async function pullDutchieStore(page, job, s) {
  const rec = run.stores[`${job}:${s.key}`] = { job, key: s.key, label: s.label || s.key, started: iso(), status: "running" };
  const t0 = Date.now();
  try {
    let st = "";
    for (let attempt = 1; attempt <= 3; attempt++) {
      await page.evaluate(([k, a, i, p]) => window.GO(k, a, i, p), [s.key, s.api, s.id, s.pt]);
      st = await pollUntil(page, k => window.P(k), s.key, /^(DONE|PARTIAL|LISTERR|EX)/, STORE_TIMEOUT);
      rec.attempts = attempt; rec.progress = st;
      if (/^DONE/.test(st)) break;
      if (/^PARTIAL/.test(st) && attempt < 3) { log(`${job}:${s.key} ${st} -> resuming`); await sleep(3000); continue; }
      if (!/^PARTIAL/.test(st)) throw new Error(st);
    }
    rec.listOnly = await page.evaluate(k => window.PWFILL(k), s.key);
    const meta = await page.evaluate(k => window.PW.meta[k] || {}, s.key);
    const fails = await page.evaluate(k => window.PW.fails[k] || 0, s.key);
    const rows = await page.evaluate(k => window.PWROWS(k), s.key);
    Object.assign(rec, { listed: meta.listed, total: meta.total, reported: meta.reported, tested: meta.tested, noterp: meta.noterp,
                         detailFails: fails, rows: rows.length });
    if (job === "edibles") {
      const f = path.join(WORK, "_scratch", "edibles_pull", `_e_${s.key}.txt`);
      fs.writeFileSync(f, rows.length ? rows.join("\n") + "\n" : "");
      fs.copyFileSync(f, path.join(OUT, `e_${s.key}.txt`));
    } else {
      fs.writeFileSync(path.join(OUT, `relay_${s.key}.txt`), relayLines(s.key, rows));
    }
    if (meta.reported != null && meta.listed != null && meta.reported - meta.listed > 3) rec.warn = `listed ${meta.listed} of reported ${meta.reported}`;
    if (s.expect && meta.total != null && (meta.total < s.expect * 0.5 || meta.total > s.expect * 1.6)) rec.warn = (rec.warn ? rec.warn + "; " : "") + `count ${meta.total} outside band (~${s.expect})`;
    if (rec.listOnly) rec.warn = (rec.warn ? rec.warn + "; " : "") + `${rec.listOnly} list-only row(s) after retries`;
    rec.status = meta.total === 0 ? "empty" : "ok";
  } catch (e) {
    rec.status = "failed"; rec.error = String(e.message || e).slice(0, 300); run.errors.push(`${job}:${s.key} ${rec.error}`);
  }
  rec.seconds = sec(t0); rec.ended = iso();
  log(`${job}:${s.key} ${rec.status} ${rec.seconds}s listed=${rec.listed ?? "-"} total=${rec.total ?? "-"} tested=${rec.tested ?? "-"} noterp=${rec.noterp ?? "-"} fails=${rec.detailFails ?? "-"}${rec.warn ? " WARN " + rec.warn : ""}${rec.error ? " ERR " + rec.error : ""}`);
}

async function riseFlowerStore(job, s) {
  const rec = run.stores[`${job}:${s.key}`] = { job, key: s.key, label: s.label, started: iso(), status: "running" };
  const t0 = Date.now();
  const page = await context.newPage();
  try {
    await page.goto(s.origin + "/robots.txt", { waitUntil: "domcontentloaded", timeout: 60000 });
    await page.evaluate(([b, k]) => { window.RBASE = b; window.RKEY = k; }, [s.rbase, s.key]);
    await inject(page, path.join(WORK, "_f_rise.js"));
    await inject(page, path.join(HERE, "rise-overrides.js"));
    const info = await page.evaluate(async () => {
      const t = await window.RFETCH(window.RLIST);
      const f = window.RFACETS(t);
      return { showing: window.RTOTAL(t), brands: f ? Object.keys(f) : null, len: t.length, status: t.slice(0, 80) };
    });
    rec.showing = info.showing;
    if (!info.brands || !info.brands.length) throw new Error(`no brand facets (payload ${info.len} chars)`);
    log(`${job}:${s.key} listing says ${info.showing} flower, ${info.brands.length} brands; enumerating`);
    await page.evaluate(b => window.RENUM(b), info.brands);
    const en = await pollUntil(page, () => window.RP(), null, /^(DONE|EX)/, STORE_TIMEOUT);
    rec.enum = en;
    if (!/^DONE/.test(en)) throw new Error("enum " + en);
    let st = "";
    for (let attempt = 1; attempt <= 3; attempt++) {
      await page.evaluate(() => window.RGO());
      st = await pollUntil(page, () => window.RP(), null, /^(DONE|PARTIAL|EX)/, STORE_TIMEOUT);
      rec.attempts = attempt; rec.progress = st;
      if (/^DONE/.test(st)) break;
      if (/^PARTIAL/.test(st) && attempt < 3) { log(`${job}:${s.key} ${st} -> resuming`); await sleep(3000); continue; }
      if (!/^PARTIAL/.test(st)) throw new Error(st);
    }
    const r = await page.evaluate(() => window.PWRISE());
    const rows = r.rows || [];
    Object.assign(rec, { listed: r.ids, total: r.ids, tested: rows.length, noterp: (r.resolved || 0) - rows.length,
                         unresolved: (r.ids || 0) - (r.resolved || 0), mixed: r.mixed, noLineage: r.noLineage, rows: rows.length,
                         unmapped: await page.evaluate(() => window.RUNMAP()) });
    fs.writeFileSync(path.join(OUT, `relay_${s.key}.txt`), relayLines(s.key, rows));
    if (info.showing != null && r.ids !== info.showing) rec.warn = `ids ${r.ids} != showing ${info.showing}`;
    if (rec.unresolved) rec.warn = (rec.warn ? rec.warn + "; " : "") + `${rec.unresolved} unresolved detail(s)`;
    if (rec.mixed || rec.noLineage) rec.warn = (rec.warn ? rec.warn + "; " : "") + `lineage mixed ${rec.mixed} / none ${rec.noLineage}`;
    rec.status = rows.length ? "ok" : "empty";
  } catch (e) {
    rec.status = "failed"; rec.error = String(e.message || e).slice(0, 300); run.errors.push(`${job}:${s.key} ${rec.error}`);
  }
  await page.close().catch(() => {});
  rec.seconds = sec(t0); rec.ended = iso();
  log(`${job}:${s.key} ${rec.status} ${rec.seconds}s ids=${rec.listed ?? "-"} tested=${rec.tested ?? "-"} noterp=${rec.noterp ?? "-"} showing=${rec.showing ?? "-"}${rec.warn ? " WARN " + rec.warn : ""}${rec.error ? " ERR " + rec.error : ""}`);
}

async function riseEdiblesStore(s) {
  const rec = run.stores[`edibles:${s.key}`] = { job: "edibles", key: s.key, label: s.label, started: iso(), status: "running" };
  const t0 = Date.now();
  const page = await context.newPage();
  try {
    await page.goto(s.origin + "/robots.txt", { waitUntil: "domcontentloaded", timeout: 60000 });
    await inject(page, path.join(WORK, "_e_rise.js"));
    await inject(page, path.join(HERE, "rise-overrides.js"));
    await page.evaluate(() => { window.RUNRISE_LEAN().catch(e => { window.RPHASE = "EX " + String(e).slice(0, 80); window.RDONE = true; }); });
    const rep = await pollUntil(page, () => window.REPORT(), null, /done true/, STORE_TIMEOUT);
    rec.report = rep;
    if (!/done true/.test(rep)) throw new Error("enum " + rep);
    let r = await page.evaluate(() => window.PWRISE());
    const show = r.show || {};
    const seedSum = Object.entries(show).filter(([k]) => /^refinementList%5Broot_types%5D%5B%5D=(edible|tincture)$/.test(k)).reduce((a, [, v]) => a + v, 0);
    if (seedSum && r.n < seedSum) {
      // LEAN misses products that sit past the 24-hit cap in every query it makes; the saturation
      // pass from RUNRISE (category x brand_subtype, then brand x brand_subtype) finds the rest.
      log(`edibles:${s.key} n ${r.n} < showing ${seedSum}; running the saturation pass`);
      await page.evaluate(t => { window.PW_TARGET = t; }, seedSum);
      await page.evaluate(() => { window.RDONE = false; window.RPHASE = "saturate"; (async () => {
        try {
          const CATS = ["hybrid", "indica", "sativa", "cbd"], RT = ["edible", "tincture"];
          const subs = window.RVALS("brand_subtype"), brands = window.RVALS("brand");
          const target = window.PW_TARGET || 0, deadline = Date.now() + (window.PW_SAT_MS || 3 * 60 * 1000);
          const more = () => window.RCOUNT() < target && Date.now() < deadline;   // time-boxed: a few rows are not worth 15 minutes
          for (const c of CATS) for (const s of subs) { if (!more()) break; await window.RQUERY([["category", c], ["brand_subtype", s]]); }
          for (const rt of RT) for (const b of brands) for (const c of CATS) { if (!more()) break; await window.RQUERY([["root_types", rt], ["brand", b], ["category", c]]); }
          for (const b of brands) for (const s of subs) { if (!more()) break; await window.RQUERY([["brand", b], ["brand_subtype", s]]); }
        } catch (e) { window.RPHASE = "EX " + String(e).slice(0, 80); }
        window.RPHASE = "complete"; window.RDONE = true; })(); });
      const rep2 = await pollUntil(page, () => window.REPORT(), null, /done true/, STORE_TIMEOUT);
      rec.topup = rep2;
      r = await page.evaluate(() => window.PWRISE());
    }
    const rows = r.erows || [];
    Object.assign(rec, { listed: r.n, total: r.n, tested: rows.length, brands: r.brands, storeIds: r.storeIds, showing: seedSum || null, rows: rows.length });
    const f = path.join(WORK, "_scratch", "edibles_pull", `_e_${s.key}.txt`);
    fs.writeFileSync(f, rows.length ? rows.join("\n") + "\n" : "");
    fs.copyFileSync(f, path.join(OUT, `e_${s.key}.txt`));
    if (r.storeIds && (r.storeIds.length !== 1 || r.storeIds[0] !== "6013")) rec.warn = `store ids ${r.storeIds.join(",")} (expected 6013)`;
    if (seedSum && r.n < seedSum) rec.warn = (rec.warn ? rec.warn + "; " : "") + `n ${r.n} < showing ${seedSum} (rate-limit under-count?)`;
    if (s.expect && r.n < s.expect * 0.6) rec.warn = (rec.warn ? rec.warn + "; " : "") + `n ${r.n} well under expected ~${s.expect}`;
    rec.status = rows.length ? "ok" : "empty";
  } catch (e) {
    rec.status = "failed"; rec.error = String(e.message || e).slice(0, 300); run.errors.push(`edibles:${s.key} ${rec.error}`);
  }
  await page.close().catch(() => {});
  rec.seconds = sec(t0); rec.ended = iso();
  log(`edibles:${s.key} ${rec.status} ${rec.seconds}s n=${rec.listed ?? "-"} brands=${rec.brands ?? "-"} showing=${rec.showing ?? "-"}${rec.warn ? " WARN " + rec.warn : ""}${rec.error ? " ERR " + rec.error : ""}`);
}

function storyJob() {
  const t0 = Date.now();
  const rec = run.story = { script: STORES.story.script, status: "running" };
  const r = spawnSync(PY, [path.join(WORK, STORES.story.script)], { cwd: WORK, encoding: "utf8", timeout: 10 * 60 * 1000 });
  rec.seconds = sec(t0); rec.exit = r.status; rec.stdout = (r.stdout || "").trim().slice(-600); rec.stderr = (r.stderr || "").trim().slice(-600);
  for (const m of rec.stdout.matchAll(/^(med|rec) total (\d+) tested (\d+) noterp (\d+)/gm))
    run.stores[`story:story_${m[1]}`] = { job: "story", key: `story_${m[1]}`, status: "ok", listed: +m[2], total: +m[2], tested: +m[3], noterp: +m[4], seconds: rec.seconds };
  rec.status = r.status === 0 ? "ok" : "failed";
  if (r.status !== 0) run.errors.push("story " + (rec.stderr || "exit " + r.status).slice(0, 200));
  log(`story ${rec.status} ${rec.seconds}s ${rec.stdout.replace(/\n/g, " | ")}${rec.stderr ? " ERR " + rec.stderr.split("\n").pop() : ""}`);
}

// ------------------------------------------------------------------ build
function build() {
  const ok = k => run.stores[k] && run.stores[k].status === "ok";
  const relays = fs.readdirSync(OUT).filter(f => /^relay_.*\.txt$/.test(f)).map(f => path.join(OUT, f));
  if (relays.length) runPy("_f_relay2rows.py", [], {}, relays.map(f => fs.readFileSync(f, "utf8")).join(""));
  // run counts for the Notes sheets
  const rcPath = path.join(WORK, "_run_counts.json");
  let rc = {}; try { rc = JSON.parse(fs.readFileSync(rcPath, "utf8")); } catch (e) {}
  for (const r of Object.values(run.stores)) if (r.status === "ok" && r.job !== "edibles" && r.listed != null)
    rc[r.key] = { listed: r.listed, total: r.total, tested: r.tested, noterp: r.noterp };
  fs.writeFileSync(rcPath, JSON.stringify(rc, null, 1));
  if (JOBS.includes("flower")) {
    runPy("_build_grids.py", [], ok("flower:rise") ? {} : { SKIP_RISE: "1" });
    runPy("_build_cleveland.py");
    runPy("_build_monroe.py");
  }
  if (JOBS.includes("swfl")) runPy("_build_swfl.py");
  if (JOBS.includes("story") && run.story && run.story.status === "ok") runPy("_build_story.py");
  if (JOBS.includes("edibles")) {
    const keys = Object.values(run.stores).filter(r => r.job === "edibles" && r.status === "ok").map(r => r.key);
    if (keys.length) runPy("_build_edibles.py", keys);
  }
  const xlsx = fs.readdirSync(WORK).filter(f => f.endsWith(".xlsx")).map(f => ({ f, m: fs.statSync(path.join(WORK, f)).mtimeMs }))
    .filter(x => x.m >= T0).map(x => x.f).sort();
  run.workbooks = xlsx;
  log(`build: ${xlsx.length} workbook(s) written this run`);
}

function runPy(script, extra = [], env = {}, input) {
  const t0 = Date.now();
  const r = spawnSync(PY, [path.join(WORK, script), ...extra], { cwd: WORK, encoding: "utf8", env: { ...process.env, ...env }, timeout: 10 * 60 * 1000, input });
  const rec = { script, args: extra.length > 6 ? `${extra.length} args` : extra.map(a => path.basename(a)).join(" "), env: Object.keys(env).join(","), exit: r.status, seconds: sec(t0),
                stdout: (r.stdout || "").trim().slice(-1500), stderr: (r.stderr || "").trim().slice(-800) };
  run.builds.push(rec);
  fs.appendFileSync(path.join(OUT, "build.log"), `\n### ${script} ${rec.args} exit=${r.status}\n${r.stdout || ""}${r.stderr || ""}`);
  if (r.status !== 0) run.errors.push(`${script} exit ${r.status}: ${(r.stderr || "").trim().split("\n").pop()}`.slice(0, 300));
  log(`${script} exit=${r.status} ${rec.seconds}s${r.status !== 0 ? " ERR " + (r.stderr || "").trim().split("\n").pop() : ""}`);
}

// ------------------------------------------------------------------ helpers
async function inject(page, file) {
  const src = fs.readFileSync(file, "utf8");
  await page.evaluate("(() => {\n" + src + "\n})()");
  const have = await page.evaluate(() => ["GO", "P", "MKROW", "RGO", "RUNRISE_LEAN", "PWSTATUS", "PWRISE"].filter(k => typeof window[k] === "function").join(","));
  log(`inject ${path.basename(file)}: defines ${have || "nothing recognisable"}`);
  return have;
}
async function pollUntil(page, fn, arg, re, timeoutMs, every = 4000) {
  const t0 = Date.now();
  let last = "";
  while (Date.now() - t0 < timeoutMs) {
    await sleep(every);
    if (page.isClosed()) return "EVALERR page closed (browser window closed or crashed)";
    try { last = String(await page.evaluate(fn, arg)); } catch (e) { last = "EVALERR " + e.message; if (/closed/i.test(e.message)) return last; }
    if (re.test(last)) return last;
  }
  return "TIMEOUT after " + Math.round((Date.now() - t0) / 1000) + "s: " + last;
}
async function pool(items, n, worker) {
  const q = items.slice();
  await Promise.all(Array.from({ length: Math.min(n, q.length) }, async () => { while (q.length) await worker(q.shift()); }));
}
function relayLines(key, rows, per = 25) {
  const out = [];
  for (let i = 0; i * per < rows.length; i++) out.push("R~" + key + "~" + i + "~" + rows.slice(i * per, (i + 1) * per).join("~"));
  return out.length ? out.join("\n") + "\n" : "";
}
function pick(list) { return (list || []).filter(s => !ONLY || ONLY.has(s.key)); }
function rmf(p) { try { fs.unlinkSync(p); } catch (e) {} }
function iso() { return new Date().toISOString(); }
function sec(t0) { return Math.round((Date.now() - t0) / 100) / 10; }
function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }
function log(s) { const line = `[${new Date().toISOString().slice(11, 19)}] ${s}`; console.log(line); LOG.write(line + "\n"); }
function parseArgs(av) {
  const o = {};
  for (let i = 0; i < av.length; i++) {
    const a = av[i];
    if (!a.startsWith("--")) continue;
    const k = a.slice(2);
    if (i + 1 < av.length && !av[i + 1].startsWith("--")) o[k] = av[++i]; else o[k] = true;
  }
  return o;
}
function finish(code) {
  run.ended = iso(); run.seconds = Math.round((Date.now() - new Date(run.started).getTime()) / 100) / 10;
  const ok = Object.values(run.stores).filter(r => r.status === "ok").length, bad = Object.values(run.stores).filter(r => r.status !== "ok").length;
  run.summary = { ok, notOk: bad, rows: Object.values(run.stores).reduce((a, r) => a + (r.rows || r.tested || 0), 0), errors: run.errors.length };
  fs.writeFileSync(path.join(OUT, "run.json"), JSON.stringify(run, null, 1));
  fs.writeFileSync(path.join(OUT_ROOT, "latest.json"), JSON.stringify(run, null, 1));
  fs.appendFileSync(path.join(OUT_ROOT, "history.tsv"), [RUN_ID, run.host, JOBS.join("+"), run.seconds, ok, bad, run.summary.rows, run.errors.length].join("\t") + "\n");
  log(`=== done in ${run.seconds}s: ${ok} store(s) ok, ${bad} not ok, ${run.errors.length} error(s) -> ${OUT}`);
  LOG.end(); process.exitCode = code;
  if (code && run.errors.length) for (const e of run.errors) console.error("  ! " + e);
  process.exit(code);
}
