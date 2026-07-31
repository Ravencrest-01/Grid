# GridSight — Frontend File Structure

Companion to [`FRONTEND_PLAN.md`](FRONTEND_PLAN.md), [`DESIGN.md`](DESIGN.md) and
[`COMPONENTS.md`](COMPONENTS.md). **B** = batch that creates it. ✅ = exists after batch 1.

---

## Tree

```
frontend/
├── index.html
├── package.json
├── tsconfig.json · tsconfig.node.json
├── vite.config.ts                    # B1 ✅ CSS Modules, /api + /ws proxy, @ alias
├── scripts/
│   └── lint-arch.mjs                 # B1 ✅ colour + data-access + layer rules
├── .env.example                      # B1 ✅ VITE_API_URL, VITE_WS_URL
└── src/
    ├── main.tsx                      # B1 ✅ root, theme bootstrap
    ├── App.tsx                       # B1 ✅ shell composition
    │
    ├── styles/
    │   ├── reset.css                 # B1 ✅ minimal, box-sizing + margin zero
    │   ├── tokens.css                # B1 ✅ THE design file — swap this to re-skin
    │   └── global.css                # B1 ✅ body/plane, focus ring, reduced-motion
    │
    ├── components/                   #    ── portable tree: no fetch, no hex ──
    │   ├── imported/
    │   │   └── README.md             # B1 ✅ the vendoring contract (empty by design)
    │   └── created/
    │       ├── ui/                   # B1 ✅ Card StatTile Badge Button Spinner
    │       │                         #       Skeleton EmptyState Toggle
    │       │                         # B3    Drawer · B4 Tooltip
    │       ├── charts/               # B3    Sparkline
    │       │                         # B4    ChartFrame MetricChart DataTable
    │       └── grid/                 # B3    KpiStrip TopologyMap NodeTile NodeDrawer
    │                                 # B4    LiveCharts RangePicker
    │                                 # B5    AlertsPanel AlertRow SeverityTag
    │                                 # B6    CostSim
    │
    ├── features/                     #    ── the only wiring layer ──
    │   └── *Container.tsx            # B3–B6, one per domain block
    │
    ├── store/
    │   ├── telemetry.ts              # B2    Zustand store, ring buffers
    │   └── selectors.ts              # B2    memoised reads
    │
    ├── lib/
    │   ├── api.ts                    # B1 ✅ typed fetch client, one per endpoint
    │   ├── ws.ts                     # B2    socket + subscribe + backoff
    │   ├── ring.ts                   # B2    fixed-size ring buffer
    │   ├── format.ts                 # B1 ✅ kW/MW, volts, timestamps, percent
    │   └── theme.ts                  # B1 ✅ get/set/persist, OS fallback
    │
    ├── types/
    │   └── api.ts                    # B1 ✅ mirror of backend/app/schemas.py
    │
    └── layouts/
        └── DashboardLayout.tsx       # B1 ✅ the §07 grid, one column under 900px
```

Batch 1 creates 27 files. Nothing above is scaffolded ahead of the batch that needs it.

---

## Module contracts

### `styles/tokens.css` — B1
**The single file you edit to re-skin the app.** Light values on `:root`, dark values under both
`@media (prefers-color-scheme: dark)` and `:root[data-theme="dark"]` so the toggle wins in both
directions. Contains every colour, space, radius, font and motion value in the product. Nothing
else in `src/` may declare one.

### `styles/global.css` — B1
Page plane, default ink, the focus ring, `prefers-reduced-motion` kill-switch, and the
`overflow-x` guard. Deliberately tiny — anything reusable belongs in a component.

### `lib/api.ts` — B1
One exported function per backend endpoint, each returning a type from `types/api.ts`. Wraps
`fetch` with base URL, JSON parsing, `AbortSignal` pass-through, and an `ApiError` carrying the
status. No React in here — it is callable from anywhere and testable without a DOM.

### `types/api.ts` — B1
Hand-mirrored from `backend/app/schemas.py`. `NodeHealth` is a union
(`normal | warning | critical | offline`) that indexes directly into the status tokens, so the
backend's health string *is* the design token key — no mapping table to drift.

Hand-written rather than generated: the surface is 12 endpoints and generation would add a codegen
step to the build for no real gain. If the API grows, generate from OpenAPI instead.

### `lib/format.ts` — B1
kW→MW rollover, volts, hertz, power factor, percentages, relative timestamps. Every number the
user sees goes through here so units and precision are consistent, and so locale handling has one
home.

### `lib/theme.ts` — B1
Reads `localStorage`, falls back to the OS, stamps `data-theme` on `<html>`. Invoked from a
blocking inline script in `index.html` before first paint so there is no flash of the wrong theme.

### `layouts/DashboardLayout.tsx` — B1
Named grid areas per the §07 wireframe, collapsing to one column under 900px. Takes each region as
a prop (`kpi`, `topology`, `charts`, `alerts`, `cost`) so it composes anything — it has no idea
what a substation is.

### `scripts/lint-arch.mjs` — B1
Enforces all three portability rules: colour literals anywhere in `src/` (except `tokens.css`),
data access under `components/`, and import direction between layers. Non-zero exit on a hit. This
is what keeps the portability promise from quietly decaying; it runs in `npm run check`.

No ESLint. The rules are three greps — a dedicated script needs no plugin, no config format and no
dependency, and keeps `npm run check` to about a second.

---

## Commands

```bash
cd frontend
npm install
npm run dev          # :5173, proxies /api and /ws to :8000
npm run check        # tsc --noEmit + lint:tokens + eslint
npm run build        # production bundle
```

The backend must be running for anything past batch 1:

```bash
cd backend && .venv/bin/uvicorn app.main:app --port 8000
```

---

## Conventions

- **One component per file**, named export matching the filename, co-located `.module.css`.
- **`@/` aliases `src/`** — no `../../..` chains.
- **Props interfaces are exported** and named `<Component>Props`.
- **No default exports** except `App` and route-level modules; named exports keep refactors honest.
- **Order of imports:** react → third-party → `@/` → relative → styles.
