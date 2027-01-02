// @vitest-environment node
/**
 * Part 2's words test (PLAN-V33 "Words on screen", the voice). It checks the plan's words for the
 * voice bar and the cards' strips, word for word, so a change to them is made on purpose.
 *
 * It also reads every piece of text in the voice bar and the review card, as
 * `test/screen-words.test.ts` does (string literals, template text and JSX text, never comments or
 * import paths), and fails on three things:
 * - a deal's rating by its colour, like "Red" (PLAN-V32 choices 8 and 9);
 * - a fact id like "C1" (PLAN-V32 choice 29): where a line came from is said in words;
 * - any ranking of people (PLAN-V33 "Not in this plan"): My week shows only your own numbers.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'
import { LISTENING_YES, LISTENING_YES_TOUCH, SAY_YES, SAY_YES_TOUCH } from '../card/research-words'
import {
  LISTENING_SEND_IT,
  listeningTouch,
  MAIN_BUTTON,
  SAY_SEND_IT,
  saySendItTouch,
} from '../card/words'
import {
  CANCEL,
  DONE,
  ENTER,
  LISTENING,
  PAUSE_OR_ENTER,
  PAUSE_OR_TAP,
  STOP,
  TYPE_INSTEAD,
} from './words'

const SRC = join(import.meta.dirname, '..', '..', '..')

/** Part 2's folders: the voice bar and the review card, with the research card. */
const PART_2_FOLDERS = ['apps/assistant/voice', 'apps/assistant/card']
/** The shared pieces Part 2 changed: the countdown bar, and the seconds left for a count. */
const PART_2_SHARED = ['components/countdown.tsx', 'hooks/useCountdownSeconds.ts']

/** Files the app is built from: not tests, test helpers or type files. */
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
    (ts.isCallExpression(parent) && parent.expression.kind === ts.SyntaxKind.ImportKeyword)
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
function where({ file, line, text }: Text): string {
  return `${file}:${String(line)} ${JSON.stringify(text.trim())}`
}

/** A colour's name as a word, with a capital: "Red", "Amber 4". Green Star is a building's. */
const COLOUR_NAME = /\b(?:Red|Amber|Green)\b(?! Star)/
/** A colour's name in words a person reads: "1 red, 2 amber and 0 green". */
const COLOUR_WORD = /\b(?:red|amber|green)\b(?! star)/i

/**
 * A deal's rating by its colour, as `test/screen-words.test.ts` reads the Assistant's pages. A lone
 * lowercase word is code, like the API's `red`, so only words with a space count.
 */
function saysColour(text: string): boolean {
  const said = text.trim()
  return COLOUR_NAME.test(said) || (/\s/.test(said) && COLOUR_WORD.test(said))
}

/** A fact's id shown as text, like "C1", "F3", "R1" or "W2". */
const FACT_ID = /\b[CFRW]\d{1,3}\b/

