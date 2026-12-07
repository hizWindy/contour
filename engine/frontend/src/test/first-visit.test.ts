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
  })

  it("has Finance's menu entry and card frame, and none of its pages or hooks (PLAN-V35 T2-3)", () => {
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
    ]) {
      expect(files, late).not.toContain(late)
    }
  })

  it.each(KEPT_OUT)('takes no part through %s', (index) => {
    const through = [...graph.entries()]
      .filter(([, found]) => found.some((path) => slashes(path) === index))
      .map(([file]) => slashes(file))
    expect(through).toEqual([])
  })
})
