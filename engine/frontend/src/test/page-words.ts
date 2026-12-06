/**
 * What each part's words test needs (PLAN-V33 "Words on screen"): every piece of text in a set of
 * the app's files that could reach the screen, and the three things no part ever says. Part 2's
 * test (`apps/assistant/voice/voice-words.test.ts`) has its own copy of these; Part 3's
 * (`apps/assistant/tasks/tasks-words.test.ts`) and the later parts' use this one.
 *
 * - **The text** is read as `test/screen-words.test.ts` reads it: string literals, template text
 *   and JSX text, never comments or import paths.
 * - **Never said:** a deal's rating by its colour, like "Red" (PLAN-V32 choices 8 and 9); a fact
 *   id like "C1" (PLAN-V32 choice 29); and any ranking of people (PLAN-V33 "Not in this plan").
 *
 * For a test that runs in Node (`// @vitest-environment node`): it reads the files from disk.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import ts from 'typescript'

/** The website's `src` folder: the files below are named from here, like `apps/assistant/...`. */
export const SRC = join(import.meta.dirname, '..')

/** Files the app is built from: not tests, test helpers or type files. */
export function isAppSource(path: string): boolean {
  return (
    /\.(ts|tsx)$/.test(path) &&
    !/\.test\.(ts|tsx)$/.test(path) &&
    !path.endsWith('.d.ts') &&
    !path.startsWith('test/')
  )
}

/** Every file in a folder of `src` and the folders in it, named from `src`. */
export function collect(folder: string): string[] {
  return readdirSync(join(SRC, folder), { withFileTypes: true }).flatMap((entry) => {
    const inside = `${folder}/${entry.name}`
    return entry.isDirectory()
      ? collect(inside)
      : [relative(SRC, join(SRC, inside)).split(sep).join('/')]
  })
}

/** The app's files in these folders and these single files, in order. */
export function appFiles(folders: readonly string[], single: readonly string[] = []): string[] {
  return [...folders.flatMap(collect), ...single].filter(isAppSource).sort()
}

/** An import or export path, or `import('...')`: code, not words. */
function isModulePath(node: ts.Node): boolean {
  const parent = node.parent
  return (
    ts.isImportDeclaration(parent) ||
    ts.isExportDeclaration(parent) ||
    ts.isExternalModuleReference(parent) ||
    (ts.isCallExpression(parent) && parent.expression.kind === ts.SyntaxKind.ImportKeyword)
  )
}

export interface Text {
  file: string
  line: number
  text: string
}

/** Every piece of text in one file (named from `src`) that could reach the screen. */
export function textsOf(file: string): Text[] {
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
    } else if (
      ts.isTemplateHead(node) ||
      ts.isTemplateMiddle(node) ||
      ts.isTemplateTail(node) ||
      ts.isJsxText(node)
    ) {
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

/** A hit, as the failure lists it: where it is, and the words. */
export function where({ file, line, text }: Text): string {
  return `${file}:${String(line)} ${JSON.stringify(text.trim())}`
}

/** A colour's name as a word, with a capital: "Red", "Amber 4". Green Star is a building's. */
const COLOUR_NAME = /\b(?:Red|Amber|Green)\b(?! Star)/
/** A colour's name in words a person reads: "1 red, 2 amber and 0 green". */
const COLOUR_WORD = /\b(?:red|amber|green)\b(?! star)/i

/**
 * A deal's rating by its colour. A lone lowercase word is code, like the API's `red`, so only
 * words with a space count.
 */
export function saysColour(text: string): boolean {
  const said = text.trim()
  return COLOUR_NAME.test(said) || (/\s/.test(said) && COLOUR_WORD.test(said))
}

/** A fact's id shown as text, like "C1", "F3", "R1" or "W2". */
export const FACT_ID = /\b[CFRW]\d{1,3}\b/

/** A ranking of people, in each of the ways it could be said. */
export const RANKING: readonly { what: string; pattern: RegExp }[] = [
  { what: 'a rank', pattern: /\brank(?:s|ed|ings?)?\b/i },
  { what: 'a leaderboard', pattern: /\b(?:leader ?boards?|league tables?)\b/i },
  {
    what: 'a top or bottom person',
    pattern:
      /\b(?:top|best|worst|bottom|leading)\s+(?:reps?|performers?|sellers?|callers?|closers?|salespeople|teammates?|people)\b/i,
  },
  {
    what: 'a place',
    pattern: /\b(?:\d+(?:st|nd|rd|th)|first|second|third|last)\s+(?:place|of\s+\d+)\b/i,
  },
  {
    what: 'one person against the team',
    pattern:
      /\b(?:ahead of|behind|beat(?:s|ing)?|outperform(?:s|ed|ing)?|(?:more|fewer)\s+\w+\s+than)\s+(?:your\s+|the\s+)?(?:team(?:mates?)?|colleagues?|everyone|others|rest)\b/i,
  },
]

export function saysRanking(text: string): boolean {
  return RANKING.some(({ pattern }) => pattern.test(text))
}

/** The three things no part ever says, each with how to spot it in one piece of text. */
export const NEVER_SAID: readonly { what: string; says: (text: string) => boolean }[] = [
  { what: 'a deal’s rating by its colour', says: saysColour },
  { what: 'a fact id like C1', says: (text) => FACT_ID.test(text) },
  { what: 'a ranking of people', says: saysRanking },
]
