# GridSight — The Tailwind Switch

Migrating GridSight's own components from CSS Modules to Tailwind v4, wiring 21st.dev into the
component workflow, and re-grounding every animation in real backend state.

Companion to [`FRONTEND_PLAN.md`](FRONTEND_PLAN.md), [`DESIGN.md`](DESIGN.md),
[`COMPONENTS.md`](COMPONENTS.md) and [`UI_UPGRADE_PLAN.md`](UI_UPGRADE_PLAN.md). Where this
document and `FRONTEND_PLAN.md` §2 disagree, **this one wins** — see §1.

---

## 0. Starting position (measured, not assumed)

| Fact | Value |
|---|---|
| Tailwind v4 | **already installed and bridged** — `@tailwindcss/vite`, `styles/tailwind.css` |
| Token bridge | `@theme inline` maps shadcn's semantic slots onto `--gs-*`; `dark:` already points at `data-theme` |
| CSS Modules to migrate | **27 files, 1331 lines**, across 42 `.tsx` |
| Vendored shadcn | 5 files (`scroll-area`, `select`, `sheet`, `slider`, `tooltip`) |
| Containers | 5 (`Telemetry`, `Kpi`, `Topology`, `Charts`, `Alerts`, `Cost`) |
| Gates today | `tsc --noEmit` clean · `lint:arch` **85 files clean** · build ~228 kB gzipped |

**So this is not a Tailwind installation.** Tailwind is already here and already token-bridged;
batches 1–3 of the UI upgrade built exactly that. What remains is migrating *our own* components
off CSS Modules onto the bridge that already exists.

---

## 1. The reversal, stated plainly

`FRONTEND_PLAN.md` §2 rejects Tailwind for our own components, in these words: *"A utility
framework puts design decisions in `className` strings across hundreds of call sites."* That
reasoning was sound and is now **superseded by decision**.

It is worth being precise about what was actually at stake, because only one half of it changes:

| Concern | Verdict |
|---|---|
| "Design decisions scatter across call sites" | **Real, and accepted.** Mitigated by §2 — utilities may only name *roles*, never values |
| "Re-skinning means editing one file" | **Preserved.** `tokens.css` remains the only file with a value in it. `bg-card` resolves to `var(--gs-surface-card)` at use time |
| "Components stay liftable" | **Preserved, with a new dependency.** The tree now needs `tailwind.css` + `tokens.css` to travel with it instead of `tokens.css` alone. Document that in `COMPONENTS.md` |

The guarantee that must not die is the third one. §2 is what replaces `lint-arch`'s current
colour rule, and it is not optional — without it this migration silently converts a
design-system-driven UI into a pile of `bg-blue-500`.

---

## 2. The rule that replaces the colour rule

> **Bridge-only utilities.** A utility class may name a *role*. It may never name a *value*.

| Allowed | Banned | Why |
|---|---|---|
| `bg-card`, `text-muted-foreground`, `border-border` | `bg-blue-500`, `text-gray-700`, `text-neutral-400` | Tailwind's built-in palette is a second set of design values, invisible to `tokens.css` |
| `bg-status-critical`, `text-series-2` | `bg-[#d03b3b]`, `text-[rgb(11,11,11)]` | arbitrary values are hex literals wearing a costume |
| `p-4`, `gap-2`, `rounded-md` | `p-[13px]`, `rounded-[7px]` | the 4px scale is the token scale (see §3); off-scale values are ad-hoc |
| `duration-fast`, `ease-gs` | `duration-[137ms]` | motion is a token like any other |

**`lint-arch.mjs` must enforce this before the first component is migrated**, not after. The
existing colour rule greps CSS for hex; the new rule must additionally grep `.tsx` for banned
utility classes. Concretely, add to `scripts/lint-arch.mjs`:

```js
// Tailwind's built-in palettes are a second design system. Ours is tokens.css.
const TW_PALETTE =
  /\b(?:bg|text|border|ring|fill|stroke|from|via|to|decoration|outline|shadow|accent|caret|divide|placeholder)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}\b/
// Arbitrary values smuggle literals past every other check.
const TW_ARBITRARY = /\b[a-z-]+-\[[^\]]+\]/
```

