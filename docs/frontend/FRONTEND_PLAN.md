# GridSight — Frontend Plan

Source of truth: `Documentation/GridSight_Documentation.pdf` §07 (dashboard), §08 (cost layer),
§09 (stack). Backend contract: [`../BACKEND_PLAN.md`](../BACKEND_PLAN.md) §4.

Backend batches 1–5 are complete and verified. This plan covers doc roadmap **phase 4**, plus the
UI halves of phases 5 and 6.

---

## 1. The governing constraint

> *"Keep it very modular so it can be shifted and reused anytime with any design."*

Everything below is shaped by that. Three rules make it real, and they are enforced by the
directory layout rather than by discipline alone:

1. **`components/imported/` and `components/created/` are separate trees.** Third-party component
   source we vendor in never mixes with source we author. See [`COMPONENTS.md`](COMPONENTS.md) §1.
2. **Components never fetch.** Everything under `components/` is presentational: props in,
   callbacks out. All data access lives in `features/` and `store/`. Lift the whole `components/`
   tree into another project and nothing breaks because nothing inside it knows the API exists.
3. **Components never name a colour.** No hex, no `rgb()`, no font stack, no raw pixel scale —
   only `var(--gs-*)` tokens. Re-theming the entire app is editing one file,
   `styles/tokens.css`. See [`DESIGN.md`](DESIGN.md).

---

## 2. Stack

Per doc §09, with one subtraction.

| Layer | Choice | Note |
|---|---|---|
| Build | Vite + React 19 + TypeScript | doc §09 |
| Charts | Recharts | doc §09 |
| Topology | CSS grid + SVG, **not D3** | see below |
| State | Zustand | doc §09 |
| Styling | **CSS Modules + custom properties** | see below |
| Routing | none (single operator view + drawer) | add `react-router` only if a second page appears |

**No Tailwind, no component library.** Both fight requirement 3. A utility framework puts design
decisions in `className` strings across hundreds of call sites; a component library puts them
inside someone else's source. CSS Modules ship with Vite at zero config, scope styles locally, and
leave every design decision in the token file where it can be swapped wholesale. This is the
choice that makes "reuse with any design" literally true rather than aspirational.

**No D3.** Doc §09 lists it for the topology view, but §07 describes that view as a *"node status
grid"* — a wrapped grid of tiles coloured by health. That is CSS Grid. D3 earns its place when
there is a force layout, a projection, or a real link topology to route; adding 90 kB to render
coloured rectangles does not. If the topology later grows real feeder edges, D3 goes in then, and
only inside `components/created/charts/`.

---

## 3. Batches

Each ends with a runnable check and a stop for review.

### Batch 1 — Foundation *(this batch)*
Scaffold, the `imported`/`created` split, the token system with both themes, base primitives,
typed API client mirroring the backend contract, app shell and dashboard layout, dev proxy.
**Check:** `npm run build` clean, `npm run typecheck` clean, shell renders, theme toggle flips
every surface, no literal colour anywhere under `components/`.

### Batch 2 — Data layer
Zustand store keyed by `device_id` with a bounded ring buffer per metric (doc §07 state strategy),
WebSocket client with subscribe/reconnect/backoff, `TelemetryProvider`, REST hooks with
`AbortController`.
**Check:** live frames land in the store, ring buffer stays bounded under a 900-frame flood,
socket recovers from a server restart, one batched re-render per frame burst.

### Batch 3 — KPI strip + topology
`KpiStrip` (4 tiles off `/api/summary`, total load live-updated from the socket tail),
`TopologyMap`, `NodeTile`, `NodeDrawer`.
**Check:** 120 nodes render and recolour live; a forced overload turns its node critical within
2 s of ingest.

### Batch 4 — Live charts
`MetricChart` on Recharts, `RangePicker`, `LiveCharts` as small multiples, historical fetch merged
with the live tail.
**Check:** switching range refetches at the right bucket; live points append without a full
refetch; no dual-axis chart exists.

### Batch 5 — Alerts panel
`AlertsPanel`, `AlertRow`, `SeverityTag`, resolve action, live `alert` frames from the socket.
**Check:** an injected fault appears in the panel without a refetch; resolve updates optimistically
and reconciles.

### Batch 6 — Cost simulator + polish
`CostSim` against `POST /api/cost/simulate`, empty/loading/error states everywhere, README, deploy
config.
**Check:** a simulation renders baseline vs shifted with savings; `shift_pct=0` shows zero savings.

---

## 4. Deviations from doc §07, and why

| Doc | Here | Reason |
|---|---|---|
| D3 for topology | CSS Grid + SVG | §07 describes a status grid, not a graph layout |
| "load/V/Hz curves" in `<LiveCharts />` | **one chart per metric**, small multiples | kW, V and Hz differ by orders of magnitude. One shared y-axis is unreadable; two y-axes is the single worst charting mistake there is. Small multiples say the same thing correctly |
| `reading` frame `status` colours nodes | same, **plus icon + label** | a status must never be carried by colour alone |
| — | table view behind every chart | the light-mode palette has three slots under 3:1 contrast; the relief rule requires labels or a table |

---

## 5. Open questions

None blocking. Two worth deciding before batch 3:

1. **Substation scope.** The wireframe shows one substation's charts at a time ("LIVE LOAD —
   SUBSTATION 6"). Confirm the topology is all 120 devices grouped by substation, with charts
   scoped to the selected substation. That is what I am building unless told otherwise.
2. **Auth.** Backend has `app_user` seeded but no login, by design. The dashboard ships
   unauthenticated. Fine for the portfolio demo; say so if not.
