#!/usr/bin/env python3
"""compare.py — side-by-side report: Cowork-task workbooks vs code-job workbooks.

    python3 compare.py [--prod DIR] [--code DIR] [--runs DIR] [--out report.md]

  --prod   the production terrasana/ (what the Cowork tasks write; default: ../ relative to this file)
  --code   the code job's working copy (default: ./mini/terrasana after fetch-mini.sh)
  --runs   the code job's pw/out directory (default: ./mini/out)

Efficacy: per workbook present on both sides, row counts, pull dates, products only on one side,
and cells that differ (THC %, Total Terps %, the 11 terpenes; tolerance 0.005).
Efficiency: the code job's run.json gives wall time per store and in total; the Cowork side has no
machine log, so its window is read from file mtimes (_scratch_run<MMDD>/marker -> last flower xlsx;
_scratch/edibles_pull/_NOTES_<MMDD>.md -> last edibles xlsx). Model cost for the Cowork side is not
on disk; read it from the Claude usage page.
"""
import argparse, datetime, glob, json, os, re, sys
from openpyxl import load_workbook

HERE = os.path.dirname(os.path.abspath(__file__))
TERPS = ["Beta Myrcene","Limonene","Beta Caryophyllene","Linalool","Humulene","Alpha Pinene","Beta Pinene",
         "Bisabolol","Caryophyllene Oxide","Eucalyptol","Nerolidol"]
NUMCOLS = ["THC %","Total Terps %"] + TERPS
TOL = 0.005

def read_grid(path):
    wb = load_workbook(path, read_only=True, data_only=True)
    ws = wb.worksheets[0]
    rows = ws.iter_rows(values_only=True)
    header = [str(h).strip() if h is not None else "" for h in next(rows)]
    idx = {h: i for i, h in enumerate(header)}
    out = {}
    for r in rows:
        if r is None or not any(v not in (None, "") for v in r): continue
        name = str(r[idx.get("Product", 0)] or "").strip()
        brand = str(r[idx["Brand"]] or "").strip() if "Brand" in idx else ""
        key = (name, brand)
        vals = {}
        for c in NUMCOLS:
            if c in idx:
                v = r[idx[c]]
                vals[c] = float(v) if isinstance(v, (int, float)) else None
        out[key] = vals
    pull = None
    if "Notes" in wb.sheetnames:
        for r in wb["Notes"].iter_rows(values_only=True):
            line = " ".join(str(v) for v in r if v is not None)
            if "pull" in line.lower():
                m = re.search(r"\d{4}-\d{2}-\d{2}", line)
                if m: pull = m.group(0); break
    wb.close()
    return out, pull, header

def compare_dir(prod, code):
    names = sorted(set(os.path.basename(p) for p in glob.glob(os.path.join(prod, "*.xlsx")))
                   | set(os.path.basename(p) for p in glob.glob(os.path.join(code, "*.xlsx"))))
    rows = []
    for n in names:
        a, b = os.path.join(prod, n), os.path.join(code, n)
        rec = {"file": n, "prod": os.path.exists(a), "code": os.path.exists(b)}
        if rec["prod"]:
            ga, pa, _ = read_grid(a); rec["prod_rows"], rec["prod_pull"] = len(ga), pa
            rec["prod_mtime"] = datetime.datetime.fromtimestamp(os.path.getmtime(a)).strftime("%m-%d %H:%M")
        if rec["code"]:
            gb, pb, _ = read_grid(b); rec["code_rows"], rec["code_pull"] = len(gb), pb
            rec["code_mtime"] = datetime.datetime.fromtimestamp(os.path.getmtime(b)).strftime("%m-%d %H:%M")
        if rec["prod"] and rec["code"]:
            only_a = sorted(set(ga) - set(gb)); only_b = sorted(set(gb) - set(ga))
            both = set(ga) & set(gb)
            diffs = 0; examples = []
            for k in both:
                for c in NUMCOLS:
                    va, vb = ga[k].get(c), gb[k].get(c)
                    if va is None and vb is None: continue
                    if va is None or vb is None or abs(va - vb) > TOL:
                        diffs += 1
                        if len(examples) < 3: examples.append(f"{k[0][:28]} {c} {va}→{vb}")
            rec.update(only_prod=len(only_a), only_code=len(only_b), common=len(both), cell_diffs=diffs,
                       examples=examples, ex_prod=[k[0][:40] for k in only_a[:3]], ex_code=[k[0][:40] for k in only_b[:3]])
        rows.append(rec)
    return rows

def cowork_windows(prod):
    """Approximate wall-clock windows of the Cowork tasks from file mtimes, per date."""
    out = {}
    for d in glob.glob(os.path.join(prod, "_scratch_run[0-9][0-9][0-9][0-9]")):
        mmdd = d[-4:]
        marker = os.path.join(d, "marker"); notes = os.path.join(d, "NOTES.md")
        if os.path.exists(marker) and os.path.exists(notes):
            t0 = os.path.getmtime(marker); t1 = os.path.getmtime(notes)
            out.setdefault(mmdd, {})["flower"] = (t0, t1)
    for n in glob.glob(os.path.join(prod, "_scratch", "edibles_pull", "_NOTES_[0-9][0-9][0-9][0-9].md")):
        mmdd = n[-7:-3]
        t1 = os.path.getmtime(n)
        xl = [os.path.getmtime(p) for p in glob.glob(os.path.join(prod, "*_edibles.xlsx"))
              if datetime.datetime.fromtimestamp(os.path.getmtime(p)).strftime("%m%d") == mmdd]
        if xl: out.setdefault(mmdd, {})["edibles"] = (min(xl) - 10 * 60, max(max(xl), t1))   # xlsx are written at the end; pull starts earlier (unknown), 10 min nominal
    return out