Both are skipped under `components/imported/**`, exactly as the colour rule already is — rule 1
of the `imported/` contract is *never hand-edit*, and the two rules would otherwise contradict.

**Verify the lint actually fails.** `COMPONENTS.md` §5 records that the original rules were
proven by seeding violations; do the same here — seed a `bg-blue-500` and a `p-[13px]`, confirm a
non-zero exit, then remove them. A lint rule nobody has watched fail is a rule you are trusting on
faith.

---

## 3. Expanding the bridge

The current `@theme inline` block covers colour, radius, font family and one spacing value. It does
**not** yet cover the type scale, the spacing scale, shadows or motion — so a migrated component
has no legal way to express `font-size: var(--gs-text-hero)` today. Expand it first, in the same
value-free style (every entry points at a token, nothing declares a number):

```css
@theme inline {
  /* type — the utility names match the token names exactly, so there is no
     mapping to remember: --gs-text-hero is `text-hero`. */
  --text-xs: var(--gs-text-xs);
  --text-sm: var(--gs-text-sm);
  --text-base: var(--gs-text-base);
  --text-lg: var(--gs-text-lg);
  --text-xl: var(--gs-text-xl);
  --text-hero: var(--gs-text-hero);

  --font-weight-regular: var(--gs-weight-regular);
  --font-weight-medium: var(--gs-weight-medium);
  --font-weight-semibold: var(--gs-weight-semibold);

  --leading-tight: var(--gs-leading-tight);
  --leading-normal: var(--gs-leading-normal);

  /* elevation and shape */
  --shadow-sm: var(--gs-shadow-sm);
  --shadow-md: var(--gs-shadow-md);
  --shadow-lg: var(--gs-shadow-lg);
  --radius-pill: var(--gs-radius-pill);

  /* motion — so `duration-fast` and `ease-gs` are legal and `duration-[120ms]` is not */
  --ease-gs: var(--gs-ease);

  /* the status washes, which the tiles and alert rows both need */
  --color-status-normal-wash: var(--gs-status-normal-wash);
  --color-status-warning-wash: var(--gs-status-warning-wash);
  --color-status-critical-wash: var(--gs-status-critical-wash);
  --color-status-offline-wash: var(--gs-status-offline-wash);

  /* series 6–8 exist in tokens.css but not yet in the bridge */
  --color-series-6: var(--gs-series-6);
  --color-series-7: var(--gs-series-7);
  --color-series-8: var(--gs-series-8);
}
```

### On the spacing scale

Tailwind's default spacing unit is `0.25rem` = **4px**, which is exactly `--gs-space-1`. So `p-4`
is 16px is `--gs-space-4` — the two scales already coincide, and `p-4` is legal under §2 as a
*scale step*, not a literal. This is a genuine coincidence worth writing down, because it is the
one place where a Tailwind default is allowed to stand in for a token.

The four off-scale layout tokens (`--gs-header-height`, `--gs-content-max`,
`--gs-alerts-max-height`) have no Tailwind equivalent and stay as `var()` in the retained modules
(§4).

---

## 4. What stays a CSS Module, and why

Five files are **not** migrated. This is a deliberate stopping point, not unfinished work.

| File | Reason |
|---|---|
| `layouts/DashboardLayout.module.css` | `grid-template-areas` — the §07 wireframe is legible as named areas and becomes noise as utilities |
| `components/created/grid/TopologyMap.module.css` | responsive grid + the 120-tile layout; also `@media` breakpoints that read better co-located |
| `components/created/charts/MetricChart.module.css` | styles Recharts' internal SVG nodes, which we do not render and cannot put a `className` on |
| `components/created/charts/ChartFrame.module.css` | chart chrome + the table-view toggle, same reason |
| `components/created/grid/NodeDrawer.module.css` | overlay/panel geometry paired with the vendored Sheet's `data-slot` overrides |

