// @vitest-environment node
/**
 * Actions' words test (PLAN-V38 "Words on screen", Actions, and T5-3). It checks the plan's words
 * for the page word for word, so a change to them is made on purpose, and the words the page
 * builds: a tab's short line, the Done tab's day, several at once, and each empty list. "Close
 * both" and the tiles' lines are the server's own words (`action_rules.py`), not the page's.
 *
 * It also reads every piece of text on the page (`apps/strategy-meeting/actions/`, without the
 * made-up server only tests load), as `test/screen-words.test.ts` does, and fails on a deal's
 * rating by its colour, a fact id, any ranking of people (`test/page-words.ts`), and "Claude":
 * the screens say "AI".
 */
import { describe, expect, it } from 'vitest'
import { appFiles, NEVER_SAID, textsOf, where } from '@/test/page-words'
import {
  CLOSE_THIS_ONE,
  DONE_ON_TIME,
  doneWhen,
  DUE_THIS_WEEK,
  emptyWords,
  EVERYONE,
  inviteDoes,
  LATE,
  leftTitle,
  LOOKS_DONE,
  manyAtOnce,
  manyWords,
  MARK_DONE,
  MINE,
  NOT_YET,
  onTimeWords,
  PAGE_LINE,
  shortTabWords,
  TAB_NAMES,
  viewWords,
} from './words'

const TODAY = '2026-12-17'
/** The made-up server and its actions: only the tests and the browser check load them. */
const TEST_ONLY = new Set([
  'apps/strategy-meeting/actions/fixtures.ts',
  'apps/strategy-meeting/actions/test-server.ts',
])
const texts = appFiles(['apps/strategy-meeting/actions'])
  .filter((file) => !TEST_ONLY.has(file))
  .flatMap(textsOf)

describe('the Actions page’s words (PLAN-V38 "Words on screen")', () => {
  it('the plan’s words, word for word', () => {
    expect([MINE, EVERYONE]).toEqual(['Mine', 'Everyone'])
    expect(Object.values(TAB_NAMES)).toEqual(['To do now', 'Later', 'Done'])
    expect([LATE, DUE_THIS_WEEK, LOOKS_DONE, DONE_ON_TIME]).toEqual([
      'Late',
      'Due this week',
      'Looks done',
      'Done on time',
    ])
    expect([MARK_DONE, NOT_YET, CLOSE_THIS_ONE]).toEqual(['Mark done', 'Not yet', 'Close this one'])
  })

  it('the prototype’s line under the title, while the server’s own loads', () => {
    expect(PAGE_LINE).toBe(
      'Everything agreed in strategy meetings. Each one is a HubSpot task, so ticking it here also ticks it on Tasks.',
    )
  })

  it('the switch’s counts, a phone’s short tab lines and Done on time', () => {
    expect(viewWords(MINE, 3)).toBe('Mine · 3')
    expect(viewWords(EVERYONE, 24)).toBe('Everyone · 24')
    expect(shortTabWords('now', 10)).toBe('10 open')
    expect(shortTabWords('later', 1)).toBe('1 open')
    expect(shortTabWords('done', 5)).toBe('5 done')
    expect(onTimeWords(26, 32)).toBe('26 of 32')
  })
})

describe('the Done tab’s day', () => {
  it('says when a row was ticked or closed, by Melbourne’s day', () => {
    expect(doneWhen('done', '2026-12-16T01:00:00Z', TODAY)).toBe('Ticked 16 Dec')
    expect(doneWhen('closed', '2026-12-16T01:00:00Z', TODAY)).toBe('Closed 16 Dec')
    // 1:30 am on 16 Dec in Melbourne, still 15 Dec in UTC.
    expect(doneWhen('done', '2026-12-15T14:30:00Z', TODAY)).toBe('Ticked 16 Dec')
  })

  it('gives the year only when it isn’t this one, and nothing without a time', () => {
    expect(doneWhen('done', '2025-12-30T01:00:00Z', '2026-01-02')).toBe('Ticked 30 Dec 2025')
    expect(doneWhen('done', null, TODAY)).toBeNull()
  })
})

describe('several at once', () => {
  it('says what it is doing at once', () => {
    expect(manyAtOnce('close', 1)).toBe('Closing it.')
    expect(manyAtOnce('close', 2)).toBe('Closing both.')
    expect(manyAtOnce('close', 5)).toBe('Closing all 5.')
    expect(manyAtOnce('done', 1)).toBe('Marking it done.')
    expect(manyAtOnce('done', 2)).toBe('Marking 2 done.')
  })

  it('says what was done over more than one request, as the server does for one', () => {
    expect(manyWords('close', 2, 2, null)).toBe('Closed both.')
    expect(manyWords('close', 30, 30, null)).toBe('Closed all 30.')
    expect(manyWords('done', 1, 1, null)).toBe('Marked it done.')
    expect(manyWords('done', 30, 30, null)).toBe('Marked 30 done.')
    expect(manyWords('reopen', 2, 2, null)).toBe('Opened 2 again.')
    expect(manyWords('done', 28, 30, "HubSpot didn't answer.")).toBe(
      "Marked 28 of 30 done. HubSpot didn't answer.",
    )
    expect(manyWords('close', 0, 26, 'Sending to HubSpot is off for now.')).toBe(
      'Closed 0 of 26. Sending to HubSpot is off for now.',
    )
  })

  it('names what was left as it was', () => {
    expect(leftTitle(1)).toBe('1 action was left as it was')
    expect(leftTitle(3)).toBe('3 actions were left as they were')
  })
})

describe('an empty list', () => {
  it('says so for each tab, mine or everyone’s', () => {
    expect(emptyWords('now', 'mine', null, TODAY)).toEqual({
      title: 'Nothing to do now.',
      line: 'None of your actions is late or due by Sunday.',
    })
    expect(emptyWords('now', 'everyone', null, TODAY).line).toBe(
      'No action is late or due by Sunday.',
    )
    expect(emptyWords('later', 'mine', null, TODAY)).toEqual({
      title: 'Nothing for later.',
      line: 'None of your actions is due after this week.',
    })
    expect(emptyWords('done', 'everyone', '2026-11-11', TODAY)).toEqual({
      title: 'Nothing done yet.',
      line: 'No action was ticked or closed since 11 Nov.',
    })
    expect(emptyWords('done', 'mine', null, TODAY).line).toBe(
      'None of your actions was ticked or closed.',
    )
  })
})

describe('what Send the invite does', () => {
  it("says Calendar's own line, then the server's words for today's settings", () => {
    expect(inviteDoes('The meeting is logged in HubSpot too, and AI drafts its pre-read.')).toBe(
      'Your Outlook sends the invite, so the client sees your name and replies reach you. The meeting is logged in HubSpot too, and AI drafts its pre-read.',
    )
    // Nothing else happens: Calendar's line alone, never a promise the settings don't keep.
    expect(inviteDoes(null)).toBe(
      'Your Outlook sends the invite, so the client sees your name and replies reach you.',
    )
  })
})

describe('what the page never says', () => {
  it('reads text from the page', () => {
    expect(texts.length).toBeGreaterThan(50)
  })

  for (const { what, says } of NEVER_SAID) {
    it(`never ${what}`, () => {
      expect(texts.filter(({ text }) => says(text)).map(where)).toEqual([])
    })
  }

  it('says "AI", never "Claude"', () => {
    expect(texts.filter(({ text }) => /\bClaude\b/.test(text)).map(where)).toEqual([])
  })
})
