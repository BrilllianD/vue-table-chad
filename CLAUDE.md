# vue-table-chad

Headless table primitives for Vue 3, published to npm as `@brillliand/vue-table-chad`. The point
of the project is a universal table with a flexible config that **renders fast, without much
overhead** — so performance is a correctness property here, not a nice-to-have.

Open work lives in the `yman` tracker (`.yman/`, a git worktree on `refs/yman/local`, excluded from
the code tree, synced to `refs/tasks/main` on origin — see **Tasks** below) and nowhere else; what
has shipped is read from the git history. This file is the standing contracts, each stated once.
The reasoning behind one lives in the
directory-scoped file next to the code it governs, which loads when you open that directory:

| File | Governs |
| --- | --- |
| [`src/core/CLAUDE.md`](src/core/CLAUDE.md) | the layer rule, query-field dependence, the two pipeline habits, `noUncheckedIndexedAccess`, `theme.ts` |
| [`src/components/primitives/CLAUDE.md`](src/components/primitives/CLAUDE.md) | zero CSS, standalone rendering, optional vs required context |
| [`src/components/preset/CLAUDE.md`](src/components/preset/CLAUDE.md) | the stylesheet's two hazards, theme plumbing, column-width measurement |
| [`bench/CLAUDE.md`](bench/CLAUDE.md) | the fixtures, the two traps, what the bench argued against |
| [`RELEASING.md`](RELEASING.md) | the pre-release checklist and the packaging decisions |
| [`Makefile`](Makefile) | `make pack` / `pack-check` / `release-check` — the checklist's commands, runnable |
| [`docs/nav.ts`](docs/nav.ts) | the one source for the README docs index, the VitePress sidebar and the demo links — `tests/docsIndex.spec.ts` guards it |

Knowledge base: ~/mem/projects/packages/README.md (search: qmd search "<terms>" -c mem -n 8). Read it before non-trivial work; record decisions there.

## Commands

```bash
pnpm test          # vitest run: unit (happy-dom, TZ America/Los_Angeles) and browser (system Chromium; E2E_CHROMIUM overrides)
pnpm test --project unit   # no browser needed
pnpm test <name>   # one file, e.g. pnpm test sorting
pnpm typecheck     # vue-tsc --noEmit
pnpm lint          # eslint — gates in CI
pnpm bench         # vitest bench over bench/**
pnpm build         # typecheck + vite lib build -> dist/
pnpm size          # bundle-size budget over dist/ — gates in CI
pnpm docs:api      # regenerate demo/src/data/apiReference.ts from src/ doc comments
pnpm demo          # http://localhost:5174 — every feature one view each
pnpm dev           # http://localhost:5173 — the smaller playground
pnpm build:site    # docs + demo as published -> docs/.vitepress/dist/
pnpm build:docs    # the demo, folded into one self-contained page
make pack          # build + size + npm pack -> the installable tarball
```

Node 24 (`.nvmrc`). pnpm, not npm.

## Tasks

The work queue is `yman`, not a file. `.yman/` is a linked worktree on `refs/yman/local`, listed in
`.git/info/exclude` so the code tree stays clean, and published to `refs/tasks/main` on origin — a
ref outside `refs/heads/`, so CI and the branch pickers never see it. Every clone runs `yman init`
once (it adds the fetch refspec and adopts the published history); after that:

```bash
yman ls -n 10 --assignee -                        # pick: unassigned, best priority first
yman show <id> -n 3                               # read: header, body, last 3 comments
yman sync                                         # before a status change: take in other clones' work
yman set <id> --status doing -a <me> -m "on it"   # claim: status, assignee, note, one commit
yman done <id> -m "<sha>: what changed" && yman sync   # close, point at the commit, publish
yman add "Title" -m "body" --relate <id>          # follow-up, linked to its parent
```

