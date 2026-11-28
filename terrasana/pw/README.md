# `terrasana/pw` — the code job (Playwright) for the dispensary menu pulls

Started 2026-11-28 as a one-week side-by-side with the Claude Desktop (Cowork) scheduled tasks
that produce the `terrasana/*.xlsx` feed inputs. Bill: "keep both jobs running this week so we can
compare efficiency and efficacy, let the best job win."

## What it is

The Cowork tasks are already scripts with a model as the hand: a tab on `dutchie.com/robots.txt`
(same origin as the GraphQL API), the helpers in this folder's parent pasted in, `window.GO` per
store, `window.P` polled, rows relayed out, Python builders run. `pull.mjs` does the same steps
with Playwright driving a real Chrome window, and reads the rows back with `page.evaluate`.
No console relay, no downloads, no model.

| piece | role |
|---|---|
| `pull.mjs` | the runner: jobs `flower` (13 Dutchie + RISE Cleveland), `swfl` (7 Dutchie + RISE Bonita), `edibles` (13 Dutchie + RISE), `story` (LeafBridge API, Python) |
| `overrides.js` | Dutchie **transport** overlay injected after `_f_helpers.js` / `_e_helpers.js`: the hashes that actually work, PersistedQueryNotFound self-repair (query text from the storefront chunk, POST registration, hash adoption), retries, resumable detail slots |
| `rise-overrides.js` | RISE overlay: pacing floor (400 ms), the 11-23 lineage rule the Cowork runs apply in-page, "Showing N" capture |
| `stores.json` | store registry (keys/ids match the builders and task prompts) |
| `stage.sh` | copies scripts (never workbooks) to a working dir, local or `user@host:path` |
| `run.sh` + `com.420blazin.pw-pull.plist` | launchd entry on the mini, 03:00 ET daily |
| `deploy-mini.sh` / `fetch-mini.sh` | push the machinery to the mini / pull its workbooks + logs back |
| `compare.py` | the side-by-side report (efficacy per workbook, efficiency per run) |

Row shaping stays in the shared helpers (`MKROW`, `CANON`, …) so the wire format cannot drift from
`_f_relay2rows.py` and `_build_edibles.py`. The shared helpers and builders are **not modified**;
during the comparison week the Cowork baseline is exactly what it was.

## Where it runs and why

- **Mac mini**, user `auto1`, staged copy at `~/420blaze-pull/terrasana` (no git clone needed).
  The builders write their xlsx there; the laptop's production `terrasana/` is untouched.
  `pull.mjs` refuses to run inside the git working tree for that reason.
- **Headed Chrome, in the GUI session.** Measured 2026-11-28: Dutchie's Cloudflare front answers a
  headless Chrome page with 403 "Attention Required" and a headed window on the same machine with
  JSON. So the job runs from launchd's `gui/<uid>` domain (the mini never sleeps and `auto1` is
  logged in at the console). Running `node pull.mjs` over a bare ssh shell cannot open a window.
- Chrome via `--channel chrome` (the installed Google Chrome), persistent profile in `pw/profile/`.

## Running

```bash
# laptop, test against a scratch copy (a Chrome window opens for a few minutes)
bash stage.sh /tmp/pwtest
node pull.mjs --workdir /tmp/pwtest --jobs flower --only terra,klutch --channel chrome --no-build

# deploy / redeploy to the mini and start a run now
bash deploy-mini.sh kick
ssh auto1@100.87.157.29 'tail -f ~/420blaze-pull/terrasana/pw/out/run.sh.log'

# the comparison (laptop)
bash fetch-mini.sh            # -> pw/mini/report-<date>.md
```

Per run: `pw/out/<runId>/run.json` (per store: seconds, listed/total/tested/noterp, detail fails,
list-only fills, warnings; per page: PQNF count, POSTs, hash fixes; builder exits), `run.log`,
`build.log`, the relay/intermediate files; `out/history.tsv` one line per run.

## Known edges

- `_build_grids.py` needs `_terra_rows.json` and `_dacut_rows.json`; `_build_monroe.py` needs all
  four Monroe stores. A failed store there fails that builder for the run (logged, other builders
  still run). RISE Cleveland failing is handled (`SKIP_RISE=1`).
- `_build_story.py` carries hard-coded Notes totals (223/226, 10/10); the true counts are in run.json.
- Intermediates of every store in scope are deleted before the pull, so a failed store can never be
  rebuilt from a stale file stamped with today's date.
- RISE edibles: the LEAN enumeration lands 3 short of the menu's own "Showing N" (51 vs 54 on
  2026-11-28); a 23-minute saturation pass on the mini found nothing more, so the pass is now
  capped at 3 minutes and the shortfall is reported as a WARN. The Cowork run of the same morning
  reported 56. Worth a look if the gap grows.
- If Dutchie rotates a hash, the overlay recovers the query text from the storefront chunk and
  registers it by POST; `run.json` → `transport[].hashFixes` records the change. If the storefront
  moves the text, that is the repair path for a human or a Claude session.

## The comparison (week of 2026-11-28)

Efficacy: `compare.py` lines up each workbook from both sides (row counts, pull dates, products
only on one side, cell-level diffs). Efficiency: code-job wall time per run from `run.json`;
Cowork wall time from file mtimes (`_scratch_run<MMDD>/marker` to its `NOTES.md`); Cowork model
cost from the Claude usage page (not on disk). Decision is Bill's at the end of the week.

Baseline note: on 2026-11-28 Bill asked for the shared helpers to be repaired on disk (working
Dutchie hashes and query shapes, the RISE lineage rule and pacing), because the Cowork agents had
been re-deriving those fixes in-page every night since 11-20. Cowork runs from 11-29 onward are
therefore steady-state; the 11-20..11-28 runs carried that repair cost. The helper files are not
tracked by git; `stage.sh` copies them to the mini.
