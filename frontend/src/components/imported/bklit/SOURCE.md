# bklit charts — vendored source

| | |
|---|---|
| **Upstream** | https://ui.bklit.com (shadcn registry `@bklit`) |
| **Pulled with** | `npx shadcn@latest add @bklit/...`, registry configured in `components.json` |
| **Date** | 2026-07-31 |
| **Runtime deps** | `@visx/*` (curve, event, gradient, grid, responsive, scale, shape), `d3-array`, `d3-shape`, `motion` |

## Files

A time-series chart toolkit built on visx: `area-chart`, `grid`, `x-axis`, `tooltip/*`, plus the
animation, projection and interaction helpers they depend on. Backs
`created/charts/MetricChart`.

## Rules

**Do not hand-edit these files.** They are upstream source and must stay re-pullable. `MetricChart`
in `created/charts/` owns our prop API and any styling we need — change the wrapper, never a file
here.

They arrived under `src/components/charts/`, which is neither `imported/` nor `created/` and so
broke the two-tree rule in `COMPONENTS.md` §1. Moved here, which is also why `lint-arch` stopped
flagging their `bg-zinc-900` / `dark:bg-zinc-100` classes: `imported/**` is exempt from the colour
and token rules precisely so vendored source can keep whatever upstream wrote.

Re-pull with:

```bash
npx shadcn@latest add "@bklit/area-chart" --overwrite
```

## Styling

Upstream uses Tailwind's built-in palette rather than our tokens, so these components do **not**
follow GridSight's light/dark switch on their own. `MetricChart` passes explicit
`var(--gs-*)` values for the marks it controls (series colour, grid, axis). Anything still showing
an upstream colour should be overridden in the wrapper via the `data-slot` hook — never by editing
here.

## Note on scope

`recharts` is still a dependency, now used only by `created/charts/Sparkline`. Porting that to visx
would remove roughly 120 kB gzipped. See `docs/frontend/TAILWIND_SWITCH.md`.
