import { describe, expect, it } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

/**
 * CLAUDE.md: "An export should also appear somewhere in `demo/`." Here that
 * means imported from the package by a file under `demo/src` or `playground`
 * and used there; a `@deprecated` export is exempt.
 *
 * That was a convention with nothing enforcing it, and it had drifted — 22
 * value exports had no demo home at all, `useRowGrouping` and `groupedSort`
 * among them. It matters most right before publishing: every export is a
 * compatibility commitment, and one nothing demonstrates is a commitment
 * nobody has looked at.
 *
 * The other half of the rule — a doc comment on the declaration — is already
 * enforced: `pnpm docs:api` refuses to generate without one, and
 * `apiReference.spec.ts` fails on a stale copy.
 *
 * **Value exports only.** A type cannot be *used* in a view in a way a reader
 * would see, so requiring one to appear there would only buy a chip nobody
 * could verify. The generated API reference lists them regardless.
 */

const root = join(import.meta.dirname, '..')

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) walk(full, out)
    else if (/\.(vue|ts)$/.test(entry)) out.push(full)
  }
  return out
}

/** The value exports of both public entries (`src/index.ts`, `src/locales/index.ts`) — types excluded, see above. */
function valueExports(): string[] {
  const names = new Set<string>()

  for (const barrel of ['src/index.ts', 'src/locales/index.ts']) {
    const source = readFileSync(join(root, barrel), 'utf8')
    for (const match of source.matchAll(/^export \{([^}]*)\} from/gm)) {
      for (const raw of (match[1] ?? '').split(',')) {
        const name = raw.trim()
        if (name && !name.startsWith('type ')) names.add(name.split(' as ').pop()!.trim())
      }
    }
    for (const match of source.matchAll(/^export \{ default as (\w+) \}/gm)) {
      if (match[1]) names.add(match[1])
    }
  }

  return [...names].sort()
}

/**
 * The package's own name, read rather than spelled out, because the import
 * scan below matches on it. P3-1 renamed the package and this regex kept the
 * old name: every export whose only demo home was an import went unseen, and
 * the guard below still passed on the `:api` lists alone. Reading it means a
 * rename cannot unhook the scan again.
 */
const PACKAGE_NAME = (
  JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { name: string }
).name

/**
 * The value exports that carry `@deprecated`, found by scanning `src/` for the
 * marker in the doc comment directly above an `export const` / `export function`.
 *
 * Exempt from the demonstration rule: constraint 12 keeps them exported until
 * 1.0, and the demo should teach their replacements, not them.
 */
function deprecatedExports(): Set<string> {
  const names = new Set<string>()
  const pattern = /\/\*\*((?:(?!\*\/)[\s\S])*)\*\/\s*export (?:const|function) (\w+)/g
  for (const file of walk(join(root, 'src'))) {
    if (!file.endsWith('.ts')) continue
    for (const match of readFileSync(file, 'utf8').matchAll(pattern)) {
      if ((match[1] ?? '').includes('@deprecated') && match[2]) names.add(match[2])
    }
  }
  return names
}

/**
 * Every name a file under `demo/src` or `playground` value-imports from the
 * package.
 *
 * Only an import counts. A name in a view's `:api="[…]"` chip list is a string
 * nothing compiles, and 52 exports once passed on a chip alone without being
 * used anywhere. An import has to be used (`noUnusedLocals` fails
 * `pnpm typecheck` on a dead one), so it is a demonstration. A `type` import
 * is skipped: a type is not a use of a value.
 */
function demonstrated(): Set<string> {
  const imported = new Set<string>()
  const files = [...walk(join(root, 'demo/src')), ...walk(join(root, 'playground'))]
  const importPattern = new RegExp(
    `import\\s*\\{([^}]*)\\}\\s*from\\s*'${PACKAGE_NAME.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:/locales)?'`,
    'gs',
  )

  for (const file of files) {
    // Generated from `src/` and naming every export by construction, so
    // counting it would make this test pass against itself.
    if (file.endsWith('apiReference.ts')) continue
    const text = readFileSync(file, 'utf8')

    for (const match of text.matchAll(importPattern)) {
      for (const raw of (match[1] ?? '').split(',')) {
        const entry = raw.trim()
        if (!entry || entry.startsWith('type ')) continue
        imported.add(entry.split(' as ')[0]!.trim())
      }
    }
  }
  return imported
}

describe('public API surface', () => {
  it('demonstrates every value export somewhere in the demo', () => {
    const imported = demonstrated()
    const deprecated = deprecatedExports()
    const undemonstrated = valueExports().filter(
      (name) => !imported.has(name) && !deprecated.has(name),
    )

    // Named rather than counted, so a failure says which one and the fix is
    // obvious: demonstrate it, or stop exporting it.
    expect(undemonstrated).toEqual([])
  })

  it('finds a surface to check at all', () => {
    // Guards the parsing itself: a regex that silently matched nothing would
    // make the test above pass for the wrong reason.
    expect(valueExports().length).toBeGreaterThan(100)
    expect(demonstrated().size).toBeGreaterThan(100)
    expect(valueExports()).toContain('useTable')
  })

  it('exempts exactly the deprecated exports', () => {
    expect([...deprecatedExports()].sort()).toEqual([
      'BLANK_GROUP_LABEL',
      'OPERATOR_LABELS',
      'REQUIRED_MESSAGE',
      'SAVE_FAILED_MESSAGE',
      'createTableLabels',
    ])
  })
})
