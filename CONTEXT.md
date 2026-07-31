# GridSight — Session Context

Handoff for continuing this work in a fresh session. Read this first, then the docs it points at.

Last updated: 2026-07-31. Working tree clean at `8ee2a0a`.

---

## 1. What this is

**GridSight** — a real-time energy & grid monitoring dashboard. Portfolio-scale industrial IoT:
live substation telemetry, ensemble anomaly detection, typed alerts, and a cost / demand-response
layer.

The full specification is `Documentation/GridSight_Documentation.pdf` (22 pages). **The repo has no
`pdftotext`** — extract it with `pypdf` (not in `requirements.txt`; `pip install pypdf` first):

```python
from pypdf import PdfReader
print('\n'.join(p.extract_text() for p in PdfReader('Documentation/GridSight_Documentation.pdf').pages))
```

Author: Ritik Kumar / Ravencrest. Target deploy: `energy.ravencrest.space`.

### Status at a glance

| Area | State |
|---|---|
| Backend batches 1–5 | ✅ complete, all 22 reported issues closed and verified |
| Frontend batches 1–6 | ✅ complete |
| UI upgrade batches 1–3 | ✅ complete (Tailwind bridge, Radix primitives, functional motion) |
| UI upgrade batch 4 | ⬜ **next** — command palette, toasts, shadcn Table |

Live numbers on the dev database: 6 substations, 120 devices, 4 tariffs, ~180k readings, 2249 alerts.

---

## 2. Documentation map

| Doc | What it holds |
|---|---|
| `docs/BACKEND_PLAN.md` | Backend scope, doc-vs-reality fallbacks, API contract, run commands |
| `docs/CODE_STRUCTURE.md` | Backend file tree, per-module contracts |
| `docs/ISSUES.md` | Backend issue ledger — **all closed**, kept for the reasoning |
| `docs/frontend/FRONTEND_PLAN.md` | Frontend batches, stack decisions, deviations from spec §07 |
| `docs/frontend/DESIGN.md` | Design tokens, theming, **validated colour palette**, chart rules |
| `docs/frontend/COMPONENTS.md` | The `imported/` vs `created/` contract, component catalogue |
| `docs/frontend/STRUCTURE.md` | Frontend file tree, per-module contracts |
| `docs/frontend/UI_UPGRADE_PLAN.md` | shadcn/Radix work, batches 1–4, bugs found along the way |
| `docs/frontend/TAILWIND_SWITCH.md` | **the CSS Modules → Tailwind migration** — supersedes `FRONTEND_PLAN.md` §2's "no Tailwind" |
| `docs/LIVE_DATA_PLAN.md` | **replacing the simulator with real European grid data** — supersedes the spec's §02 synthetic feed |

---

## 3. Environment — the non-obvious parts

> **The host is now Windows 11 / PowerShell, not Linux.** Every `.venv/bin/…` path in these docs
> is `.venv\Scripts\…` here, and `pgrep` / `ss -ltnp` / `pkill` do not exist. See §3a.

- **No Docker, no TimescaleDB, no Redis.** Docker Desktop's WSL integration is off. We use the
  spec's own documented fallbacks throughout.
- **Postgres 16 on port 5433** (not 5432). Role/db `gridsight`/`gridsight`, password `gridsight`.
  The database already exists — no sudo needed. It runs **inside WSL**, forwarded to the Windows
  side; a separate Windows `postgresql-x64-18` service is also running and is *not* the one we use.
- **The live database is now Supabase** (Postgres 17.6, `eu-central-1`), reached through the
  **session pooler** `aws-0-eu-central-1.pooler.supabase.com:5432`. Not `db.<ref>.supabase.co` —
  that resolves to IPv6 only. Not transaction mode (6543) — `db.py` needs the session-level
  `timezone=UTC`, and psycopg3's automatic statement preparation is incompatible with it.