**The general test:** if the CSS targets something we do not author a `className` for — a Recharts
SVG node, a Radix `data-slot`, a `::before` — it stays a module. Utilities can only style elements
you own.

That leaves **22 files / roughly 1000 lines** to delete.

### A consolidation the switch pays for immediately

`@keyframes spin` is currently declared **four times** — `Spinner`, `LiveCharts`, `TopologyMap`,
`AlertList` — and `@keyframes pulse` twice, with different durations. Under Tailwind, `animate-spin`
is one built-in and the duplicates all collapse. Note `Skeleton`'s pulse and `ConnectionStatus`'s
pulse are *different animations that share a name*; do not merge them, name them apart.

---

## 5. Migration order

Bottom of the import graph upward, so nothing is migrated twice. Each step ends with
`npm run check` and a visual diff against a live backend.

### Step 0 — Guardrails (before any component moves)
Expand the bridge (§3), extend `lint-arch` (§2), prove the new rules fail. Nothing visual changes.
**Check:** `npm run check` clean, seeded violations produce a non-zero exit.

### Step 1 — `created/ui/` atoms (10 modules)
`Badge`, `Button`, `Card`, `EmptyState`, `Skeleton`, `Spinner`, `StatTile`, `Toggle`, plus the
`Select`/`Slider` wrappers' non-`data-slot` parts. These are the highest-traffic and the simplest.
**Check:** every atom renders identically in both themes; the theme toggle still flips every
surface; focus rings intact.

### Step 2 — `created/grid/` domain components (7 modules)
`AlertItem`, `AlertList`, `ConnectionStatus`, `KpiStrip`, `NodeTile`, `RangePicker`, `LiveCharts`.
**Check:** node colours still track health; `alert-arrive` still plays once (§6).

### Step 3 — `created/charts/` (2 modules)
`DataTable`, `SavingsBar`, `Sparkline`. `MetricChart` and `ChartFrame` are retained (§4).
**Check:** table view still renders — it is the light-mode contrast relief, not polish.

### Step 4 — Shell (3 modules)
`App.module.css`, `features/CostContainer.module.css`. `DashboardLayout` is retained (§4).
**Check:** layout collapses to one column under 900px; page body never scrolls sideways.

### Step 5 — Delete and re-baseline
Remove the 22 dead `.module.css`, confirm no orphan imports, re-measure the bundle.
**Check:** `npm run check` clean, `npm run build` clean, **bundle not larger than 228 kB gzipped**
(Tailwind's output is purged; deleting 1000 lines of CSS should make this *smaller* — if it grew,
something is wrong).

---

## 6. Animation, re-grounded in the backend

The existing motion policy from `UI_UPGRADE_PLAN.md` batch 3 is **correct and stays**. Restating
the parts that constrain everything below, because they are easy to lose in a rewrite:

- **Live charts never animate.** The line would redraw on every incoming frame.
- **The KPI counter uses exponential smoothing, not a fixed tween** — the values are socket-fed, so
  a tween restarts on every frame and never finishes.
- **The alert pulse plays once, not on a loop.** Persistent motion on an operator screen competes
  with the node colours that carry actual grid state.
- **Grid Status does not animate.** It is a word, not a quantity.
- **`prefers-reduced-motion` is an accessibility floor**, not a polish item. `global.css`
  neutralises CSS animation; rAF tweens must read `useReducedMotion()` themselves.

### What "connect the animation to the backend" means here

Every animation must be **caused by a backend state change**, and there must be a way to prove it.
The backend already emits everything needed — it is verified live: 234 `reading` frames and 23
`alert` frames in 8 seconds over `/ws/telemetry`.

