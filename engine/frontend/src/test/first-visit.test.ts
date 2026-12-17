import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, relative, sep } from 'node:path'
import { describe, expect, it } from 'vitest'

/*
  Keeps the first visit small (engine/AGENTS.md, "Keep the first visit small"). It follows the
  static imports from main.tsx, as the build does: an `import type` and an `import()` that loads a
  page late don't count. A file in the first visit takes a module's parts from their own files, not
  from its index, or the build puts every part of it there: PLAN-V17 T3-5's PushView, and PLAN-V33's
  Assistant tabs, whose one TabIndicator brought about 27 kB of motion parts into the first visit.
  `node scripts/bundle-report.js` measures the bytes; this only guards the indexes.
*/

const SRC = join(import.meta.dirname, '..')

/** Indexes the first visit must not import (each says so in its own notes). */
const KEPT_OUT = ['components/motion/index.ts', 'components/bottom-sheet/index.ts']

/** `import … from '…'`, `import '…'` and `export … from '…'`, but not `import type` or `export type`. */
const STATIC_IMPORT = /^\s*(?:import|export)\s+(?!type\b)(?:[^'";]*?\sfrom\s+)?['"]([^'"]+)['"]/gm

function resolveImport(from: string, spec: string): string | null {
  let base: string
  if (spec.startsWith('@/')) base = join(SRC, spec.slice(2))
  else if (spec.startsWith('.')) base = join(dirname(from), spec)
  else return null // a package
  for (const candidate of [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    join(base, 'index.ts'),
    join(base, 'index.tsx'),
  ]) {
    if (/\.tsx?$/.test(candidate) && existsSync(candidate)) return candidate
  }
  return null // CSS, JSON, `?raw` and other files the build handles on its own
}

function firstVisit(): Map<string, string[]> {
  const imports = new Map<string, string[]>()
  const queue = [join(SRC, 'main.tsx')]
  while (queue.length > 0) {
    const file = queue.pop()
    if (file === undefined || imports.has(file)) continue
    const code = readFileSync(file, 'utf8')
    const found = [...code.matchAll(STATIC_IMPORT)]
      .map((match) => resolveImport(file, match[1] ?? ''))
      .filter((path): path is string => path !== null)
    imports.set(file, found)
    queue.push(...found)
  }
  return imports
}

const slashes = (full: string): string => relative(SRC, full).split(sep).join('/')

describe('the first visit', () => {
  const graph = firstVisit()

  it('follows main.tsx through the shell and the Home cards', () => {
    const files = [...graph.keys()].map(slashes)
    expect(files).toContain('modules.ts')
    expect(files).toContain('shell/app-frame.tsx')
    expect(files).toContain('apps/assistant/tabs.tsx')
    // A page that loads late stays out of it.
    expect(files).not.toContain('apps/assistant/today/index.tsx')
    // Ops (PLAN-V35 T4-3) brings its menu entry and its few words, and nothing else: its page, its
    // hooks, its status line and its Ctrl+K entry all load late.
    expect(files).toContain('apps/ops/module.tsx')
    expect(files).toContain('apps/ops/names.ts')
    expect(files.filter((file) => file.startsWith('apps/ops/')).sort()).toEqual([
      'apps/ops/module.tsx',
      'apps/ops/names.ts',
    ])
    expect(files).not.toContain('api/hooks/ops.ts')
  })

  it('has Calendar’s module and its Home card’s frame, and none of what Calendar loads late', () => {
    // PLAN-V35 T6-9: the hooks, the week view, the time zone code, the Home card's lines and the
    // profile menu's rows come with what uses them (`apps/calendar/parts.ts`).
    const files = [...graph.keys()].map(slashes)
    for (const first of ['module.tsx', 'parts.ts', 'home-card.tsx', 'home-shape.ts', 'words.ts']) {
      expect(files).toContain(`apps/calendar/${first}`)
    }
    const calendar = files.filter(
      (file) => file.startsWith('apps/calendar/') || file === 'api/hooks/calendar.ts',
    )
    expect(calendar.sort()).toEqual([
      // Home's "Book a meeting" is a link only: the booking card comes with the tab (T6-4).
      'apps/calendar/book-action.tsx',
      'apps/calendar/home-card.tsx',
      'apps/calendar/home-shape.ts',
      'apps/calendar/module.tsx',
      'apps/calendar/parts.ts',
      'apps/calendar/words.ts',
    ])
  })

  it("has Finance's menu entry and card frame, and none of its pages or hooks (PLAN-V35 T2-3, T3-4)", () => {
    const files = [...graph.keys()].map(slashes)
    expect(files).toContain('apps/finance/module.tsx')
    expect(files).toContain('apps/finance/names.ts')
    expect(files).toContain('apps/finance/home-card.tsx')
    for (const late of [
      'api/hooks/finance.ts',
      'apps/finance/claims/index.tsx',
      'apps/finance/approve/index.tsx',
      'apps/finance/home-lines.tsx',
      'apps/finance/links.tsx',
      'apps/finance/summary.tsx',
      'apps/finance/prefetch.ts',
      'apps/finance/address.ts',
      'apps/finance/words.ts',
      // Card coding (T3-4): its page, its hooks, its words and its report all load late.
      'api/hooks/finance-card.ts',
      'apps/finance/card/index.tsx',
      'apps/finance/card/address.ts',
      'apps/finance/card/words.ts',
      'apps/dashboards/card-coding-view.tsx',
    ]) {
      expect(files, late).not.toContain(late)
    }
  })

  it("has none of the Strategy meeting's design kit or the shared tile (PLAN-V38 T1-4, choice 39)", () => {
    // The kit, its icons (choice 35) and the tile load with the pages that use them.
    const files = [...graph.keys()].map(slashes)
    expect(files.filter((file) => file.startsWith('apps/strategy-meeting/kit/'))).toEqual([])
    expect(files.filter((file) => file.startsWith('components/tile/'))).toEqual([])
  })

  it("has the Strategy meeting's menu entry and its words, and none of its pages or hooks (PLAN-V38 T1-1)", () => {
    // Its pages, its Home card, its menu count, its Now words, its Ctrl+K entries (Part 7) and
    // its hook all load late.
    const files = [...graph.keys()].map(slashes)
    expect(files.filter((file) => file.startsWith('apps/strategy-meeting/')).sort()).toEqual([
      'apps/strategy-meeting/module.tsx',
      'apps/strategy-meeting/names.ts',
    ])
    expect(files).not.toContain('api/hooks/strategy-meeting.ts')
  })

  it.each(KEPT_OUT)('takes no part through %s', (index) => {
    const through = [...graph.entries()]
      .filter(([, found]) => found.some((path) => slashes(path) === index))
      .map(([file]) => slashes(file))
    expect(through).toEqual([])
  })
})