- **The test suite runs against local Postgres, never Supabase.** `tests/conftest.py` selects
  `LOCAL_DATABASE_URL` before `app.config` is imported and hard-fails on any hosted-looking host —
  the tests INSERT readings and alerts, and would pollute real history.
- **Re-run `backend/supabase_rls.sql` after any migration that adds a table.** Tables created by
  raw SQL arrive with `anon` holding `DELETE`/`TRUNCATE` and RLS off. See `docs/LIVE_DATA_PLAN.md`.
- **The local WSL Postgres is still needed** (tests), and its Windows-side listener is not
  permanent. It died mid-session and Postgres binds
  WSL-localhost only (`listen_addresses` is commented out), so nothing on Windows could reach it.
  Current workaround: `/tmp/relay.py` inside WSL forwards `0.0.0.0:15433 → 127.0.0.1:5433`, and
  `.env` points at the WSL IP. Restart it with
  `wsl -d Ubuntu -u root -e bash -lc "(setsid nohup python3 /tmp/relay.py &)"`, and re-read the IP
  with `wsl hostname -I` — **it changes when WSL restarts.**
- **Never address the DB as `localhost`.** Any IPv4-only forward means `localhost` can resolve to
  `::1` and hang for minutes rather than failing fast. Use the literal address.
- **Vite is the mirror image: it binds `::1` only.** `http://localhost:5173` works;
  `http://127.0.0.1:5173` is refused. Scratch scripts that probe the dev server or its `/ws`
  proxy must use the hostname, or they report a dead feed that is actually fine.
- **The DB session timezone is `Europe/Berlin`.** `date_trunc()` on a `timestamptz` buckets in the
  *session* zone, so history buckets came out DST-shifted until the pool was pinned to
  `timezone=UTC` in `backend/app/db.py`. **Any new connection path must do the same.**
- **No MCP servers are configured.** No project `.mcp.json`, global `mcpServers` empty. The 21st.dev
  Magic MCP is *not* available. It is not needed — shadcn, Aceternity and React Bits all publish
  through the shadcn CLI. To add it anyway:
  `claude mcp add magic -- npx -y @21st-dev/magic@latest API_KEY=your_key`
- Node 22, **Python 3.14** (3.12 is gone — numpy 2.5.1 / scikit-learn 1.9.0 both have cp314
  wheels, so `requirements.txt` installs clean with no source build), venv at `backend/.venv`.

### 3a. Standing the environment up from scratch

`.venv/`, `node_modules/` and `.env` are all gitignored, so a fresh clone **or a new git worktree**
has none of them. From the repo root:

```powershell
cd backend; python -m venv .venv; .\.venv\Scripts\python.exe -m pip install -r requirements.txt
cd ..\frontend; npm install
```

`.env` is optional — every default in `app/config.py` is already the dev value — but write it
anyway so the IPv4 rule above is recorded next to the URL. Note `.env.example` is **gitignored**
despite `BACKEND_PLAN.md` calling it committed, so there is no template to copy.

Verified working on this host: 11/11 backend tests, `npm run check` 85 files clean, `/health`
`db: ok`, and 234 reading frames in 8 s over the WebSocket through the Vite proxy.

---

## 4. Backend

FastAPI + **psycopg3 only**. Stack per spec §09 with documented substitutions.

### Decisions that are settled — do not re-litigate

- **No SQLAlchemy.** `backend/schema.sql` is the DDL source of truth; ORM models would be a second
  definition of the same nine tables, and every query here is a bulk insert or an aggregate an ORM
  doesn't help with. psycopg3 is the driver either way.
- **No Alembic.** One idempotent `schema.sql` applied by `python -m app.db init [--drop]`. Revisit
  at first real deploy, when there's data worth not dropping.
- **`reading` and `anomaly_score` are keyed `(device_id, ts)`**, not a surrogate id. Natural key,
  doubles as the hot index, and makes a retried ingest batch idempotent via `ON CONFLICT DO NOTHING`.
