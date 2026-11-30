import { readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * Structural invariants of the preset stylesheet, asserted against its source.
 *
 * These are contracts a rendering test cannot reach: jsdom does not apply the
 * stylesheet, so nothing in the rest of the suite would notice a rule that
 * quietly erases another one. All three failures below were live at some point
 * and were found by reading rather than by a test — which is the argument for
 * writing them down here.
 *
 * Modeled on `tests/apiSurface.spec.ts`: name the offender, never just assert
 * a boolean.
 */

const STYLES = resolve(import.meta.dirname, '../src/components/preset/styles')

interface Rule {
  file: string
  selector: string
  body: string
}

/**
 * Every `selector { … }` in the partitions, comments stripped.
 *
 * Deliberately not a CSS parser. The pattern matches only blocks whose body
 * holds no braces of its own, which means an `@media` wrapper is skipped over
 * rather than mistaken for a rule — the rules inside it are matched on their
 * own, which is what these assertions want.
 */
function rules(): Rule[] {
  const out: Rule[] = []
  for (const file of readdirSync(STYLES).filter((n) => n.endsWith('.css'))) {
    const css = readFileSync(resolve(STYLES, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
    for (const m of css.matchAll(/([^{}]+)\{([^{}]+)\}/g)) {
      out.push({ file, selector: m[1]!.trim().replace(/\s+/g, ' '), body: m[2]! })
    }
  }
  return out
}

/** Declarations of a custom property, as `--name` without the value. */
function declaredProperties(body: string): string[] {
  return [...body.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]!)
}

describe('preset stylesheet', () => {
  /**
   * The cell's `background-image` and `box-shadow` are composed once, out of
   * `--_vtc-` slots, so that six background states and five shadows can coexist
   * without competing on specificity. Both are single properties: a rule that
   * writes one directly does not add to the stack, it replaces the whole thing.
   *
   * This is not hypothetical. The row-state edit stripe used to write
   * `box-shadow` at (0,4,0), which beat the composition at (0,1,0) and erased
   * the cursor ring, both hover rings and the pin shadow on the first cell of
   * every row that carried a state.
   */
  it('composes cell backgrounds and shadows in exactly one place', () => {
    const offenders = rules()
      .filter((r) => /\.vt-t[dh]\b/.test(r.selector))
      .filter((r) => /(^|[;\s])(background-image|box-shadow)\s*:/.test(r.body))
      .filter((r) => !(r.file === 'grid.css' && r.selector === '.vt-th, .vt-td'))
      .map((r) => `${r.file}: ${r.selector}`)

    expect(
      offenders,
      'a rule matching cells writes background-image or box-shadow directly instead of filling a --_vtc- slot, which erases every other layer on those cells',
    ).toEqual([])
  })

  /**
   * `inherit` is not valid inside the `font` shorthand, so the family is its
   * own token: `--vtc-font-family` defaults to `inherit`, and every rule that
   * paints `--vtc-font` follows it with a `font-family` longhand that wins over
   * the family baked into the shorthand. Without that line the table pins
   * `system-ui` while widgets and dialog inherit the app's family.
   */
  it('lets the font family inherit instead of pinning one', () => {
    const all = rules()
    const declaring = all.filter((r) => r.file === 'tokens.css' && /--vtc-font\s*:/.test(r.body))
    expect(declaring.length, 'no rule in tokens.css declares --vtc-font').toBeGreaterThan(0)
    const missingDefault = declaring
      .filter((r) => !/--vtc-font-family\s*:\s*inherit\s*;/.test(r.body))
      .map((r) => `${r.file} ${r.selector}`)
    expect(missingDefault, 'a rule declaring --vtc-font does not declare --vtc-font-family: inherit').toEqual([])

    const painting = all.filter((r) => /font:\s*var\(--vtc-font\)/.test(r.body))
    expect(painting.length, 'no rule paints font: var(--vtc-font)').toBeGreaterThan(0)
    const pinned = painting
      .filter((r) => {
        const at = r.body.search(/font:\s*var\(--vtc-font\)/)
        const after = r.body.slice(at).search(/font-family:\s*var\(--vtc-font-family\)/)
        return after < 0
      })
      .map((r) => `${r.file} ${r.selector}`)
    expect(
      pinned,
      'a rule paints font: var(--vtc-font) without font-family: var(--vtc-font-family) after it, so it pins the shorthand family',
    ).toEqual([])
  })

  /**
   * A `var()` with no value and no fallback is invalid at computed-value time,
   * and takes the whole declaration with it — every sibling layer included. So
   * a slot that is filled somewhere has to be reset on the cell.
   */
  it('resets every layer and shadow slot it fills', () => {
    const composition = rules().find(
      (r) => r.file === 'grid.css' && r.selector === '.vt-th, .vt-td',
    )
    expect(composition, 'the .vt-th, .vt-td composition rule').toBeDefined()
    const reset = new Set(declaredProperties(composition!.body))

    const filled = new Set<string>()
    for (const r of rules()) {
      for (const p of declaredProperties(r.body)) {
        if (/^--_vtc-(layer|shadow)-/.test(p)) filled.add(p)
      }
    }

    expect([...filled].filter((p) => !reset.has(p)).sort()).toEqual([])
  })

  /**
   * The table fills its box only when some column asked for the leftover.
   *
   * `width: 100%` on the table itself is what used to inflate every column
   * proportionally on any table narrower than its box — a declared 120px column
   * rendered at whatever share of the width it happened to be. The fix is one
   * rule sizing the table to its columns and one override behind `[data-fill]`,
   * which `TableGrid` emits only when a `<col>` carries no width. jsdom applies
   * no stylesheet, so nothing else in the suite would notice either half going
   * missing.
   */
  it('lets the table fill its box only behind [data-fill]', () => {
    const widths = rules().filter((r) => /(^|,)\s*\.vt-table\b/.test(r.selector) && /width\s*:/.test(r.body))

    const filling = widths.filter((r) => /width:\s*100%/.test(r.body))
    expect(
      filling.map((r) => r.selector),
      'a .vt-table rule sets width: 100% without [data-fill]; that shares the slack out over every column instead of the one that asked for it',
    ).toEqual(['.vt-table[data-layout=\'fixed\'][data-fill]'])

    const sized = widths.filter((r) => /\[data-layout='fixed'\]/.test(r.selector) && !/data-fill/.test(r.selector))
    expect(
      sized.map((r) => r.body.match(/width:\s*([^;]+)/)![1]!.trim()),
      'the fixed-layout table sets no width of its own, so it inherits the browser\'s and the columns stop meaning px',
    ).toEqual(['0'])
  })

  /**
   * The truncation marker reaches every rule the `ellipsis` keyword does, and
   * only from behind the support test.
   *
   * `text-overflow: <string>` is Firefox-only, so the marker is applied as a
   * second rule rather than in place of the keyword. The guard is not
   * optional: a `var()` that substitutes to a value the browser rejects is
   * invalid at computed-value time, which resets the property to `clip`
   * instead of falling back to the keyword — an unguarded rule would cut text
   * mid-glyph in Chrome with no marker at all. Neither half is visible to
   * jsdom, and a browser that shows the bug is not the one most people run.
   */
  it('applies the truncation marker to every ellipsis rule, behind @supports', () => {
    const selectorsOf = (r: Rule) => r.selector.split(',').map((s) => s.trim())

    const keyword = new Set(
      rules()
        .filter((r) => /text-overflow:\s*ellipsis/.test(r.body))
        .flatMap(selectorsOf),
    )
    const marker = new Set(
      rules()
        .filter((r) => /text-overflow:\s*var\(--vtc-truncation-marker\)/.test(r.body))
        .flatMap(selectorsOf),
    )

    expect(
      [...keyword].filter((s) => !marker.has(s)).sort(),
      'selectors that truncate with the ellipsis keyword and never get the theme\'s marker',
    ).toEqual([])
    expect(
      [...marker].filter((s) => !keyword.has(s)).sort(),
      'selectors given the marker without the keyword fallback underneath, which is nothing at all in Chrome and Safari',
    ).toEqual([])

    const unguarded: string[] = []
    for (const file of readdirSync(STYLES).filter((n) => n.endsWith('.css'))) {
      const css = readFileSync(resolve(STYLES, file), 'utf8')
      // Deliberately not a CSS parser either: blank out each `@supports` body
      // by walking its braces, then any marker still standing is outside one.
      let stripped = css
      for (;;) {
        const at = stripped.indexOf("@supports (text-overflow: '..')")
        if (at === -1) break
        let i = stripped.indexOf('{', at)
        let depth = 0
        for (; i < stripped.length; i++) {
          if (stripped[i] === '{') depth++
          else if (stripped[i] === '}' && --depth === 0) break
        }
        stripped = stripped.slice(0, at) + stripped.slice(i + 1)
      }
      // `var(…)` and not the bare name: `tokens.css` declares the token, and
      // a declaration is not a use.
      if (stripped.includes('var(--vtc-truncation-marker)')) unguarded.push(file)
    }

    expect(
      unguarded,
      'a partition reads --vtc-truncation-marker outside @supports, which resets text-overflow to clip wherever the string form is unsupported',
    ).toEqual([])
  })

  /**
   * Header labels are painted through `--vtc-header-text`, not through the
   * palette's `--vtc-text`.
   *
   * The two are the same colour by default, so this cannot be seen — and the
   * theme spec only proves the token exists and is reachable from TypeScript,
   * never that anything reads it. A rule that goes back to `--vtc-text` would
   * leave `defineTheme({ headerText })` silently doing nothing.
   */
  it('paints header cells and the drag ghost through the header text token', () => {
    const colourOf = (file: string, selector: string) => {
      const rule = rules().find((r) => r.file === file && r.selector === selector)
      expect(rule, `${file}: ${selector}`).toBeDefined()
      return rule!.body.match(/(?:^|[;\s])color:\s*([^;]+)/)?.[1]?.trim()
    }

    expect(colourOf('grid.css', '.vt-th')).toBe('var(--vtc-header-text)')
    expect(colourOf('header.css', '.vt-drag-ghost')).toBe('var(--vtc-header-text)')
  })

  /**
   * Every box the preset lets scroll gets the preset's scrollbar.
   *
   * A scroller that misses `scrollbars.css` renders one browser-default bar in
   * the middle of a themed table — most visibly a light one down the side of a
   * dark table under a light OS, which is the case the tokens exist for. jsdom
   * paints no scrollbar and the demo only shows the OS the reader happens to
   * run, so nothing else here would notice.
   *
   * The check is over selectors rather than elements because that is what the
   * source can be read for: any rule that turns overflow into a scroller has
   * to name a selector `scrollbars.css` also names.
   */
  it('styles the scrollbar of every container it lets scroll', () => {
    const selectorsOf = (r: Rule) => r.selector.split(',').map((s) => s.trim())

    const scrollers = new Set(
      rules()
        .filter((r) => r.file !== 'scrollbars.css')
        .filter((r) => /(^|[;\s])overflow(-[xy])?\s*:\s*(auto|scroll)/.test(r.body))
        .flatMap(selectorsOf),
    )

    const styled = new Set(
      rules()
        .filter((r) => r.file === 'scrollbars.css')
        .filter((r) => /scrollbar-color\s*:/.test(r.body))
        .flatMap(selectorsOf),
    )

    expect(
      [...scrollers].filter((s) => !styled.has(s)).sort(),
      'containers that scroll and keep the browser default scrollbar; add them to scrollbars.css',
    ).toEqual([])
    expect(
      [...styled].filter((s) => !scrollers.has(s)).sort(),
      'selectors given a themed scrollbar that no partition lets scroll',
    ).toEqual([])
  })

  /**
   * The WebKit fallback covers the same set as the standard properties.
   *
   * The two paths never both paint — Chromium ignores `::-webkit-scrollbar`
   * once `scrollbar-color` is set — so a container in one list and not the
   * other is themed in some browsers and not others, which is the failure this
   * file exists to catch by reading.
   */
  it('gives the WebKit fallback the same containers', () => {
    const containers = (predicate: (body: string) => boolean) =>
      new Set(
        rules()
          .filter((r) => r.file === 'scrollbars.css' && predicate(r.body))
          .flatMap((r) => r.selector.split(',').map((s) => s.trim().replace(/(::?[\w-]+)+$/, '')))
          .filter((s) => s !== ''),
      )

    const standard = containers((body) => /scrollbar-color\s*:/.test(body))
    const webkit = containers((body) => !/scrollbar-color\s*:/.test(body))

    expect(
      [...standard].filter((s) => !webkit.has(s)).sort(),
      'containers styled only through the standard properties, so Safari keeps the default bar',
    ).toEqual([])
    expect(
      [...webkit].filter((s) => !standard.has(s)).sort(),
      'containers styled only through ::-webkit-scrollbar, so Firefox keeps the default bar',
    ).toEqual([])
  })

  /**
   * The test above strips every pseudo suffix, so it cannot see a selector that
   * names the right container with the wrong part. That is how the select list
   * came to read `::-webkit-scrollbar` in the track, corner and thumb rules:
   * the container was listed, the bar was sized by it, and its thumb was never
   * styled. Here each WebKit rule keeps its suffix, and has to use one suffix
   * over the containers the standard rule names.
   */
  it('names one pseudo-element per WebKit rule, over the same containers', () => {
    const all = rules().filter((r) => r.file === 'scrollbars.css')
    const standard = all
      .filter((r) => /scrollbar-color\s*:/.test(r.body))
      .flatMap((r) => r.selector.split(',').map((s) => s.trim()))
      .sort()
    const parts = /^(\.[\w-]+)((?::hover)?::-webkit-scrollbar(?:-[a-z]+)?)$/

    for (const rule of all.filter((r) => r.selector.includes('::-webkit-scrollbar'))) {
      const selectors = rule.selector.split(',').map((s) => s.trim())
      const matched = selectors.map((s) => parts.exec(s))
      expect(
        selectors.filter((_, i) => matched[i] === null),
        `selectors in the WebKit rule "${rule.selector.slice(0, 40)}" the pattern cannot read`,
      ).toEqual([])
      const suffixes = [...new Set(matched.map((m) => m![2]!))]
      expect(suffixes, `one rule, several scrollbar parts: ${rule.selector.slice(0, 40)}`).toHaveLength(1)
      expect(
        matched.map((m) => m![1]!).sort(),
        `containers of the WebKit rule ending ${suffixes[0]} differ from the scrollbar-color rule`,
      ).toEqual(standard)
    }
  })

  /**
   * The one class a primitive puts on an element and ships no rule for. Primitives
   * carry no CSS, so a table built from them alone shows the screen-reader text
   * unless its author defines the class; `docs/composing.md` says so, and this
   * keeps that paragraph and the emitters in step. A new emitter is added here
   * and to the docs together.
   */
  it('lists the primitives that need .vt-visually-hidden from the consumer', () => {
    const dir = resolve(import.meta.dirname, '../src/components/primitives')
    const emitters = readdirSync(dir)
      .filter((n) => n.endsWith('.vue'))
      .filter((n) => readFileSync(resolve(dir, n), 'utf8').includes('vt-visually-hidden'))
      .map((n) => n.replace(/\.vue$/, ''))
      .sort()

    expect(emitters).toEqual(['AsyncSelect', 'CellEditor', 'TablePagination'])

    const composing = readFileSync(resolve(import.meta.dirname, '../docs/composing.md'), 'utf8')
    expect(composing).toContain('.vt-visually-hidden')
    expect(
      emitters.filter((n) => !composing.includes(n)),
      'emitters docs/composing.md does not name',
    ).toEqual([])
  })

  /**
   * The theme is settable from one place. A rule elsewhere that assigns a
   * public `--vtc-` token outranks whatever the consumer wrote on
   * `.vt-datatable`, so the token stops being a knob and starts being a lie —
   * which is what the idle cursor ring did to `--vtc-cursor-border-color`
   * before it was resolved through a `--_vtc-` slot instead.
   *
   * The palettes under `styles/themes/` are the one sanctioned exception, and
   * they are not an exception to the point: a preset re-states the nine
   * literals every other token derives from and nothing else, which is the
   * consumer's own switch rather than a rule that outranks it. They are out of
   * reach here — `rules()` does not descend into the directory — and are held
   * to that shape by `tests/themePresets.spec.ts` instead.
   */
  it('keeps the teleported layers above the in-table ladder and at the overlay layer', () => {
    const names = ['pinned', 'sticky', 'sticky-pinned', 'drop', 'overlay', 'popover', 'ghost']
    const body = rules()
      .filter((r) => r.file === 'scales.css')
      .map((r) => r.body)
      .join('\n')
    const z: Record<string, number> = {}
    for (const name of names) {
      const match = new RegExp(`--vtc-z-${name}\\s*:\\s*(\\d+)\\s*;`).exec(body)
      expect(match, `--vtc-z-${name} is not declared as an integer in scales.css`).not.toBeNull()
      z[name] = Number(match![1])
    }

    expect(z.popover, '--vtc-z-popover must be at the 9999 overlay layer').toBeGreaterThanOrEqual(9999)
    expect(z.ghost, '--vtc-z-ghost must stay above --vtc-z-popover').toBeGreaterThan(z.popover!)
    const ladder = ['pinned', 'sticky', 'sticky-pinned', 'drop', 'overlay', 'popover']
    for (let i = 1; i < ladder.length; i++) {
      const lower = ladder[i - 1]!
      const upper = ladder[i]!
      expect(z[lower], `--vtc-z-${lower} must be below --vtc-z-${upper}`).toBeLessThan(z[upper]!)
    }
  })

  it('declares public tokens only in the two theme partitions', () => {
    const offenders: string[] = []
    for (const r of rules()) {
      if (r.file === 'tokens.css' || r.file === 'scales.css') continue
      for (const p of declaredProperties(r.body)) {
        if (p.startsWith('--vtc-')) offenders.push(`${r.file}: ${r.selector} sets ${p}`)
      }
    }

    expect(
      offenders,
      'a partition assigns a public --vtc- token; compute into a --_vtc- slot instead, so the token stays the consumer\'s to set',
    ).toEqual([])
  })

  it('keys no rule on an aria-* attribute; state is data-*', () => {
    const hits = rules().filter((r) => r.selector.includes('[aria-'))
    expect(hits.map((r) => `${r.file}: ${r.selector}`)).toEqual([])
  })

  it('marks an invalid condition bound with an existing token', () => {
    const all = rules()
    const hits = all.filter(
      (r) => r.file === 'filters.css' && r.selector === ".vt-condition-value[data-invalid]",
    )
    expect(hits, 'filters.css needs exactly one invalid-bound rule').toHaveLength(1)

    const declared = new Set(
      all.filter((r) => r.file === 'scales.css' || r.file === 'tokens.css').flatMap((r) => declaredProperties(r.body)),
    )
    const read = [...hits[0]!.body.matchAll(/var\((--vtc-[\w-]+)/g)].map((m) => m[1]!)
    expect(read).toContain('--vtc-danger')
    expect(read.filter((n) => !declared.has(n))).toEqual([])
  })

  /**
   * Four pairs of rules have equal specificity, so source order alone decides which wins, and
   * `table.css` says the risk is a split that moves one side into another partition. Nothing else
   * here would notice: each rule still exists, it just stops winning. A selector counts as a rule's
   * when it equals one item of the rule's selector list, exactly, so a longer selector that merely
   * contains it does not.
   */
  it('keeps the four same-specificity pairs in one file, in order', () => {
    const pairs = [
      { file: 'grid.css', before: '.vt-th:not(:last-child)', after: '.vt-th[data-band-edge]', why: 'band edge repaints the column separator' },
      { file: 'grid.css', before: '.vt-td:not(:last-child)', after: '.vt-td[data-band-edge]', why: 'band edge repaints the column separator' },
      { file: 'grid.css', before: '.vt-tbody .vt-tr:nth-child(odd) .vt-td', after: ".vt-tbody .vt-tr[data-parity='odd'] .vt-td", why: 'data-parity overrides the DOM position' },
      { file: 'grid.css', before: '.vt-tbody .vt-tr:nth-child(even) .vt-td', after: ".vt-tbody .vt-tr[data-parity='even'] .vt-td", why: 'data-parity overrides the DOM position' },
      { file: 'editing.css', before: '.vt-tr[data-row-state] > .vt-td:first-child', after: ".vt-tr[data-row-state='error'] > .vt-td:first-child", why: 'the error stripe overrides the generic one' },
      { file: 'header.css', before: '.vt-th[data-reorderable]', after: '.vt-th[data-sortable]', why: 'sortable cursor overrides the reorder one' },
    ]
    const all = rules()
    const matches = (r: Rule, selector: string) => r.selector.split(',').some((item) => item.trim() === selector)
    const offenders: string[] = []
    for (const { file, before, after, why } of pairs) {
      const inFile = all.filter((r) => r.file === file)
      const beforeAt = inFile.map((r) => matches(r, before)).lastIndexOf(true)
      const afterAt = inFile.findIndex((r) => matches(r, after))
      if (beforeAt === -1 || afterAt === -1) offenders.push(`${file}: ${beforeAt === -1 ? before : after} missing from ${file}`)
      else if (afterAt < beforeAt) offenders.push(`${file}: ${after} must follow ${before} (${why})`)
    }
    expect(offenders, 'a same-specificity pair whose later rule no longer comes later').toEqual([])
  })

  /**
   * The table in `## State hooks` is the consumer's list of what to key on, and
   * a hook added to a partition without a row there is invisible.
   */
  it('documents every attribute a preset rule keys on', () => {
    const used = new Set<string>()
    for (const r of rules()) for (const m of r.selector.matchAll(/\[((?:data|aria)-[\w-]+)/g)) used.add(m[1]!)
    const docs = readFileSync(resolve(import.meta.dirname, '../docs/styling.md'), 'utf8')
    // Only the hooks section counts: a name backticked in prose elsewhere is not a row in the table.
    const section = docs.split(/^## /m).find((part) => part.startsWith('State hooks')) ?? ''
    const missing = [...used].filter((name) => !section.includes(`| \`${name}\` |`)).sort()
    expect(missing, 'an attribute the preset styles that docs/styling.md does not list').toEqual([])
  })
})
