import { readFileSync, readdirSync } from 'node:fs'
import { relative, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import { readTabLabels } from '../scripts/generate-docs-index.ts'
import { exampleFiles, examplesByTab } from '../demo/src/examples'
import RecipesView from '../demo/src/views/RecipesView.vue'

/**
 * The demo shows each view's docs example rather than a copy of it, and this is
 * what keeps that true — see `demo/src/examples.ts`. Four ways the two
 * directories can drift apart, each failing with the offender's name rather
 * than a bare boolean, in the style of `tests/apiSurface.spec.ts`.
 *
 * The module is importable here now (vitest carries the demo's highlight plugin), but the older
 * cases still read `examples.ts` as text: they check what the file declares, and text names the
 * offender without loading a highlighter. The last two cases read the `exampleFiles` map the app
 * reads, because `Record<string, …>` hides a missing or mis-mapped key from typecheck and the app
 * would crash on `example.html`.
 */
const ROOT = resolve(import.meta.dirname, '..')
const EXAMPLES_DIR = resolve(ROOT, 'docs/.vitepress/examples')
const EXAMPLES_TS = resolve(ROOT, 'demo/src/examples.ts')
const DOCS = resolve(ROOT, 'docs')

const examplesSource = readFileSync(EXAMPLES_TS, 'utf8')

interface TabEntry {
  tab: string
  files: string[]
  why: string | undefined
}

/** The `examplesByTab` literal, as the data it declares. */
function tabEntries(): TabEntry[] {
  const start = examplesSource.indexOf('export const examplesByTab')
  const end = examplesSource.indexOf('\n}\n', start)
  const body = examplesSource.slice(start, end)

  // No entry body contains a `}`, so the first one closes it — which is what
  // lets one pattern read both the one-line entries and the wrapped ones.
  return [...body.matchAll(/\n\s{2}'?([\w-]+)'?:\s*\{([^}]*)\}/g)].map((match) => {
    const [, tab, entry] = match as unknown as [string, string, string]
    return {
      tab,
      files: [...entry.matchAll(/'([^']+\.vue)'/g)].map((m) => m[1]!),
      why: /why:\s*'((?:[^'\\]|\\.)*)'/.exec(entry)?.[1],
    }
  })
}

/** Tab ids as `App.vue` declares them, from the one bounded read of its `tabs` array. */
function tabIds(): string[] {
  return [...readTabLabels().keys()]
}

/** Filenames keyed in a `Record<string, …>` literal named `name`, in source order. */
function keysOf(name: string): string[] {
  const start = examplesSource.indexOf(`export const ${name}`)
  const body = examplesSource.slice(start, examplesSource.indexOf('\n}\n', start))
  return [...body.matchAll(/\n\s{2}'([^']+\.vue)':/g)].map((m) => m[1]!)
}

function exampleFilesOnDisk(): string[] {
  return readdirSync(EXAMPLES_DIR).filter((name) => name.endsWith('.vue'))
}

describe('demo examples', () => {
  it('has an entry for every demo tab', () => {
    const known = new Set(tabEntries().map((entry) => entry.tab))
    const missing = tabIds().filter((id) => !known.has(id))
    expect(missing, 'tabs in demo/src/App.vue with no entry in demo/src/examples.ts').toEqual([])
  })

  it('names only example files that exist on disk', () => {
    const onDisk = new Set(exampleFilesOnDisk())
    const missing = tabEntries()
      .flatMap((entry) => entry.files.map((file) => ({ tab: entry.tab, file })))
      .filter(({ file }) => !onDisk.has(file))
      .map(({ tab, file }) => `${tab}: ${file}`)
    expect(missing, 'files named in demo/src/examples.ts with nothing under docs/.vitepress/examples/').toEqual([])
  })

  it('makes every tab without an example say why', () => {
    const silent = tabEntries()
      .filter((entry) => entry.files.length === 0 && !entry.why?.trim())
      .map((entry) => entry.tab)
    expect(silent, 'tabs opting out of a source panel with no `why` to show instead').toEqual([])
  })

  /*
   * The note above the code is what tells a reader what to look for, so a
   * file with none is a panel that opens onto unexplained source. Keyed
   * lookups fail silently — `exampleNotes[file]!` would render `undefined` —
   * which is why this is a test and not a type.
   */
  it('gives every example file a note', () => {
    const noted = new Set(keysOf('exampleNotes'))
    const silent = keysOf('exampleFiles').filter((file) => !noted.has(file))
    expect(silent, 'files in `exampleFiles` with no entry in `exampleNotes`').toEqual([])
  })

  /*
   * The direction that catches an example written and then forgotten. The
   * point of reusing the docs directory is that everything in it is a file
   * that runs somewhere a reader can see it.
   */
  it('leaves no example file unreferenced', () => {
    const shown = new Set(tabEntries().flatMap((entry) => entry.files))
    const docsText = readdirSync(DOCS)
      .filter((name) => name.endsWith('.md'))
      .map((name) => readFileSync(resolve(DOCS, name), 'utf8'))
      .join('\n')

    const orphans = exampleFilesOnDisk().filter(
      (file) => !shown.has(file) && !docsText.includes(`examples/${file}`),
    )
    expect(
      orphans,
      `files under ${relative(ROOT, EXAMPLES_DIR)} shown by no demo tab and mounted by no docs page`,
    ).toEqual([])
  })

  it('maps every file a tab names to its own source', () => {
    const offenders = Object.entries(examplesByTab).flatMap(([tab, entry]) =>
      entry.files.filter((file) => {
        const mapped = exampleFiles[file]
        // The plugin trims the same way (`vite-plugin-highlight.ts`, `load`).
        return !mapped || mapped.code !== readFileSync(resolve(EXAMPLES_DIR, file), 'utf8').trimEnd()
      }).map((file) => `${tab}: ${file}`),
    )
    expect(offenders, 'files a tab names that exampleFiles lacks or maps to another file').toEqual([])
  })

  it('renders every recipe from the map', () => {
    const wrapper = mount(RecipesView)
    try {
      const panels = wrapper.findAll('.code-example')
      const shown = panels.map((panel) => panel.get('.code-file').text())
      expect(shown).toEqual(examplesByTab.recipes!.files)
      expect(shown.filter((file) => !(file in exampleFiles))).toEqual([])
      // Each panel opens with its own file's source, not another's and not nothing. A prefix, since
      // the highlighter's text for a long HTML comment is not the file's character for character.
      const squash = (text: string) => text.replace(/\s+/g, '')
      const mismatched = panels.flatMap((panel, index) => {
        const file = shown[index]!
        const body = squash(panel.get('.code-body').text())
        return body.length > 0 && body.startsWith(squash(exampleFiles[file]!.code).slice(0, 200)) ? [] : [file]
      })
      expect(mismatched, 'recipe panels whose body is not their file source').toEqual([])
    } finally {
      wrapper.unmount()
    }
  })
})