- **Plain Postgres, not Timescale.** Convert later with
  `SELECT create_hypertable('reading','ts', migrate_data => true)` — the column layout needs no change.
- **In-process cache and asyncio fan-out instead of Redis.** Correct for exactly one API process;
  every such shortcut carries a `ponytail:` comment naming its ceiling.
- **The simulator POSTs to `/api/ingest`** rather than using MQTT — which is also what the doc's
  worker/API deployment split needs.

### Commands (from `backend/`)

```powershell
.\.venv\Scripts\python.exe -m app.db init --drop   # apply schema.sql
.\.venv\Scripts\python.exe -m app.seed --force     # 6 substations, 120 devices, 4 tariffs
.\.venv\Scripts\python.exe -m uvicorn app.main:app --port 8000
.\.venv\Scripts\python.exe -m app.simulator --api http://127.0.0.1:8000 `
    --backfill-minutes 30 --interval 5 --duration 600 --fault dev_014:OVERLOAD
.\.venv\Scripts\python.exe -m pytest tests -q      # 11 tests, idempotent
```

Note `uvicorn` is invoked as `python -m uvicorn`: the bare `uvicorn.exe` shim is on the venv's
`Scripts`, not the PATH, unless the venv is activated.

Config comes from the repo-root `.env` (`DATABASE_URL` is a **plain libpq URI**, not the
SQLAlchemy `+psycopg` form). Ingest is guarded by `X-Ingest-Token` (`dev-ingest-token` in dev).

### Calibration knobs that matter

- `seed.py DIVERSITY_FACTOR = 0.8` — substation `capacity_kw` is **derived** as
  `0.8 × sum(connected rated_load_kw)`, not hardcoded. Real substations are sized below connected
  load. Hardcoded capacities put every node at ~15% and made the topology map permanently green.
- `services/health.py` — `OVERLOAD_PCT=100`, `WARNING_PCT=85`, `FLATLINE_MINUTES=5`. Single home
  for these; `alerts.py` imports them so "overloaded" means one thing everywhere.
- `simulator.py` — load-curve knobs at the top of the file (diurnal shape per device type, noise,
  voltage droop). The energy register persists across runs via `app/.simulator_state.json`.

### Anomaly engine calibration (measured clean)

42,120 readings with one injected OVERLOAD: **360 flagged (0.85%), all 360 on `dev_014`**, zero
false positives across the other 119 devices. Ensemble weights 0.35 baseline / 0.40 IsolationForest
/ 0.25 rules, with `is_anomaly = score >= τ OR any critical rule fired`.

---

## 5. Frontend

React 19 + Vite + TypeScript. **CSS Modules + design tokens**, plus Tailwind v4 solely as a bridge
for vendored components.

### The governing rule

> Keep `src/components/` liftable into any other project with any design.

Three constraints make that real, and **`scripts/lint-arch.mjs` enforces all of them** — it is not
documentation-only:

1. **Only `styles/tokens.css` names a design value.** No hex, `rgb()`, or `hsl()` anywhere else in
   `src/` (vendored source exempt). Re-skinning the product is editing that one file.
2. **Components never fetch.** No `fetch`, no `/api/…`, no store import under `components/`. Data
   access lives in `features/` containers.
3. **Import direction is one-way:** `imported/` ← `created/` ← `features/`. `created/ui` and
   `created/charts` hold zero domain knowledge.

It also validates that **every `var(--gs-*)` resolves** against `tokens.css` — added after finding
53 broken references (see §6).

```
src/components/
├── imported/shadcn/   ← vendored. NEVER hand-edit. SOURCE.md records provenance.
└── created/
    ├── ui/       design-system atoms + thin Radix wrappers
    ├── charts/   chart primitives
    └── grid/     GridSight domain components (presentational)
