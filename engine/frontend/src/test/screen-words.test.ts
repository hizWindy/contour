// @vitest-environment node
/**
 * No message the website can show holds a command, a settings file, a local address or a code
 * file's name (PLAN-V15 "Words for errors", T2-3). Those belong in the backend's log, under the
 * request id, never on screen: a salesperson can do nothing with "uv run engine serve".
 *
 * It reads every source file the app is built from, and checks each piece of text in it: string
 * literals, template text and JSX text. Comments and import paths are code, not screen text, so
 * they are skipped. Tests, test helpers and the generated API types are not part of the app.
 *
 * The same reading checks a name that changed: the Dashboards tab is Reporting, and each of its
 * modules is a report (PLAN-V31 choice 22). So "Dashboard" is caught anywhere, and "dashboard" in
 * any text with a space: words a person reads. A lone lowercase word is code: the API's paths and
 * the ticks keep `dashboards`, and so do Ctrl+K's keywords, so "dashboard" still finds Reporting.
 *
 * It also checks that AI work never says "Loading" (PLAN-V31 T2-3, choice 15): AI's work has its
 * five verbs (Researching, Reviewing, Writing, Checking, Reading), and "Loading" stays for plain
 * data, like "Loading the deals.". Each page's own test checks its piece while AI works.
 *
 * And that a deal's rating is in plain words (PLAN-V32 T1-1, choices 8 and 9): Off track, Needs a
 * look and On track, never Red, Amber or Green. The codes stay where nobody reads them, so a lone
 * lowercase `red` is code (the API, the address, Ctrl+K's keywords), and words with a space are
 * words a person reads.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'

const SRC = join(import.meta.dirname, '..')

/** What never goes on screen, and how to spot it. */
const FORBIDDEN: readonly { what: string; pattern: RegExp }[] = [
  {
    what: 'a command',
    pattern:
      /\b(uv run|npm (run|ci|install)|npx |docker( |-)compose|pytest|alembic|python -m|pg_dump|psql )/i,
  },
  { what: 'the settings file', pattern: /(^|[\s("'`])\.env\b|engine\/\.env/ },
  { what: 'a local address', pattern: /\blocalhost\b|127\.0\.0\.1|\[::1\]|:5173\b|:8000\b/ },
  {
    what: "a setting's own name",
    pattern: /\b[A-Z][A-Z0-9]+(?:_[A-Z0-9]+)+\b/,
  },
  { what: "a code file's name", pattern: /\b[\w-]+\.(py|tsx?|ya?ml|toml|sh|ps1)\b/ },
]

/** Files the app isn't built from. */
function isAppSource(path: string): boolean {
  return (
    /\.(ts|tsx)$/.test(path) &&
    !/\.test\.(ts|tsx)$/.test(path) &&
    !path.endsWith('.d.ts') &&
    !path.startsWith('test/')
  )
}

function collect(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name)
    return entry.isDirectory() ? collect(full) : [relative(SRC, full).split(sep).join('/')]
  })
}

/** An import or export path, or `import('...')`: code, not words. */
function isModulePath(node: ts.Node): boolean {
  const parent = node.parent
  return (
    ts.isImportDeclaration(parent) ||
    ts.isExportDeclaration(parent) ||
    ts.isExternalModuleReference(parent) ||
    (ts.isCallExpression(parent) && parent.expression.kind === ts.SyntaxKind.ImportKeyword) ||
    (ts.isCallExpression(parent) &&
      ts.isPropertyAccessExpression(parent.expression) &&
      parent.expression.getText() === 'vi.mock')
  )
}

interface Text {
  file: string
  line: number
  text: string
}

/** Every piece of text in one file that could reach the screen. */
function textsOf(file: string): Text[] {
  const source = ts.createSourceFile(
    file,
    readFileSync(join(SRC, file), 'utf8'),
    ts.ScriptTarget.Latest,
    true,
    file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  )
  const found: Text[] = []
  const visit = (node: ts.Node): void => {
    let text: string | null = null
    if (
      (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) &&
      !isModulePath(node)
    ) {
      text = node.text
    } else if (ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) {
      text = node.text
    } else if (ts.isJsxText(node)) {
      text = node.text
    }
    if (text?.trim()) {
      const { line } = source.getLineAndCharacterOfPosition(node.getStart())
      found.push({ file, line: line + 1, text })
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
  return found
}

const files = collect(SRC).filter(isAppSource).sort()

describe('the words on screen (PLAN-V15 T2-3)', () => {
  it('reads the app', () => {
    expect(files.length).toBeGreaterThan(100)
    expect(files).toContain('api/words.ts')
    expect(files).toContain('components/support-details.tsx')
    const words = textsOf('api/words.ts').map(({ text }) => text)
    expect(words).toContain("You're offline")
    expect(textsOf('components/support-details.tsx').map(({ text }) => text.trim())).toContain(
      'Details for support',
    )
  })

  it.each(FORBIDDEN)('never show $what', ({ pattern }) => {
    const hits = files
      .flatMap(textsOf)
      .filter(({ text }) => pattern.test(text))
      .map(({ file, line, text }) => `${file}:${String(line)} ${JSON.stringify(text.trim())}`)
    expect(hits).toEqual([])
  })

  it('catches each kind in a sample', () => {
    const samples = [
      'Check that it is running (uv run engine serve).',
      'Add the key to engine/.env.',
      'Open the site at http://localhost:5173.',
      'Turn on HUBSPOT_WRITE_ENABLED.',
      'See criteria.yaml.',
    ]
    for (const [index, { pattern }] of FORBIDDEN.entries()) {
      expect(pattern.test(samples[index] ?? ''), FORBIDDEN[index]?.what).toBe(true)
    }
  })
})

describe('the name of the Reporting tab (PLAN-V31 choice 22)', () => {
  /** The old name with a capital anywhere, or in any case in words with a space. */
  function saysOldName(text: string): boolean {
    return /\bDashboards?\b/.test(text) || (/\s/.test(text.trim()) && /\bdashboards?\b/i.test(text))
  }

  it('catches the old name in words, and leaves code and Ctrl+K’s keywords alone', () => {
    expect(saysOldName('Go to Dashboards.')).toBe(true)
    expect(saysOldName('Dashboard')).toBe(true)
    expect(saysOldName('No dashboards to show you yet')).toBe(true)
    expect(saysOldName('This dashboard answers')).toBe(true)
    // Ctrl+K's keywords, a tick, an API path, a part's name and a type's name.
    for (const code of ['dashboard', 'dashboards', 'dashboards.bd', '/dashboards/star']) {
      expect(saysOldName(code), code).toBe(false)
    }
    expect(saysOldName('dashboard-body')).toBe(false)
    expect(saysOldName('DashboardsOut')).toBe(false)
  })

  it('never shows its old name, and never calls a report a dashboard', () => {
    const hits = files
      .flatMap(textsOf)
      .filter(({ text }) => saysOldName(text))
      .map(({ file, line, text }) => `${file}:${String(line)} ${JSON.stringify(text.trim())}`)
    expect(hits).toEqual([])
  })
})

describe('AI work never says "Loading" (PLAN-V31 T2-3, choice 15)', () => {
  const LOADING = /\bloading\b/i
  /** Words that name AI, or what it does on a page. */
  const AI_WORK = /\b(AI|Claude)\b|\b(research|review|draft|sort|summar|script|writ)\w*/i

  function saysLoadingForAi(text: string): boolean {
    return LOADING.test(text) && AI_WORK.test(text)
  }

  it('catches "Loading" said for AI work, and leaves plain data alone', () => {
    for (const said of [
      'Loading the AI review.',
      'Claude is loading',
      'Loading the script…',
      'Loading research',
      'Loading the summaries.',
    ]) {
      expect(saysLoadingForAi(said), said).toBe(true)
    }
    for (const plain of ['Loading the deals.', 'Loading the pre-read.', 'Reloading…']) {
      expect(saysLoadingForAi(plain), plain).toBe(false)
    }
  })

  it('the shared piece and the AI-made mark never say it', () => {
    const pieceFiles = files.filter((file) => file.startsWith('components/ai-working/'))
    expect(pieceFiles).toEqual(
      expect.arrayContaining([
        'components/ai-working/words.ts',
        'components/ai-working/ai-made.tsx',
      ]),
    )
    const hits = pieceFiles
      .flatMap(textsOf)
      .filter(({ text }) => LOADING.test(text))
      .map(({ file, line, text }) => `${file}:${String(line)} ${JSON.stringify(text.trim())}`)
    expect(hits).toEqual([])
  })

  it('no page says "Loading" for AI or its work', () => {
    const loading = files.flatMap(textsOf).filter(({ text }) => LOADING.test(text))
    // It reads the pages' plain data words, so it would see the others.
    expect(loading.map(({ text }) => text)).toContain('Loading the deals.')
    const hits = loading
      .filter(({ text }) => saysLoadingForAi(text))
      .map(({ file, line, text }) => `${file}:${String(line)} ${JSON.stringify(text.trim())}`)
    expect(hits).toEqual([])
  })
})

describe("a deal's rating is in plain words (PLAN-V32 T1-1, choices 8 and 9)", () => {
  /** A colour's name as a word, with a capital: "Red", "Red 3". Green Star is a green rating. */
  const COLOUR_NAME = /\b(?:Red|Amber|Green)\b(?! Star)/
  /** A colour's name in words a person reads: "3 red, 5 amber and 12 green". */
  const COLOUR_WORD = /\b(?:red|amber|green)\b(?! star)/i
  /** The pages that show a deal's rating: the Deals tab, the Assistant, the shared next step, Home. */
  const DEAL_PAGES = /^(?:apps\/deals\/|apps\/assistant\/|components\/next-step\/|shell\/home)/
  /** Elsewhere, a colour said of a deal, close by in one sentence: "3 red deals", "deals rated red". */
  const COLOUR_OF_A_DEAL =
    /\b(?:red|amber|green)\b(?! star)[^.\n]{0,40}\bdeals?\b|\bdeals?\b[^.\n]{0,40}\b(?:red|amber|green)\b(?! star)/i

  function saysColourRating(file: string, text: string): boolean {
    const said = text.trim()
    // Reporting's own statuses, and other colours, have their own words elsewhere.
    if (!DEAL_PAGES.test(file)) return COLOUR_OF_A_DEAL.test(said)
    return COLOUR_NAME.test(said) || (/\s/.test(said) && COLOUR_WORD.test(said))
  }

  it('catches a colour said for a deal, and leaves the codes and other words alone', () => {
    const deals = 'apps/deals/words.ts'
    for (const said of [
      'Red',
      'Amber 4',
      'Green',
      'You have 3 active deals: 1 red, 2 amber and 0 green.',
      'Qualified Deal · Red: No next step · Jo Sample',
      'See each active deal rated red, amber or green, and what to do next.',
    ]) {
      expect(saysColourRating(deals, said), said).toBe(true)
    }
    // Words about a deal, on another page.
    expect(saysColourRating('shell/home.tsx', 'Rates every deal red, amber or green')).toBe(true)
    expect(saysColourRating('apps/companies/words.ts', '3 red deals')).toBe(true)
    // The codes: the API's values, the address and Ctrl+K's keywords.
    for (const code of ['red', 'amber', 'green', 'rating=red']) {
      expect(saysColourRating(deals, code), code).toBe(false)
    }
    // Plain words, other words, and a colour that isn't a deal's.
    for (const plain of ['Off track 3', 'Needs a look', 'On track', 'Redraft', 'answered']) {
      expect(saysColourRating(deals, plain), plain).toBe(false)
    }
    expect(saysColourRating('apps/research/words.ts', 'Green Star')).toBe(false)
    expect(saysColourRating('apps/research/words.ts', 'Green ratings')).toBe(false)
    // A list of words, far apart: the mic's common words have both.
    const list = `deal deals dear desk desks detail details does done door doors down draft drive
      early earth east easy edge else game garden gate gave general give given glad great green`
    expect(saysColourRating('apps/companies/call-notes/mic/name-fix.ts', list)).toBe(false)
  })

  it('no page names a deal’s rating by its colour', () => {
    const texts = files.flatMap(textsOf)
    // It reads the plain words, so it would see the colours.
    const said = texts.map(({ text }) => text)
    for (const words of ['Off track', 'Needs a look', 'On track']) expect(said).toContain(words)
    const hits = texts
      .filter(({ file, text }) => saysColourRating(file, text))
      .map(({ file, line, text }) => `${file}:${String(line)} ${JSON.stringify(text.trim())}`)
    expect(hits).toEqual([])
  })
})

describe('kinder words for a result and a tier (PLAN-V36 T3-2, choice 10)', () => {
  /**
   * "Drop", "Discard" and "Do not list" in words a person reads. The lowercase `drop` and
   * `discard` are the stored values: code, the API and the address, and a funnel's "Biggest drop"
   * is another drop. "Discard changes" is a form's own button, not a tier.
   */
  const OLD_WORDS = /\bDrops?\b|\bDiscards?\b(?! changes)|\b[Dd]o not list\b/
  function saysOldWord(text: string): boolean {
    return OLD_WORDS.test(text.trim())
  }

  it('catches the old words, and leaves the stored values and other words alone', () => {
    for (const said of [
      'Drop',
      'Discard',
      'Do not list',
      'Tier: Discard',
      '3 Watch, 5 Drop.',
      'it is a Drop.',
      'Discard: not listed',
    ]) {
      expect(saysOldWord(said), said).toBe(true)
    }
    for (const plain of [
      'drop',
      'discard',
      'DISCARD',
      'Not now',
      'D',
      'Discard changes',
      'Dropdown',
      'Biggest drop',
    ]) {
      expect(saysOldWord(plain), plain).toBe(false)
    }
  })

  it('no page says Drop, Discard or Do not list', () => {
    const texts = files.flatMap(textsOf)
    // It reads the new words, so it would see the old ones.
    expect(texts.map(({ text }) => text)).toContain('Not now')
    const hits = texts
      .filter(({ text }) => saysOldWord(text))
      .map(({ file, line, text }) => `${file}:${String(line)} ${JSON.stringify(text.trim())}`)
    expect(hits).toEqual([])
  })
})
