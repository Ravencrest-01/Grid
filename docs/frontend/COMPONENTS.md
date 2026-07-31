# GridSight — Component Architecture

---

## 1. `imported/` vs `created/` — the split

`src/components/` has exactly two children, and the boundary between them is the most important
rule in the frontend.

```
src/components/
├── imported/     ← source we did NOT write. Vendored in, never hand-edited.
└── created/      ← source we wrote. Ours to change freely.
```

### `imported/`

Third-party component **source** copied into the repo (shadcn/ui-style, Radix primitives, a
vendored date picker — anything where you own the file but did not author it).

| Rule | Why |
|---|---|
| **Never hand-edit a file here.** Need a change? Wrap it in `created/`, or fork it out of `imported/` into `created/` and record that you did | so it can be re-pulled from upstream without merge archaeology |
| **Every subdirectory carries a `SOURCE.md`** naming the upstream project, version/commit, licence, and date pulled | six months on, nobody remembers where a file came from |
| **Restyled by tokens only** — if a vendored component hardcodes colour, wrap it and override with `--gs-*`; do not edit it in place | keeps requirement 3 (see plan) true even for foreign source |
| **Nothing here imports from `created/`, `features/`, or `store/`** | dependencies point one way: `imported/` ← `created/` ← `features/` |

Note that npm dependencies (React, Recharts, Zustand) are **not** `imported/` — they live in
`node_modules` and are managed by the lockfile. `imported/` is only for source we vendor into the
tree.

**It is empty as of batch 1, and that is correct.** We chose CSS Modules over a component library
precisely so we would not need it. The directory and its rules exist now so that the first time
something *is* vendored, it lands in the right place instead of being sprinkled into `created/`.

### `created/`

Three layers, strictly ordered. A layer may import from the layers above it, never below.

```
created/
├── ui/        ← design-system atoms. Zero domain knowledge.
├── charts/    ← chart primitives. Zero domain knowledge.
└── grid/      ← GridSight domain components. Knows about substations and alerts.
```

`ui/` and `charts/` contain **nothing about electricity grids**. They are a generic component
library that happens to live in this repo — lift the two directories plus `tokens.css` into any
other project and they work unchanged. That is the reuse guarantee, and it is checked by a lint
rule (§5), not by hoping.

`grid/` is domain-aware but still **presentational**: it knows what a substation is, it does not
know how to fetch one.

---

## 2. The portability rules

Every component under `src/components/` obeys all five. They are what make the tree liftable.

1. **No data access.** No `fetch`, no store import, no WebSocket. Props in, callbacks out.
2. **No literal design values.** No hex, `rgb()`, font stack, or raw px outside the 4px token
   scale. Only `var(--gs-*)`.
3. **Own your types.** Each component exports its own prop types. `grid/` components type against
   `src/types/api.ts` (a mirror of the backend contract), never against store internals.
4. **Loading, empty and error are props, not assumptions.** A component that can be empty takes an
   `empty` state; one that can fail renders an error branch. No component decides on its own that
   data will be there.
5. **Styles are co-located CSS Modules.** `Foo.tsx` + `Foo.module.css`. No global selectors, no
   styling a child by tag.

Where the data actually comes from:

```
store/ + lib/api.ts        →  features/*Container.tsx  →  components/created/grid/*
   (fetch, socket, state)      (the only wiring layer)      (pure presentation)
```

`features/` is the only app-specific glue, and it is deliberately thin — a container should be
readable in one screen. This is where a hypothetical reuse stops: you carry `components/` and
`styles/` to the next project and write new containers.

---

## 3. Catalogue

Mapped from doc §07. **B** = batch that builds it.

### `created/ui/` — atoms

| Component | B | Props (abridged) | Notes |
|---|---|---|---|
| `Card` | 1 | `title?`, `actions?`, `children` | the one surface everything sits on |
| `StatTile` | 1 | `label`, `value`, `unit?`, `delta?`, `state?` | hero figure, proportional numerals |
| `Badge` | 1 | `tone`, `icon?`, `children` | tone ∈ status roles |
| `Button` | 1 | `variant`, `size`, `disabled`, `onClick` | `primary \| ghost \| danger` |
| `Spinner` / `Skeleton` | 1 | `size` / `lines` | every async surface uses one |
| `EmptyState` | 1 | `icon?`, `title`, `hint?` | rule 4's default |
| `Drawer` | 3 | `open`, `side`, `onClose`, `children` | focus trap + Esc |
| `Toggle` | 1 | `pressed`, `onChange`, `label` | theme switch is the first user |
| `Tooltip` | 4 | `content`, `children` | shared by chart hover |

