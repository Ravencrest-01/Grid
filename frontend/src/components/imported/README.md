# `imported/` — vendored component source

Component **source we did not write** but that lives in our tree: shadcn/ui-style copies, Radix
primitives pulled in as files, a vendored date picker. Anything where we own the file but did not
author it.

**This directory is empty as of batch 1, and that is correct.** We chose CSS Modules over a
component library specifically so we would not need it. The directory and these rules exist now so
that the first thing we *do* vendor lands here instead of being sprinkled through `created/`.

npm dependencies — React, Recharts, Zustand — are **not** `imported/`. They live in `node_modules`
and the lockfile manages them. This is only for source copied into the repo.

## Rules

1. **Never hand-edit a file here.** Need a change? Wrap it in `created/ui/`, or fork it out into
   `created/` and note that you did. Editing in place makes the next upstream pull a merge
   archaeology exercise.
2. **Every subdirectory carries a `SOURCE.md`** naming the upstream project, the version or commit,
   the licence, and the date pulled. Six months from now nobody will remember.
3. **Restyle with tokens only.** If a vendored component hardcodes colour, wrap it and override
   with `--gs-*` custom properties. Do not edit its values.
4. **Nothing here imports from `created/`, `features/`, `store/`, or `lib/`.** Dependencies point
   one way:

   ```
   imported/  ←  created/  ←  features/
   ```

Rule 4 is enforced by `npm run lint:arch`, not by memory.

## Adding something

```
imported/
└── <name>/
    ├── SOURCE.md      # upstream, version, licence, date
    ├── index.ts
    └── …source files, unmodified…
```

Then re-run `npm run check` — the arch linter will tell you if the copy reaches somewhere it
should not.
