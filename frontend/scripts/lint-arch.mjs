#!/usr/bin/env node
/**
 * Architecture linter. The portability rules in docs/frontend/COMPONENTS.md only
 * hold if something checks them — a rule that lives in a document rots.
 *
 * Checks:
 *  1. Only styles/tokens.css declares a design value (hex / rgb() / hsl()).
 *  2. Nothing under components/ touches data (fetch, /api/, the store).
 *  3. Import direction: imported/ <- created/ <- features/, and
 *     created/{ui,charts} never reach into created/grid.
 *
 * Run: npm run lint:arch
 */

import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const SRC = fileURLToPath(new URL('../src', import.meta.url))

/** The one file of ours allowed to name a colour. */
const TOKENS_FILE = join('styles', 'tokens.css')

/**
 * Vendored source is exempt from the colour rule. Rule 1 of the imported/
 * contract is "never hand-edit", so we cannot fix upstream's literals — and the
 * two rules would otherwise contradict each other. Import direction still applies.
 */
const VENDORED = join('components', 'imported')

/** Domain-free helpers that vendored components are allowed to depend on. */
const IMPORTED_ALLOWED = ['@/components/imported', '@/lib/cn']

// Tailwind's built-in palettes are a second design system. Ours is tokens.css.
const TW_PALETTE =
  /\b(?:bg|text|border|ring|fill|stroke|from|via|to|decoration|outline|shadow|accent|caret|divide|placeholder)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}\b/
// Arbitrary values smuggle literals past every other check.
const TW_ARBITRARY = /\b[a-z-]+-\[[^\]]+\]/

const failures = []

function walk(dir) {
  const out = []
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) out.push(...walk(full))
    else out.push(full)
  }
  return out
}

const files = walk(SRC).filter((f) => /\.(ts|tsx|css)$/.test(f))

/**
 * Every --gs-* token that tokens.css actually defines. A var() naming anything
 * else resolves to nothing and silently falls back to the inherited value, so
 * the miss is invisible in the browser — worth a build failure. Found 53 of
 * these on the first run (--gs-font-size-sm for --gs-text-sm, and friends).
 */
const DEFINED_TOKENS = new Set(
  [...readFileSync(join(SRC, TOKENS_FILE), 'utf8').matchAll(/(--gs-[a-z0-9-]+)\s*:/g)].map(
    (m) => m[1],
  ),
)

for (const file of files) {
  const rel = relative(SRC, file)
  const parts = rel.split(sep)
  const text = readFileSync(file, 'utf8')
  const lines = text.split('\n')
  const inComponents = parts[0] === 'components'

  lines.forEach((line, i) => {
    const at = `src/${rel}:${i + 1}`

    // --- 1. design values live in tokens.css and nowhere else ---------------
    if (rel !== TOKENS_FILE && !rel.startsWith(VENDORED)) {
      const hex = line.match(/#[0-9a-fA-F]{3,8}\b/)
      if (hex && [4, 5, 7, 9].includes(hex[0].length)) {
        failures.push(`${at}  literal colour ${hex[0]} — use a --gs-* token`)
      }
      if (/\b(rgba?|hsla?)\(/.test(line)) {
        failures.push(`${at}  literal colour function — use a --gs-* token`)
      }
    }

    // --- 1b. every token reference must resolve -----------------------------
    // Skip template literals — `var(--gs-series-${slot})` is built at runtime.
    if (rel !== TOKENS_FILE && !line.includes('${')) {
      for (const [, token] of line.matchAll(/var\((--gs-[a-z0-9-]+)/g)) {
        if (!DEFINED_TOKENS.has(token)) {
          failures.push(`${at}  ${token} is not defined in styles/tokens.css`)
        }
      }
    }

    // --- 1c. Tailwind utilities must only name roles, not values ---------
    if (rel.endsWith('.tsx') && !rel.startsWith(VENDORED)) {
      if (TW_PALETTE.test(line)) {
        failures.push(`${at}  Tailwind palette colour used — use a --gs-* token utility instead (e.g., bg-card)`)
      }
      if (TW_ARBITRARY.test(line)) {
        failures.push(`${at}  Tailwind arbitrary value used — use the token scale or expand the bridge`)
      }
    }

    // --- 2. components never fetch -----------------------------------------
    if (inComponents && !rel.startsWith(VENDORED)) {
      if (/\bfetch\(/.test(line)) {
        failures.push(`${at}  fetch() under components/ — data belongs in features/`)
      }
      if (/['"`]\/api\//.test(line)) {
        failures.push(`${at}  API path under components/ — pass data in as props`)
      }
      if (/from ['"]@\/(store|lib\/api|lib\/ws)/.test(line)) {
        failures.push(`${at}  store/api import under components/ — pass data in as props`)
      }
    }

    // --- 3. import direction ------------------------------------------------
    const imp = line.match(/from ['"](@\/[^'"]+)['"]/)
    if (imp) {
      const target = imp[1]
      const isImported = parts.slice(0, 2).join('/') === 'components/imported'
      const isLeafLayer =
        parts.slice(0, 3).join('/') === 'components/created/ui' ||
        parts.slice(0, 3).join('/') === 'components/created/charts'

      if (isImported && !IMPORTED_ALLOWED.some((ok) => target.startsWith(ok))) {
        failures.push(
          `${at}  imported/ may not import ${target} — allowed: ${IMPORTED_ALLOWED.join(', ')}`,
        )
      }
      if (isLeafLayer && /^@\/(features|store|components\/created\/grid)/.test(target)) {
        failures.push(`${at}  ${parts[2]}/ may not import ${target} — it must stay domain-free`)
      }
      if (inComponents && target.startsWith('@/features')) {
        failures.push(`${at}  components/ may not import features/`)
      }
    }
  })
}

if (failures.length) {
  console.error(`\n✗ lint:arch — ${failures.length} violation(s)\n`)
  for (const f of failures) console.error(`  ${f}`)
  console.error(
    '\nThese rules are what keep src/components/ liftable into another project.',
  )
  console.error('See docs/frontend/COMPONENTS.md §2.\n')
  process.exit(1)
}

console.log(`✓ lint:arch — ${files.length} files clean`)