### `created/charts/` — chart primitives

| Component | B | Props | Notes |
|---|---|---|---|
| `ChartFrame` | 4 | `title`, `unit`, `legend?`, `tableView?`, `children` | axes, chrome, table toggle, the light-contrast relief |
| `MetricChart` | 4 | `points`, `seriesSlot`, `unit`, `domain?` | one metric, one y-axis. Recharts line |
| `Sparkline` | 3 | `points`, `seriesSlot` | for `StatTile` |
| `DataTable` | 4 | `columns`, `rows` | the table view behind every chart |

`seriesSlot: 1..8` is how a caller picks colour — it can never pass a hex.

### `created/grid/` — domain presentational

| Component | B | Data source (via container) | Notes |
|---|---|---|---|
| `KpiStrip` | 3 | `/api/summary` + live tail | 4 `StatTile`s |
| `TopologyMap` | 3 | live store | grid of `NodeTile`, grouped by substation |
| `NodeTile` | 3 | — | colour + icon + label by `health` |
| `NodeDrawer` | 3 | `/api/devices/{id}/*` | metrics, anomaly history, alert log |
| `LiveCharts` | 4 | live + `/readings` | small multiples of `MetricChart` |
| `RangePicker` | 4 | — | preset rows, per the interaction spec |
| `AlertsPanel` | 5 | `/api/alerts` + live `alert` frames | scrollable, live region |
| `AlertRow` | 5 | — | `SeverityTag` + message + resolve |
| `SeverityTag` | 5 | — | `Badge` with mandatory icon + label |
| `CostSim` | 6 | `POST /api/cost/simulate` | tariff select, shift slider, result |
| `ConnectionStatus` | 2 | socket state | live / reconnecting / offline |

### `features/` — containers

One per domain block, named `<Thing>Container.tsx`. Each subscribes to the store slices it needs,
calls the API, and renders the matching `grid/` component. No markup of its own beyond a wrapper.

---

## 4. State (batch 2 detail)

Per doc §07's state strategy:

- one Zustand store, `devices: Record<device_id, DeviceLive>`
- each `DeviceLive` holds a **bounded ring buffer** (`RING_N = 300`) per metric — a fixed array
  with a write cursor, not a growing list
- components read through **selectors**, so a burst of frames causes one batched re-render rather
  than a cascade
- historical series are fetched separately and merged with the live tail at render time, never
  written back into the ring buffer

---

## 5. Enforcement

Rules that live only in a document rot. These are checked:

All three rule classes are checked by one script, `scripts/lint-arch.mjs`, run via
`npm run lint:arch` and included in `npm run check`:

| Rule | Check |
|---|---|
| Only `styles/tokens.css` declares a design value | greps **all of `src/`** for hex literals and `rgb()`/`hsl()`, with `tokens.css` as the sole exemption |
| No data access under `components/` | greps for `fetch(`, `'/api/…'`, and `@/store` / `@/lib/api` / `@/lib/ws` imports |
| Layer direction | `imported/` may import only from `imported/`; `created/ui` and `created/charts` may not import `created/grid`, `features/` or `store/`; nothing in `components/` may import `features/` |
| Types match the backend | `src/types/api.ts` mirrors `backend/app/schemas.py`; drift surfaces as a type error in the containers |

Written as a script rather than ESLint rules on purpose: it needs no plugin, no config format, and
no dependency — three greps and an exit code do the same job, and `npm run check` stays fast.

**The colour rule is stricter than originally planned** — it covers every file under `src/`, not
just `components/`. `tokens.css` is genuinely the only place a colour appears, so there was no
reason to scope it narrower.

Verified to actually fail: seeding a hex literal, a `fetch()`, a store import and a cross-layer
import produced 8 violations and a non-zero exit.
