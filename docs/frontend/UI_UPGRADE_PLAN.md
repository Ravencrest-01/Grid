# GridSight — UI Upgrade Plan

Adding shadcn/ui (Radix) and selected Aceternity / React Bits components on top of the existing
frontend. Companion to [`COMPONENTS.md`](COMPONENTS.md) — the `imported/` contract defined there is
exactly what this work fills.

## Starting point

Batches 1–6 are complete and pass every gate: `tsc --noEmit` clean, `lint:arch` **75 files clean**,
production build succeeds. Bundle is 587 kB raw / **178 kB gzipped** — Recharts is roughly two
thirds of that.

## Tooling note

**The 21st.dev Magic MCP is not available in this environment** — there is no project `.mcp.json`
and the global `mcpServers` map is empty. Nothing here depends on it: shadcn, Aceternity and React
Bits all publish through the shadcn CLI registry, which works from the terminal. To add the MCP
anyway:

```bash
claude mcp add magic -- npx -y @21st-dev/magic@latest API_KEY=your_key
```

## Decisions

| Decision | Choice | Consequence |
|---|---|---|
| Tailwind | v4 with `@theme inline` bridging `--gs-*` | shadcn components inherit GridSight's palette and dark mode for free. CSS Modules keep working; nothing already built is rewritten |
| Motion | Functional only | Animated counters, critical-alert pulse, chart transitions. No aurora, meteors or spotlight — on a screen an operator watches for hours, ambient motion competes with the node colours that actually signal grid state |
| Replacement scope | Interactive primitives only | Drawer, Tooltip, Slider go to Radix. Card, Badge, StatTile stay ours — they are token-native and already contrast-validated |

## Why the token bridge rather than shadcn's own palette

shadcn ships semantic names (`--background`, `--primary`, `--destructive`). Tailwind v4's
`@theme inline` points those at our tokens instead of copying values:

```css
@theme inline {
  --color-background: var(--gs-surface-page);
  --color-primary: var(--gs-series-1);
  --color-destructive: var(--gs-status-critical);
}
```

Because it is `inline`, the utility resolves the variable at use time — so a shadcn component
styled `bg-card text-foreground` follows our light/dark switch with no `.dark` class and no second
palette to keep in sync. **`tokens.css` remains the single file that governs the design.**

## Batches

### Batch 1 — Tailwind v4 + token bridge + shadcn scaffolding ✅ done
Install Tailwind v4 and `@tailwindcss/vite`, add the `@theme inline` bridge, point the `dark`
variant at our `data-theme` attribute, configure `components.json` so the CLI writes into
`src/components/imported/shadcn/`, and relax `lint-arch` for vendored source.
**Check:** build clean, `lint:arch` clean, existing UI renders unchanged, a Tailwind utility
resolves to a GridSight token in both themes.

### Batch 2 — Radix primitives ✅ done
`Drawer`→Sheet, `Tooltip`, `Slider` over Radix; added `Select` and `ScrollArea`. Wrappers in
`created/ui/` keep the original prop signatures, so callers did not move.

**Verified against a live backend:**

| Behaviour | Before | After |
|---|---|---|
| Drawer body scroll lock | none | `overflow: hidden` |
| Drawer focus moves into panel | no | yes |
| Drawer focus trapped (12 tabs) | **no — tabbed out behind an `aria-modal` dialog** | stays inside |
| Drawer Esc | yes | yes |
| Drawer focus restored to trigger | no | yes |
| Slider keyboard | arrows only | `15 →ArrowRight→ 20 →Home→ 0` |
| Slider accessible name | none | announces "Load Shift Target" |
| Select popup | native widget, unstyleable, stayed light in dark mode | themed, keyboard-openable, 4 options, anchored to trigger |

Two things needed fixing that only showed up on screen:

- **The slider track was invisible.** shadcn paints it `bg-muted`, which our bridge maps to
  `--gs-surface-sunken` — right for a recessed panel, about a 2% luminance difference against
  `--gs-surface-card`. Re-pointed at `--gs-border-strong` in the wrapper's CSS via shadcn's
  `data-slot` hook, which is how the `imported/` contract says to restyle vendored source.
- **The slider had no accessible name.** `role=slider` is on Radix's Thumb and shadcn does not
  forward labelling props to it, so `aria-label` on the root went nowhere. The wrapper now wraps
  the control in `role="group"` + `aria-labelledby`, which gets the label announced without
  editing vendored source.

**Cost:** bundle 178 → **228 kB gzipped** (+50 kB for `radix-ui` and `lucide-react`).

### Batch 3 — Functional motion ✅ done
Animated KPI counters, a pulse on newly-arrived critical alerts, and a chart animation policy.
**No new dependency** — framer-motion was not needed, so the bundle grew 0.43 kB gzipped.

