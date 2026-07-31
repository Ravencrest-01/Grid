# GridSight — Design System

One file governs the entire look: `src/styles/tokens.css`. Every component reads tokens and names
no colour of its own. **Swapping the design means editing that one file** — that is the whole
point of the structure.

---

## 1. Token contract

All tokens are CSS custom properties prefixed `--gs-`. Components use them by **role**, never by
value. If a component needs a colour that has no role, the answer is a new role in `tokens.css`,
not a hex literal in the component.

```
--gs-surface-*     planes: page, card, raised, overlay
--gs-text-*        ink: primary, secondary, muted, inverse
--gs-border-*      hairlines: default, strong
--gs-status-*      node health: normal, warning, critical, offline
--gs-series-1..8   categorical chart slots
--gs-seq-*         sequential ramp (magnitude)
--gs-chart-*       chart chrome: grid, axis, baseline
--gs-space-*       4px-based spacing scale
--gs-radius-*      corner radii
--gs-font-*        family, size, weight, line-height
--gs-shadow-*      elevation
--gs-motion-*      duration + easing
```

### Theming

Light is the default; dark is a **selected** set of steps for the dark surface, not an inverted
flip. Both are declared, and the user's toggle beats the OS setting in both directions:

```css
:root { /* light values */ }

@media (prefers-color-scheme: dark) {
  :root:where(:not([data-theme="light"])) { /* dark values */ }
}
:root[data-theme="dark"] { /* dark values */ }
```

The toggle stamps `data-theme` on `<html>` and persists to `localStorage`.

---

## 2. Colour

Colour is assigned **by the job it does**, and the categorical palette below is validated, not
chosen by eye.

### Status — node health (reserved, never themed, never reused as a series)

| Role | Token | Light | Dark |
|---|---|---|---|
| normal | `--gs-status-normal` | `#0ca30c` | `#0ca30c` |
| warning | `--gs-status-warning` | `#fab219` | `#fab219` |
| critical | `--gs-status-critical` | `#d03b3b` | `#d03b3b` |
| offline | `--gs-status-offline` | `#898781` | `#898781` |

These map 1:1 onto the backend's `NodeHealth` union, so `health` off the API indexes straight into
a token.

**A status is never colour alone.** Every `SeverityTag` and `NodeTile` ships an icon *and* a text
label. On the light surface `warning` sits at 1.79:1 contrast — the icon+label pairing is what
makes it legible, and it is mandatory, not decorative.

### Categorical — chart series

Slots are assigned in fixed order and **never cycled**. A 9th series folds into "Other" or becomes
small multiples.

| Slot | Hue | Light | Dark |
|---|---|---|---|
| 1 | blue | `#2a78d6` | `#3987e5` |
| 2 | orange | `#eb6834` | `#d95926` |
| 3 | aqua | `#1baf7a` | `#199e70` |
| 4 | yellow | `#eda100` | `#c98500` |
| 5 | magenta | `#e87ba4` | `#d55181` |
| 6 | green | `#008300` | `#008300` |
| 7 | violet | `#4a3aa7` | `#9085e9` |
| 8 | red | `#e34948` | `#e66767` |

**Validated** (`scripts/validate_palette.js`, surfaces `#fcfcfb` / `#1a1a19`):

- light — lightness band PASS, chroma PASS, worst adjacent CVD ΔE **9.1**, normal-vision ΔE **19.6**, contrast **WARN**
- dark — all five checks PASS, worst adjacent CVD ΔE **8.4**, normal-vision ΔE **19.3**

The light-mode WARN is on aqua (2.74), yellow (2.11) and magenta (2.62). **The relief rule applies
and is not optional:** any chart using those slots ships visible direct labels or a table view.
Batch 4 builds the table toggle for exactly this reason.

Re-run after any palette change:

```bash
node scripts/validate_palette.js "#2a78d6,#eb6834,#1baf7a,#eda100,#e87ba4,#008300,#4a3aa7,#e34948" --mode light
```

### Metric → slot mapping (fixed; colour follows the entity, never its rank)

| Metric | Slot | Unit |
|---|---|---|
| Active power | 1 blue | kW |
| Voltage | 2 orange | V |
| Current | 3 aqua | A |
| Frequency | 4 yellow | Hz |
| Power factor | 5 magenta | — |

Voltage is always orange whether it is the only series on screen or the fourth. A filter that
removes a metric never repaints the survivors.

### Sequential

Single hue, blue, light→dark, for continuous magnitude only (substation load heat). Never a
rainbow. The full ramp lives in `tokens.css` as `--gs-seq-100` … `--gs-seq-700`.

---

## 3. Chart rules

Non-negotiable, and each has already cost someone a bad dashboard:

1. **One y-axis. Ever.** kW, V and Hz never share a chart. `LiveCharts` is small multiples.
2. **Thin marks.** 2px lines, ≥8px hover markers, 4px rounded data-ends on bars, 2px surface gap
   between adjacent fills.
3. **Recessive chrome.** Gridlines are hairlines at `--gs-chart-grid`; axes at `--gs-chart-axis`.
   The data is the only thing with weight.
4. **Legend for ≥2 series, none for 1** (the title names it). ≤4 series are also direct-labeled.
5. **Text wears text tokens, never the series colour.** A coloured 8px dot beside a label carries
   identity; the label itself stays in `--gs-text-secondary`.
6. **Hover by default.** Crosshair + tooltip on line charts, per-mark tooltip on bars.
7. **Tabular figures only in columns** — axis ticks and table rows get
   `font-variant-numeric: tabular-nums`; KPI hero numbers use proportional figures.

---

## 4. Type & space

Everything in the system sans: `system-ui, -apple-system, "Segoe UI", sans-serif`. No display
face, no serif, no webfont — a control-room dashboard should render instantly and identically
everywhere.

Spacing is a 4px scale (`--gs-space-1` = 4px … `--gs-space-10` = 64px). Radii: `sm` 4px, `md` 8px,
`lg` 12px. Nothing is styled with a raw pixel value outside `tokens.css`.

---

## 5. Layout

Per the §07 wireframe, a single operator view:

```
┌───────────────────────────────────────────────────────┐
│ header — brand · connection status · theme toggle     │
├───────────────────────────────────────────────────────┤
│ KpiStrip — 4 tiles                                    │
├───────────────────────────────┬───────────────────────┤
│ TopologyMap                   │ AlertsPanel           │
│ (node status grid)            │ (live, scrollable)    │
├───────────────────────────────┤                       │
│ LiveCharts (small multiples)  │                       │
├───────────────────────────────┴───────────────────────┤
│ CostSim                                               │
└───────────────────────────────────────────────────────┘
```

CSS Grid, `minmax()` columns, collapsing to one column under 900px. `NodeDrawer` overlays from the
right. Wide content scrolls inside its own container — the page body never scrolls sideways.

---

## 6. Accessibility floor

Not negotiable, not deferred to a polish batch:

- status = colour **+ icon + label**, always
- visible focus ring (`--gs-focus`) on every interactive element
- charts have a table view (also the light-contrast relief)
- `prefers-reduced-motion` disables transitions and chart animation
- hit targets ≥ 32px
- live regions announce new critical alerts