Never `edit` or `-e` — both open an editor; change a body with `yman set <id> --body "..."`. `rm`
needs `-f`. Asked for the task list: `yman ls -l -n 20`, rendered as a table (P ID Status Title
Tags), then `show <id> -n 0` the best one to three and recommend one. Statuses are `todo`, `doing`,
`blocked` (waits on another open task — the body says `Waits on #<id>` and the task relates to it,
so `yman ls --related <id>` finds what a close unblocks), `deferred` (a decision recorded so it is
not rediscovered as an oversight), `done` and `cancelled`. Every task carries a **Done when**, so
whether it can be closed has an answer.

## The three layers, and the rules between them

```
src/core/         composables and pure functions — NO components, NO DOM
src/components/primitives/   headless, slot-driven — NO CSS of their own
src/components/preset/       DataTable + table.css, assembled from primitives
```

These are contracts, not conventions:

- **`core/` imports nothing from `components/`.** The demo's "Core only" view proves it.
- **Primitives ship no stylesheet.** Class names and `data-*` attributes and nothing else; using only
  primitives must pull in zero CSS.
- **Every primitive works standalone.** Given explicit props, it renders with no `<TableRoot>` above
  it. `requireTableContext(name)` marks the ones that are the exception.
- **The preset owns the theme.** Two hazards guard `table.css`, and `tests/presetStyles.spec.ts`
  enforces both against the source, since jsdom applies no CSS.

## Performance invariants

`tests/invalidation.spec.ts` wraps the five dataset-wide functions — `filterRows`, `sortRows`,
`countGroups`, `flattenGroups`, `aggregateGroups` — and asserts what each interaction is allowed to
move. Treat a failure there as a broken feature, not a slow one.

- **Paging redoes nothing.** No filter pass, no sort pass. Stages depend on query *fields*, never on
  the query object — see `src/core/CLAUDE.md` for why that is the whole trick.
- **These never reach the pipeline at all:** column layout (resize, pin, reorder), selection,
  folding a header band, the cell cursor (a clamped move writes no position; it still makes a focus request), collapsing a group
  (`buildGroupTree` / `flattenTree` are separate; only the second reads collapse state), and editing
  up to the moment a save succeeds — an open draft, typing, a failed validation and a rejected save
  all leave the dataset alone. A save that *succeeds* does redo the pipeline, exactly once. `optimistic` mode is the stated
  exception: one pass when the edit is applied, one more when the server returns a different row or
  when a failed or cancelled save rolls it back.
- **Scrolling a virtual window redoes nothing.** A scroll that does not move the window propagates
  nothing at all — `start` and `end` are floored integers. This matters more than the paging
  equivalent it mirrors: `virtual` is a page size of *everything*, so each pass it must not trigger
  would run over the whole dataset.
- **Work that *is* asked for still happens.** Changing the sort must re-sort, exactly once. An
  invariant suite that only says "do less" is satisfied by a table that does nothing.

Two habits keep the pipeline honest, both argued out with their numbers in `src/core/CLAUDE.md`:
**Derive per row, not per comparison**, and **Row data belongs in a `shallowRef`**.

## Benchmarks

`bench/BASELINE.md` holds the numbers, including the trims the bench argued **against**. Read
`bench/CLAUDE.md` before adding one; two traps there will otherwise swamp the signal.

## Conventions

- Comments explain *why*, and especially why the obvious alternative is wrong. The existing code is
  dense with this; match it rather than stripping it.
- Public API changes go through `src/index.ts`. Every export carries a doc comment on its
  **declaration** whose first paragraph reads as a one-line summary; `pnpm docs:api` harvests those
  into `demo/src/data/apiReference.ts` and a test fails if the committed copy differs, so the summary
  is written once in `src/` and never in the demo. The generator rejects a first paragraph shorter
  than 20 characters or longer than 160 (`MAX_SUMMARY_LENGTH`); the rationale goes in the paragraph
  after it. Every *value* export except a `@deprecated` one
  must also be imported from the package by a file under `demo/src` or `playground/` and used there
  (`noUnusedLocals` catches a dead import); a name in a view's `:api` list does not count —
  **`tests/apiSurface.spec.ts` names the offender: demonstrate it, or stop exporting it.** Types are
  exempt; a type cannot be used in a view visibly.
  `tests/publicApi.spec.ts` snapshots part of the surface `RELEASING.md` calls breaking (exports,
  props and their defaults, emits, slots, exposed members, label keys, `--vtc-*` names). It is a
  floor: a diff there is a surface change, updated with `pnpm test publicApi -u` in the same commit,
  but a clean diff does not mean "not breaking". Check by hand what it cannot see: composable
  options and return members, a prop, slot prop, emit payload, exposed member or type export
  retyped narrower, a changed object or array default, the members of a `[dynamic]` slot family,
  `.vt-` classes and `data-*` attributes, `exports` subpaths, the `vue` peer floor. The
  `RELEASING.md` list decides whether the `CHANGELOG.md` bullet starts `**Breaking:**`.