| Behaviour | Verified |
|---|---|
| KPI counter eases to its value | `8.91 → 9.55 → 9.79 → 9.84` converging |
| …and snaps under reduced motion | `10.43 → 10.43 → 10.43`, no intermediate steps |
| New critical alert flashes | injected an overload live: pulsing rows `1 → 2` |
| …`alert-arrive` 1.4 s, plays once | `duration=1.4s iterations=1` |
| …neutralised under reduced motion | `duration=1e-05s` |
| Live charts never animate | `stroke-dasharray: none` |
| Historical charts animate in | `stroke-dasharray: 0px 1018px` after a range switch |
| No perf regression | 3581 frames, heap flat at 150 MB, no crash |

Design notes worth keeping:

- **The counter uses exponential smoothing, not a fixed-duration tween.** These values are fed by a
  socket, so a tween would be restarted by every incoming frame and never finish; smoothing just
  re-aims mid-flight. It stops when the *formatted text* matches rather than when the numbers are
  close, so the rAF loop idles whenever the figure is steady instead of burning a frame callback
  forever, and never animates a difference the display rounds away.
- **The unit stays static while the figure animates.** A number sliding past a jumping "kW"/"MW"
  label reads as broken.
- **Grid Status does not animate.** It is a word, not a quantity — a status must switch, not appear
  to drift between states.
- **"New" comes from the id sign.** The store stamps socket-delivered alerts with a negative id, so
  `id < 0` already means "arrived while watching" — no seen-id bookkeeping, and rows from the
  initial fetch stay still. Critical only; flashing every warning would make the rail noise.
- **The pulse plays once, not on a loop.** A persistently pulsing row becomes noise on a screen
  watched for hours and competes with the node colours that carry actual grid state.
- **Live charts must not animate.** The whole line would re-draw on every incoming frame — both
  unreadable and expensive. `live` is threaded from the range picker down to `MetricChart`.

`lib/motion.ts` holds the `prefers-reduced-motion` hook. `global.css` already neutralises CSS
animation, but a requestAnimationFrame tween is invisible to that rule and has to opt out itself —
which is why the counter reads the hook directly.

### Batch 4 — Dashboard upgrades
Command palette (⌘K) for searching 120 devices, toasts for incoming critical alerts, shadcn
`Table` for the chart table view (the light-contrast relief from `DESIGN.md`).
**Check:** ⌘K finds a device by label and opens its drawer; a forced fault raises a toast.

## Bugs found while verifying batch 1

Running the dashboard against a live backend for the first time surfaced five defects in batches
2–6. All are fixed; none were caused by the Tailwind work.

| # | Defect | Fix |
|---|---|---|
| F1 | **The live feed never delivered anything.** `WsClient` had no `send` method and nothing ever sent a `subscribe` message. The hub routes strictly by substation and pushes nothing to an un-subscribed socket, so the connection reported healthy while sitting silent — every "Live" chart read *No data available* | Added `subscribe`/`unsubscribe` to `WsClient`, replayed on `onopen` so a reconnect restores the feed, and `TelemetryProvider` now subscribes to every substation |
| F2 | **The tab crashed within 10 seconds under normal load.** The store called `set()` once per frame, so ~208 frames/second meant ~208 React commits/second, each re-rendering 120 topology tiles and an O(devices × ring) chart aggregate. Measured: crash at 1042 frames | Frames queue and flush in a single `set()` per `requestAnimationFrame`, capping commits at the display refresh. Measured after: 3513 frames over 30 s, heap flat at 51 MB, stable. This is what doc §07's "one batched re-render rather than a cascade" asks for |
| F3 | Client connected to `/ws`; the hub serves `/ws/telemetry`. The scheme was also hardcoded `ws://`, which a deployed HTTPS build would refuse as mixed content | Correct path, scheme derived from `window.location.protocol` |
| F4 | `/health` was not in the Vite proxy, so the header's backend badge never resolved in dev | Added to `vite.config.ts` |
| F5 | Cost simulation fired with neither `device_id` nor `substation_id` and rendered the raw `Unprocessable Entity` from the 422 | Guarded — with no scope selected it prompts to pick a substation instead of issuing a doomed request |

F1 and F2 are the significant ones: together they meant the live pipeline had never actually
worked end to end, and the dashboard could not survive its own design load.

### Found during batch 2

**53 broken design-token references across 8 undefined names** — `--gs-font-size-sm` where the
token is `--gs-text-sm`, `--gs-border-default` for `--gs-border`, `--gs-motion-fast` for
`--gs-duration-fast`, and others. An undefined custom property resolves to nothing and silently
falls back to the inherited value, so font sizes, borders and transitions were quietly wrong across
the app with no visible error anywhere.

All 53 fixed, and `lint-arch` now validates every `var(--gs-*)` against what `tokens.css` actually
defines, so it cannot recur. Template literals are skipped — `var(--gs-series-${slot})` is built at
runtime.

### Still open (not batch 2 scope)

`NodeDrawer` shows "No alerts logged" for a device that has active OVERLOAD alerts in the main
panel — the drawer's alert query is not finding them.

## Rule change

`components/imported/**` is exempted from the colour-literal rule. Vendored source may contain
whatever upstream wrote, and rule 1 of the `imported/` contract is *never hand-edit* — the two
rules would otherwise contradict. Import-direction rules still apply, with `@/lib/cn` added to the
allow-list since shadcn components depend on the class-name helper.