| Animation | Backend cause | Proof it is connected |
|---|---|---|
| KPI counter eases | `reading` frame moves `total_load_kw` | value converges after ingest; snaps under reduced motion |
| Node tile recolours | `status` on the reading frame crosses `WARNING_PCT`/`OVERLOAD_PCT` | POST an overload → tile goes critical within 2 s |
| Alert row pulses once | `alert` frame arrives over the socket (store stamps a **negative id**) | injected fault → pulsing rows 1 → 2 |
| Connection dot pulses | `WsClient` status is `connecting` | stop the API → dot pulses; restart → settles |
| Sparkline extends | new point appended to the ring buffer | frame count rises with reading count |
| Chart animates in | **only** on a historical range switch, never live | `stroke-dasharray: none` live; non-`none` after a range change |

**Nothing decorative gets added.** No aurora, meteors or spotlight — that decision is recorded in
`UI_UPGRADE_PLAN.md` and this migration does not reopen it. If an animation cannot name the frame
that caused it, it does not ship.

### The one real gap

`ConnectionStatus` pulses on `connecting`, but in dev React StrictMode double-mounts and the first
`WsClient` is closed while still `CONNECTING` — which logs `WS error: [object Event]` twice and
briefly flickers the indicator. Benign, documented in `CONTEXT.md` §7, **not** a thing to "fix" by
adding a delay to the animation.

---

## 7. 21st.dev — what it is actually good for here

**The connector is live** (verified: catalog search returns results). Its economics decide how it
gets used:

| Operation | Cost |
|---|---|
| `search`, `search_picker`, all list/metadata tools | **free, unmetered** |
| `get_component` (the actual source) | **metered — 2 per day on the free tier** |
| `generate` | metered, and returns a *URL to open*, not inline code |

So the working split is:

- **Search is the browsing tool.** Free and unlimited — use it to survey what exists and to show
  the user real options before committing to a build.
- **`get_component` is rationed.** Two per day. Spend them on components with genuine interaction
  complexity, not on things shadcn already ships well.
- **`npx shadcn@latest add …` stays the default install path**, as in batches 1–3. It needs no key.
  21st.dev's own install commands take the form
  `npx shadcn@latest add "https://21st.dev/r/<author>/<name>?api_key=$API_KEY_21ST"` and require
  `API_KEY_21ST` in the environment — **which is not set on this machine.** Set it before relying on
  a 21st.dev registry URL, or the install fails at the fetch.

**Anything pulled from 21st.dev is `imported/` source and obeys the `imported/` contract in full:**
lands under `components/imported/`, never hand-edited, restyled only through a `created/` wrapper
and `data-slot` overrides, and recorded in `SOURCE.md` with author, URL, licence and date. A
21st.dev component will arrive styled with Tailwind's built-in palette (`bg-zinc-900` and friends)
— that is *expected* and is exactly why `imported/**` is exempt from §2. Re-point it at tokens in
the wrapper; do not edit it in place.

---

## 8. Batch 4 under the new rules

Batch 4 (command palette, toasts, `Table`) is unchanged in scope and is now the **first work
written Tailwind-first**. It should land *after* Step 0 and *before* Steps 1–5, so the guardrails
exist and the new components are never written twice.

| Piece | Source | Backend connection |
|---|---|---|
| Command palette (⌘K) | `npx shadcn@latest add command dialog` — 21st.dev has richer options if a retrieval is worth spending | searches the 120 devices from the store, opens `NodeDrawer` |
| Toasts | `npx shadcn@latest add sonner` | fires on **critical** `alert` frames only — reuses the negative-id convention, no new bookkeeping |
| Table | `npx shadcn@latest add table` | the chart table view — **the light-mode contrast relief `DESIGN.md` requires**, not optional |

Toast discipline follows the pulse rule: **critical only.** A toast per warning on a grid producing
2249 alerts would bury the operator.

---

## 8a. Clearing the red build ✅ done

`npm run check` was failing on `main` with 22 violations. All cleared, and the app now runs against
the live backend.