- **One task, one commit.** No batching, no work-in-progress commits spanning tasks. `pnpm test`
  green, `pnpm typecheck` and `pnpm lint` clean before each. A task whose done-when is not met does not get
  committed; it gets finished, or split into a smaller task that is complete. The subject names the
  task by its yman id, in the imperative mood the history already uses — `#16: Make the locale
  configurable` — with the body saying what was wrong. Commits before October 2026 name the
  `TASKS.md` ids the tracker replaced (`F27:`, `T3:`); they read the same way.
  A commit that changes what the package ships adds its `CHANGELOG.md` bullet under
  `## Unreleased`.
- **The tracker is kept current as the work moves, not after it.** `yman start <id>` when starting,
  `yman done <id> -m "<sha>: …"` right after the commit lands, `yman sync` after both. The commit
  is the record; a closed task is filed under `.yman/done/` and never edited again. New work gets a
  `yman add` with an explicit **Done when**. A decision reached while finishing a task goes to
  **Settled decisions** below or to the nested file for the directory it governs — not into the
  closed task's body.

## Settled decisions

Answered once. Reopen one only with a reason, and rewrite the entry rather than leaving both. The
theme and column-width decisions live in `src/components/preset/CLAUDE.md`, the packaging ones in
`RELEASING.md`; what is left here is cross-cutting.

- **Theme custom properties are `--vtc-`, classes stay `.vt-`.** One character apart on purpose: the
  properties needed a prefix far enough from a consumer's own `--vt-*` to stop colliding, and the
  classes are a separate public surface — ~200 assertions across 11 spec files, plus
  `docs/styling.md` teaching `.vt-th[data-sorted]` as a styling hook — so renaming them is its own
  decision and has not been taken.
- **One dropdown, and its classes are `.vt-select-*`.** `StaticSelect` and `AsyncSelect` are the same
  panel over two sources, so the classes name the control rather than where its options came from;
  `.vt-asyncselect-*` was renamed rather than aliased, because two names for one thing outlive
  whoever remembers why. That is a change to the public class surface and the exception the entry
  above describes: it was taken because nothing outside two CSS partitions and three spec files
  referenced those names, and no page of `docs/` taught one.
- **A lint rule that is wrong gets a disable with its reason; code that is wrong gets fixed.** The
  distinction is the one the lint sweep turned on. Three rules fire on deliberate patterns and are suppressed in
  place with the why beside them — `vue/no-dupe-keys` and `vue/no-mutating-props` both predate
  `<script setup>`, and a bare `revision.value` in `useVirtualRows.ts` is the dependency, not dead
  code — while `vue/multi-word-component-names` is off for `docs/**`, whose files are documentation
  artefacts named to pair with the pages beside them. The one real finding, three components
  registered but unused in a trimmed excerpt, was deleted rather than silenced. `pnpm lint` gates in
  CI on the strength of that: a suppression nobody can read the reason for is how a check goes
  known-red again.