src/features/    the ONLY wiring layer (containers)
src/store/       Zustand + ring buffers
src/lib/         api, ws, ring, format, theme, motion, cn
```

### Settled decisions

- **No Tailwind for our own components** — CSS Modules keep every design decision in the token file.
  Tailwind exists only so vendored shadcn source can be restyled through `@theme inline`, which maps
  shadcn's semantic names onto `--gs-*`. A shadcn component styled `bg-card` resolves to
  `var(--gs-surface-card)` and follows our light/dark switch with **no `.dark` class and no second
  palette**. The `dark:` variant is redirected to our `data-theme` attribute.
- **No D3.** Spec §09 lists it, but §07 describes the topology as a *"node status grid"* — that's
  CSS Grid. Add D3 only if real feeder edges appear.
- **Small multiples, never dual-axis.** kW, V and Hz differ by orders of magnitude; one chart per
  metric. A dual-axis chart is the single worst charting mistake.
- **Palette is validated, not chosen by eye.** Both modes pass the CVD and normal-vision gates
  (worst adjacent ΔE 9.1 light / 8.4 dark). Light mode WARNs below 3:1 on aqua/yellow/magenta, so
  **the relief rule applies** — those charts must ship a table view. Re-run after any change:
  `node scripts/validate_palette.js "<hex,…>" --mode light` (from the dataviz skill).
- **Status is never colour alone** — every `Badge`/`NodeTile` carries icon + label.

### Commands (from `frontend/`)

```bash
npm run dev      # :5173, proxies /api, /health and /ws to :8000
npm run check    # tsc --noEmit + lint:arch   ← run this before claiming done
npm run build
```

Current: **85 files clean**, build ~228 kB gzipped.

---

## 6. Hard-won findings — do not re-derive

These each cost real debugging. All are **fixed**; they are recorded so the reasoning survives.

### Backend
- **`sweep_flatlines` crashed ingest with a `KeyError`.** It returns alerts for devices *not* in the
  current batch (that's its whole point), but the broadcast loop looked them up in the batch-local
  map. Fixed with `DEVICE_SUBSTATION_CACHE` + DB fallback.
- **Backfilling raised a FLATLINE storm** (117 alerts on a clean run) because the sweep compared
  wall-clock `now()` against historical reading timestamps. Now compares against `batch_max_ts`.
- **Cost overstated kWh up to 10×** — `avg_kw × 1h` treats every bucket as a full hour. Now uses
  `max(energy_kwh) - min(energy_kwh)`, which is also immune to gaps.
- **Peak windows were compared in UTC** against regional tariffs — two hours wrong all summer. Now
  a `tariff.timezone` column + `astimezone`.
- **Per-reading `decision_function` made ingest 117× slower** (5 m 27 s vs 2.8 s for the same
  backfill). Batched: **797× faster**. Never call sklearn per row.

### Frontend
- **The live feed had never worked.** `WsClient` had no `send` method and nothing sent a
  `subscribe` message. The hub routes strictly by substation and pushes nothing to an un-subscribed
  socket, so the connection reported healthy while delivering zero frames. Historical ranges worked,
  which disguised it. Subscriptions are now replayed on `onopen` so reconnects restore the feed.
- **The tab crashed within 10 s under normal load.** The store called `set()` per frame — ~208 React
  commits/second, each re-rendering 120 topology tiles and an O(devices × ring) memo. Frames now
  queue and flush once per `requestAnimationFrame`: 3513 frames over 30 s, heap flat.
  **Never commit per frame.**
- **53 broken `--gs-*` references** across 8 undefined names (`--gs-font-size-sm` for
  `--gs-text-sm`, `--gs-border-default` for `--gs-border`, `--gs-motion-fast` for
  `--gs-duration-fast`). An undefined custom property silently inherits, so it is invisible in the
  browser. `lint-arch` now catches this.
- **shadcn's slider track was invisible** — `bg-muted` maps to `--gs-surface-sunken`, ~2% luminance
  against the card. Overridden at the wrapper via the `data-slot` hook, which is how the
  `imported/` contract says to restyle vendored source.
- **shadcn does not forward labelling props to Radix's slider Thumb**, so `aria-label` went nowhere.
  Wrapped in `role="group"` + `aria-labelledby` instead.

---

## 7. How this work gets verified

**Claims about behaviour are measured in a real browser, not asserted.** Playwright + a live
backend, driving the actual dashboard.

```bash
npx playwright install chromium --only-shell   # already installed
npm install -D --no-save playwright            # see gotcha below
```

Write a throwaway `.mjs` in `frontend/`, run with `node`, delete it. Patterns that proved useful:
count WebSocket frames via `page.on('websocket')`, sample `performance.memory.usedJSHeapSize` on a
timer to catch leaks, `page.on('crash')`, and `browser.newContext({ reducedMotion: 'reduce' })` to
test the accessibility path.

### Gotchas when testing

- **`npm install <anything>` wipes a `--no-save` playwright.** Reinstall it after.
- **Start servers in their own call**, backgrounded. The `pkill; sleep; nohup … &` compound pattern
  silently fails to launch.
- **The simulator's `--duration` expires.** Charts then legitimately show *No data available* in
  Live mode — that is correct behaviour, not a regression. Check whether a simulator is still
  running and whether the reading count is still growing before investigating:
  `Get-CimInstance Win32_Process -Filter "Name='python.exe'" | Select-Object CommandLine`
- **`WS error: [object Event]` twice in the dev console is benign.** React StrictMode mounts,
  unmounts and remounts, so the first `WsClient` is closed while still `CONNECTING` — which fires
  an error event. The feed that matters is the one from the second mount.
- **The WS protocol is `{action, substation_ids: [...]}` — plural, a list.** Old scratch scripts
  using singular `substation_id` connect fine and then receive nothing but heartbeats, which looks
  exactly like a broken feed.
- Injecting a fault on demand:
  `POST /api/ingest` with `X-Ingest-Token: dev-ingest-token` and `active_power_kw > rated_load_kw`.

---

## 8. Next: UI upgrade batch 4

The last planned batch. From `docs/frontend/UI_UPGRADE_PLAN.md`:

- **Command palette (⌘K)** for searching 120 devices → opens the device drawer.
- **Toasts** for incoming critical alerts.
- **shadcn `Table`** for the chart table view — this is also the light-mode contrast relief the
  palette requires, so it is not optional polish.

Install with `npx shadcn@latest add command dialog sonner table`, wrap each in `created/ui/`, and
update `imported/shadcn/SOURCE.md`.

### Open items, none blocking

| Item | Note |
|---|---|
| `NodeDrawer` shows "No alerts logged" | for a device with active OVERLOAD alerts in the main panel — its alert query isn't finding them |
| Bundle 228 kB gzipped | Recharts ~120 kB of it; Vite warns past 500 kB raw. Code-split before deploy |
| Flatline blind spot | a meter that has *never* reported is invisible to the sweep, since `LATEST` only holds devices that reported at least once. Matters after an API restart. Seed `LATEST` from the DB to close it |
| `app/.simulator_state.json` | runtime artifact in the source tree, not gitignored |
| Deploy | Vercel + Render per spec §10; nothing set up yet |

---

## 9. Working style that fits this project

- The user builds batches themselves between sessions and asks for review. **Check their work by
  running it**, not by reading it — the two most serious defects so far (dead live feed, crash under
  load) were both invisible in code review and obvious within seconds of running the thing.
- Report findings ranked by severity with the evidence that proves each one.
- Deviating from the spec is fine when the spec is wrong for the environment — record the deviation
  and the reason in the relevant doc.
- Stop servers when finished. Kill by port:
  `Get-NetTCPConnection -LocalPort 5173,8000 -State Listen | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force }`