def fmt_t(t): return datetime.datetime.fromtimestamp(t).strftime("%m-%d %H:%M")

def code_runs(runs_dir):
    out = []
    for p in sorted(glob.glob(os.path.join(runs_dir, "*", "run.json"))):
        try: r = json.load(open(p))
        except Exception: continue
        st = r.get("stores", {})
        ok = [v for v in st.values() if v.get("status") == "ok"]
        bad = [v for v in st.values() if v.get("status") != "ok"]
        tr = r.get("transport", [])
        out.append({"id": r["id"], "host": r.get("host"), "started": r.get("started", "")[:16].replace("T", " "),
                    "seconds": r.get("seconds"), "pullSeconds": r.get("pullSeconds"), "ok": len(ok), "bad": len(bad),
                    "rows": sum(v.get("rows") or v.get("tested") or 0 for v in ok),
                    "pqnf": sum(t.get("pqnf", 0) for t in tr), "posts": sum(t.get("posts", 0) for t in tr),
                    "hashFixes": sum(len(t.get("hashFixes", [])) for t in tr),
                    "detailFails": sum(v.get("detailFails") or 0 for v in st.values()),
                    "listOnly": sum(v.get("listOnly") or 0 for v in st.values()),
                    "warns": [f"{k}: {v['warn']}" for k, v in st.items() if v.get("warn")],
                    "errors": r.get("errors", []), "workbooks": len(r.get("workbooks", []))})
    return out

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--prod", default=os.path.join(HERE, ".."))
    ap.add_argument("--code", default=os.path.join(HERE, "mini", "terrasana"))
    ap.add_argument("--runs", default=os.path.join(HERE, "mini", "out"))
    ap.add_argument("--out", default=None)
    a = ap.parse_args()
    L = []
    L.append(f"# Cowork tasks vs code job — {datetime.date.today().isoformat()}\n")
    L.append(f"prod (Cowork): `{os.path.abspath(a.prod)}`  \ncode (pw): `{os.path.abspath(a.code)}`\n")
    runs = code_runs(a.runs) if os.path.isdir(a.runs) else []
    L.append("## Efficiency\n")
    L.append("### Code job runs (run.json)\n")
    L.append("| run | host | wall s | pull s | stores ok / not | rows | PQNF→POST | hash fixes | detail fails | list-only | workbooks | errors |")
    L.append("|---|---|---:|---:|---|---:|---|---:|---:|---:|---:|---:|")
    for r in runs:
        L.append(f"| {r['started']} | {r['host']} | {r['seconds']} | {r['pullSeconds']} | {r['ok']} / {r['bad']} | {r['rows']} | {r['pqnf']}→{r['posts']} | {r['hashFixes']} | {r['detailFails']} | {r['listOnly']} | {r['workbooks']} | {len(r['errors'])} |")
    for r in runs:
        for w in r["warns"]: L.append(f"- {r['started']} WARN {w}")
        for e in r["errors"]: L.append(f"- {r['started']} ERROR {e}")
    L.append("\n### Cowork task windows (from file mtimes; the tasks keep no machine log)\n")
    cw = cowork_windows(a.prod)
    L.append("| date | flower task | edibles task |")
    L.append("|---|---|---|")
    for mmdd in sorted(cw):
        f = cw[mmdd].get("flower"); e = cw[mmdd].get("edibles")
        fs = f"{fmt_t(f[0])} → {fmt_t(f[1])} (~{int((f[1]-f[0])/60)} min)" if f else "—"
        es = f"…→ {fmt_t(e[1])} (xlsx written {fmt_t(e[0]+600)})" if e else "—"
        L.append(f"| {mmdd[:2]}-{mmdd[2:]} | {fs} | {es} |")
    L.append("\nModel cost of the Cowork tasks is not on disk — read it from the Claude usage page for the same dates.\n")
    L.append("## Efficacy (workbook by workbook)\n")
    if os.path.isdir(a.code):
        rows = compare_dir(a.prod, a.code)
        L.append("| workbook | Cowork rows (pull, written) | code rows (pull, written) | common | only Cowork | only code | cell diffs |")
        L.append("|---|---|---|---:|---:|---:|---:|")
        for r in rows:
            p = f"{r.get('prod_rows','—')} ({r.get('prod_pull','?')}, {r.get('prod_mtime','?')})" if r["prod"] else "missing"
            c = f"{r.get('code_rows','—')} ({r.get('code_pull','?')}, {r.get('code_mtime','?')})" if r["code"] else "missing"
            L.append(f"| {r['file']} | {p} | {c} | {r.get('common','')} | {r.get('only_prod','')} | {r.get('only_code','')} | {r.get('cell_diffs','')} |")
        for r in rows:
            if r.get("only_prod") or r.get("only_code") or r.get("cell_diffs"):
                bits = []
                if r.get("ex_prod"): bits.append("only Cowork: " + "; ".join(r["ex_prod"]))
                if r.get("ex_code"): bits.append("only code: " + "; ".join(r["ex_code"]))
                if r.get("examples"): bits.append("diffs: " + "; ".join(r["examples"]))
                L.append(f"- **{r['file']}** — " + " | ".join(bits))
        L.append("\nNotes: a product only on one side is usually a menu change between the two pull times (compare the pull dates and written times), "
                 "not a miss. Cell diffs at the 0.005 level are rounding; larger ones are menu edits or a parsing difference worth a look.")
    else:
        L.append(f"(code dir {a.code} not found — run fetch-mini.sh first)")
    text = "\n".join(L) + "\n"
    if a.out: open(a.out, "w").write(text); print(f"wrote {a.out}")
    else: sys.stdout.write(text)

if __name__ == "__main__":
    main()