- **The site is published from GitHub, the gates stay on Bitbucket.**
  `.github/workflows/pages.yml` is the only GitHub workflow and it deploys `pnpm build:site` —
  VitePress docs at the root, the demo under `/demo/`, both prefixed with the repo name — to
  https://brillliand.github.io/vue-table-chad/. It fires on every push to `main`, keeping
  `workflow_dispatch` beside it for a republish without a commit: the site tracks `main`, not the
  releases, because a landed docs fix missing from the site is the failure that actually happens and
  it is quieter than a stale page. Publishing is not gating — `bitbucket-pipelines.yml` stays the one
  list of gates, un-mirrored, and it passes judgement after the fact whichever way the site went. The base prefix is passed
  through the environment (`DOCS_BASE`, `DEMO_BASE`) rather than written into either config, because
  `pnpm demo`, `pnpm docs:dev` and `demo/inline.mjs` all serve from `/`. **`build:docs` is kept**
  even though a real host now exists: it targets a Claude Artifact, whose CSP blocks every external
  request, so it inlines what Pages serves as assets. Two files, two hosts.
- **The theme is two tiers, plus machinery marked as machinery.** `styles/scales.css` holds the
  values, `styles/tokens.css` the roles built out of them, a leading underscore means machinery.
  `src/core/theme.ts` is the same list in TypeScript, checked against both partitions by
  `tests/theme.spec.ts`.
- **A keyboard column move stays inside its pin group.** `Alt` + `←`/`→` on a header stops at the
  pin boundary and never pins or unpins: pinning is an explicit menu action, and a key press has no
  drop target to show the change on. A pointer drop is the deliberate exception — landing on a
  pinned column adopts its side, because otherwise the reorder would be invisible
  (`applyColumnMove` in `src/core/useTable.ts`; the keyboard guard is `moveColumnBy` beside it).

## What not to relearn

- **`it.fails` is the right ratchet.** Vitest fails an `it.fails` that starts passing, so an
  invariant written before its fix demands to be updated rather than quietly ratifying whatever the
  code does later. A skip would just rot.
- **The bench also argues *against* work.** Three trims the Phase 1 plan listed were measured and
  turned out to be noise. `bench/BASELINE.md` records them as decisions.
- **`v-memo` is settled, not deferred.** No effect inside a `v-for`; through a slot outlet it shares
  one `_cache` across every invocation; and in the one shape where it *would* work — a per-row
  component — it reuses the whole vnode, slots included, freezing whatever the caller's own
  `cell:<id>` slots close over. Windowing then leaves ~30 rendered rows for it to save anything on.

## Verification

**Per push, by CI** — `bitbucket-pipelines.yml` is the list, and all of it gates except one step:
`pnpm bench` on a shared runner is a trend to read rather than a threshold to fail. The same step
also builds the site (`pnpm build:site`) and the standalone page (`pnpm build:docs`), so a branch
that breaks either is red before Pages publishes it — about a minute per pipeline, bought on
purpose; publishing itself stays on GitHub and ungated.

**Per task, locally**
- `pnpm test`, `pnpm typecheck` and `pnpm lint` — the same CI gates, before the commit rather than
  after.
- `pnpm bench` — before/after against [`bench/BASELINE.md`](bench/BASELINE.md). This is the part CI
  cannot do for you.
- `tests/invalidation.spec.ts` — the perf invariants hold. A failure there is a broken feature, not
  a slow one.
- `make consumer-check` — for anything that touches `exports`, a theme file or
  `scripts/copy-themes.ts`: it resolves `style.css` and a theme subpath to files on disk, which no
  unit test can see.

**End to end**
- `pnpm demo` → **Performance** view: page through, search, toggle groups, push the page size to
  5000. Foreground the tab; it refuses to measure a hidden one. When the *number* is the point rather
  than the behaviour, run `pnpm build:demo` served from `demo/dist` instead.
- Walk every demo view. **Composed** and **Core only** exercise the primitives and pure functions
  directly and are the best canaries for a render-layer change. `tests/demoViews.spec.ts` already
  mounts every tab under fake timers and fails on a warning, an error or a leaked timer; the walk
  covers what happy-dom cannot render — layout, scrolling, drag, focus.
- `pnpm build` and `pnpm build:docs` clean.

**Before a release** — see [`RELEASING.md`](RELEASING.md).