/** A ranking of people, in each of the ways it could be said. */
const RANKING: readonly { what: string; pattern: RegExp }[] = [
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

function saysRanking(text: string): boolean {
  return RANKING.some(({ pattern }) => pattern.test(text))
}

const files = [...PART_2_FOLDERS.flatMap((folder) => collect(join(SRC, folder))), ...PART_2_SHARED]
  .filter(isAppSource)
  .sort()
const texts = files.flatMap(textsOf)

describe('the voice’s words (PLAN-V33 "Words on screen")', () => {
  it('the bar: Type instead, Cancel, Stop, and Done, with Enter on a laptop', () => {
    expect([TYPE_INSTEAD, CANCEL, STOP, DONE, ENTER]).toEqual([
      'Type instead',
      'Cancel',
      'Stop',
      'Done',
      'Enter',
    ])
  })

  it('the hint while you talk, on a laptop and on a phone', () => {
    expect(PAUSE_OR_ENTER).toBe('Pause when you finish, or press Enter.')
    expect(PAUSE_OR_TAP).toBe('Pause when you finish, or tap Done.')
  })

  it('the review card’s strip and the research card’s, and the one word a screen reader hears', () => {
    expect(LISTENING_SEND_IT).toBe("Listening. Say 'send it', or press Enter.")
    expect(LISTENING_YES).toBe("Listening. Say 'yes', or press Enter.")
    expect(LISTENING).toBe('Listening')
  })

  it('the same strips in touch mode name the button to tap, as the bar names Done (TBC)', () => {
    expect(listeningTouch(MAIN_BUTTON.log_call)).toBe("Listening. Say 'send it', or tap Send.")
    expect(listeningTouch(MAIN_BUTTON.email)).toBe("Listening. Say 'send it', or tap Send.")
    // A task is added, never sent (PLAN-V41 T2-11).
    expect(listeningTouch(MAIN_BUTTON.task)).toBe("Listening. Say 'send it', or tap Add task.")
    expect(LISTENING_YES_TOUCH).toBe("Listening. Say 'yes', or tap Start research.")
  })

  it('the pill’s hint beside each card, on a laptop and in touch mode (touch: TBC)', () => {
    expect(SAY_SEND_IT).toBe("Say 'send it' or press Enter")
    expect(saySendItTouch()).toBe("Say 'send it' or tap Send")
    expect(saySendItTouch(MAIN_BUTTON.task)).toBe("Say 'send it' or tap Add task")
    expect(SAY_YES).toBe("Say 'yes' or press Enter")
    expect(SAY_YES_TOUCH).toBe("Say 'yes' or tap Start research")
  })
})

describe('what the voice and the cards never say', () => {
  it('reads the voice bar, the cards and the shared countdown, and sees their words', () => {
    expect(files).toEqual(
      expect.arrayContaining([
        'apps/assistant/voice/bar.tsx',
        'apps/assistant/voice/bar-session.ts',
        'apps/assistant/voice/words.ts',
        'apps/assistant/card/card.tsx',
        'apps/assistant/card/listen.ts',
        'apps/assistant/card/parts.tsx',
        'apps/assistant/card/research.tsx',
        'components/countdown.tsx',
        'hooks/useCountdownSeconds.ts',
      ]),
    )
    expect(files.some((file) => file.endsWith('.test.ts') || file.endsWith('.test.tsx'))).toBe(
      false,
    )
    const said = texts.map(({ text }) => text)
    for (const words of [
      TYPE_INSTEAD,
      PAUSE_OR_ENTER,
      PAUSE_OR_TAP,
      LISTENING_SEND_IT,
      "Listening. Say 'send it', or tap ",
      LISTENING_YES,
      LISTENING_YES_TOUCH,
      SAY_SEND_IT,
      "Say 'send it' or tap ",
      SAY_YES,
      SAY_YES_TOUCH,
    ]) {
      expect(said).toContain(words)
    }
  })

  it('catches a colour said for a deal, and leaves the codes and other words alone', () => {
    for (const words of ['Red', 'Amber 4', 'Green', '1 red, 2 amber and 0 green']) {
      expect(saysColour(words), words).toBe(true)
    }
    for (const words of ['red', 'amber', 'rating=red', 'Redraft', 'Off track', 'Green Star']) {
      expect(saysColour(words), words).toBe(false)
    }
  })

  it('catches a fact id, and leaves plain sources alone', () => {
    for (const words of ['From C1 and C3', 'W2', 'Source: F3, R12']) {
      expect(FACT_ID.test(words), words).toBe(true)
    }
    for (const words of ['From 10 calls, 8 Sep to 2 Nov', 'Covid-19', 'Wi-Fi', 'c1']) {
      expect(FACT_ID.test(words), words).toBe(false)
    }
  })

  it('catches each way of ranking people, and leaves your own numbers and the voice’s words alone', () => {
    const samples = [
      'You rank 2nd in your team this week',
      'See the leaderboard',
      'Top rep this week: Jo Sample',
      '3rd of 8 for calls',
      'More calls than your teammates',
    ]
    for (const [index, { what, pattern }] of RANKING.entries()) {
      expect(pattern.test(samples[index] ?? ''), what).toBe(true)
    }
    for (const words of ['Ranked by calls', 'Best performers', 'Jo Sample is ahead of the team']) {
      expect(saysRanking(words), words).toBe(true)
    }
    for (const words of [
      '12 of 14 calls this week',
      '2 of 4 first meetings this month',
      '3 tasks done today',
      'My team',
      'Best on Wi-Fi',
      'The second one',
      'Top of the list',
      PAUSE_OR_ENTER,
      LISTENING_SEND_IT,
    ]) {
      expect(saysRanking(words), words).toBe(false)
    }
  })

  it.each([
    { what: 'a deal’s rating by its colour', says: saysColour },
    { what: 'a fact id like C1', says: (text: string) => FACT_ID.test(text) },
    { what: 'a ranking of people', says: saysRanking },
  ])('never says $what', ({ says }) => {
    expect(texts.filter(({ text }) => says(text)).map(where)).toEqual([])
  })
})
