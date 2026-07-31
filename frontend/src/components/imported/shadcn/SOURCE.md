# shadcn/ui — vendored source

| | |
|---|---|
| **Upstream** | https://ui.shadcn.com |
| **Style** | new-york |
| **Pulled with** | `shadcn@4.16.0` CLI |
| **Date** | 2026-07-31 |
| **Licence** | MIT |
| **Runtime deps** | `radix-ui@1.6.7`, `lucide-react@1.28.0`, `cmdk@1.1.1` |

## Files

```
ui/sheet.tsx        Radix Dialog  — backs created/ui/Drawer
ui/tooltip.tsx      Radix Tooltip — backs created/ui/Tooltip
ui/slider.tsx       Radix Slider  — backs created/ui/Slider
ui/select.tsx       Radix Select  — backs created/ui/Select
ui/scroll-area.tsx  Radix ScrollArea — backs created/ui/ScrollArea
ui/command.tsx      cmdk Command — backs created/ui/Command
ui/dialog.tsx       Radix Dialog — backs created/ui/Dialog
ui/table.tsx        shadcn Table — backs created/charts/DataTable
```

## Rules

**Do not hand-edit these files.** They are upstream source and must stay re-pullable. Every one is
wrapped by a component in `created/ui/` that owns our prop API and any styling we need — change the
wrapper, never the file here.

Re-pull with:

```bash
npx shadcn@latest add sheet tooltip slider select scroll-area --overwrite
```

## Styling

These carry Tailwind classes using shadcn's semantic names (`bg-background`, `text-muted-foreground`,
`border-border`). `src/styles/tailwind.css` maps every one of those onto a `--gs-*` token via
`@theme inline`, so they follow GridSight's palette and light/dark switch with no edits here and no
second theme to maintain.

The `dark:` variant is redirected to our `data-theme` attribute in the same file — shadcn's default
`.dark` class is never used.