| Fix | Why |
|---|---|
| `src/components/charts/` → `imported/bklit/` + `SOURCE.md` | ~50 vendored files sat in neither tree, breaking `COMPONENTS.md` §1. Moving them cleared 3 violations *by construction* — `imported/**` is exempt from the colour rules precisely so upstream's `bg-zinc-900` can stay |
| `TopologyMap.module.css` status dots | `var(--gs-success, #10b981)` — the token names never existed, so **Tailwind's palette was what actually rendered**, not the CVD-validated status colours. Now `--gs-status-*` |
| `--gs-surface` → `--gs-surface-card`, `--gs-border-subtle` → `--gs-border` | undefined properties inherit silently; this is the 53-broken-refs bug returning |
| raw `rgba()` shadows → `--gs-shadow-md/lg` | |
| `LogEntry` moved to `types/api.ts` | a type-only store import still reads as data access; `COMPONENTS.md` rule 3 says components type against the API mirror |
| `NodeDrawer` no longer calls `useTelemetryStore` | it takes `liveData` as a prop; `TopologyContainer` assembles the live tail, which is what a container is for |
| new `--gs-surface-hover` role | `hover:bg-surface-hover` compiled to nothing. DESIGN.md §1: a colour with no role gets a new role, not a literal |
| `lint-css` skips `components/imported/**` | upstream ships semantic hooks (`chart-grid` on an `<g>`) that are not utilities and never will be in the CSS. Mirrors lint-arch's vendored exemption |

### Two bugs found by running it, not by reading it

- **`vite.config.ts` proxied to a hardcoded WSL IP** (`172.22.62.9:8000`). The dashboard rendered a
  full page of zeros while every endpoint answered 200 when called directly — the only evidence was
  `ECONNREFUSED` in the Vite log. That address also changes whenever WSL restarts. Now
  `BACKEND_ORIGIN`, defaulting to `127.0.0.1:8000`.
- **`formatPower` had no GW step.** Six bidding zones of demand rendered as `130,841.70 MW`, which
  nobody parses at a glance. Now `130.84 GW`. `formatEnergy` gained `GWh` for the same reason — this
  is the four-orders-of-magnitude formatter risk `LIVE_DATA_PLAN.md` §4 warned about, and it was real.

**Verified in a browser against Supabase:** 130.84 GW total load, peak 140.58 GW, 72 devices online,
all seven zones in the topology, live alerts listing. `npm run check` green on all four gates.

## 9. Definition of done

- [ ] Bridge expanded; no component needs a value Tailwind cannot express as a role
- [ ] `lint-arch` rejects Tailwind's palette and arbitrary values — **proven by a seeded failure**
- [ ] 22 `.module.css` deleted; the 5 in §4 retained and documented as retained
- [ ] `npm run check` clean; `npm run build` clean
- [ ] Bundle **≤ 228 kB gzipped**
- [ ] Both themes visually unchanged — this is a refactor, not a redesign
- [ ] Every animation in §6 traced to the backend event that causes it, in a browser, against a
      live simulator
- [ ] `FRONTEND_PLAN.md` §2, `COMPONENTS.md` §2/§5 and `DESIGN.md` updated to match reality —
      leaving them saying "no Tailwind" is how a doc set starts lying
- [ ] `imported/shadcn/SOURCE.md` updated for anything vendored

---

## 10. Risks

| Risk | Mitigation |
|---|---|
| **Silent visual drift** across 22 files | Migrate in the 5 steps of §5, screenshot both themes at each boundary. Do not batch them into one commit |
| **The token guarantee erodes** the first time someone writes `bg-blue-500` in a hurry | §2 is enforced by lint from Step 0, before any component moves |
| **`data-slot` overrides break** when their module is migrated | The 5 retained modules (§4) are precisely the ones holding these. Leave them alone |
| Bundle grows | Measure at Step 5. Deleting 1000 lines of CSS should shrink it; growth means the purge is misconfigured |
| A 21st.dev component drags in a dependency | Check `registryDependencies` before installing; the bundle is already 228 kB with Recharts at half of it |
| Reduced-motion regressions | `global.css` covers CSS; every rAF tween must read `useReducedMotion()`. Re-run the reduced-motion pass with `browser.newContext({ reducedMotion: 'reduce' })` |
