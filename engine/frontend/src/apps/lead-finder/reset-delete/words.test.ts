// @vitest-environment node
/**
 * Part 1's words test (PLAN-V34 "Words on screen", Reset and Delete). It checks the plan's words,
 * word for word, with the plan's example numbers, so a change to them is made on purpose.
 *
 * It also reads every piece of text in Part 1's files (`apps/lead-finder/reset-delete/` and the
 * screens it changed), as `test/screen-words.test.ts` does, and fails on what no part ever says
 * (`test/page-words.ts`: a deal's rating by its colour, a fact id, a ranking of people), on "Are you
 * sure" (DESIGN.md: never for what an Undo can fix) and on a long dash.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { appFiles, NEVER_SAID, textsOf, where } from '@/test/page-words'
import {
  CANCEL,
  DELETE,
  DELETE_RUN,
  DELETED,
  deleteLeadsTitle,
  deleteLeadsWords,
  deleteRunsNumbers,
  deleteRunsTitle,
  deleteRunsWords,
  inHubSpotWords,
  leadsDeletedNote,
  leadsDeletedToast,
  ONE_JOB_EACH,
  RECYCLE_BIN,
  RESET_RUN,
  resetLabel,
  resetNumbers,
  resetRunsWords,
  resetTitle,
  resetToast,
  RESTORE,
  restoredResetToast,
  runsDeletedToast,
  SHOW_DELETED,
  SHOW_RESET_LEADS,
  TEST_SPEND,
  UNDO,
} from './words'

/** Part 1's own folder, and the screens it changed. */
const PART_1_FOLDERS = ['apps/lead-finder/reset-delete']
const PART_1_SHARED = [
  'apps/lead-finder/run/runs-table.tsx',
  'apps/lead-finder/run/index.tsx',
  'apps/lead-finder/run/details.tsx',
  'apps/lead-finder/results/review-bar.tsx',
  'apps/lead-finder/results/company-cell.tsx',
  'apps/lead-finder/results/filter-bar.tsx',
  'apps/lead-finder/admin/runs.tsx',
  'apps/lead-finder/admin/runs-stats.ts',
  'api/hooks/reset-delete.ts',
]

const files = appFiles(PART_1_FOLDERS, PART_1_SHARED)
const texts = files.flatMap(textsOf)

/** Choice 4's example: 12 leads reset, 3 kept (2 in HubSpot, 1 rejected), at up to US$2.50. */
const PREVIEW = {
  runs: 1,
  runs_already_reset: 0,
  leads_reset: 12,
  leads_kept: 3,
  kept_in_hubspot: 2,
  kept_rejected: 1,
  kept_watched: 0,
  already_test: 0,
  research_cap_usd: '2.50',
}

beforeEach(() => {
  // 6 Dec 2026 in Melbourne: the labels' dates leave the year out this year.
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-06T03:00:00Z'))
})
afterEach(() => {
  vi.useRealTimers()
})

describe('Reset and Delete’s words (PLAN-V34 "Words on screen")', () => {
  it('the buttons', () => {
    expect([
      RESET_RUN,
      resetRunsWords(1),
      resetRunsWords(3),
      RESTORE,
      DELETE,
      deleteLeadsWords(5),
      DELETE_RUN,
      deleteRunsWords(1),
      SHOW_DELETED,
      SHOW_RESET_LEADS,
    ]).toEqual([
      'Reset run',
      'Reset run',
      'Reset 3 runs',
      'Restore',
      'Delete',
      'Delete 5 leads',
      'Delete run',
      'Delete run',
      'Show deleted',
      'Show reset leads',
    ])
  })

  it('the Reset box: its title, choice 4’s numbers, "Reset run" and "Cancel"', () => {
    expect(resetTitle(1)).toBe('Reset this run?')
    expect(resetTitle(3)).toBe('Reset 3 runs?')
    expect(resetNumbers(PREVIEW).join(' ')).toBe(
      '12 leads become test leads, so the next runs can research these companies again, at up to US$2.50 each. 3 stay as they are: 2 in HubSpot and 1 rejected.',
    )
    expect([RESET_RUN, CANCEL]).toEqual(['Reset run', 'Cancel'])
  })

  it('the Reset box for one lead, for nothing to change, and for runs reset before', () => {
    expect(resetNumbers({ ...PREVIEW, leads_reset: 1, leads_kept: 0 })).toEqual([
      '1 lead becomes a test lead, so the next runs can research its company again, at up to US$2.50.',
    ])
    expect(
      resetNumbers({
        ...PREVIEW,
        leads_reset: 0,
        leads_kept: 1,
        kept_rejected: 1,
        kept_in_hubspot: 0,
      }),
    ).toEqual([
      'No lead becomes a test lead, so no company is researched again.',
      '1 stays as it is: 1 rejected.',
    ])
    expect(resetNumbers({ ...PREVIEW, runs: 2, runs_already_reset: 1, already_test: 2 })).toEqual([
      '12 leads become test leads, so the next runs can research these companies again, at up to US$2.50 each.',
      '3 stay as they are: 2 in HubSpot and 1 rejected.',
      '2 are test leads already.',
      '1 run was reset before, so it stays as it is.',
    ])
    expect(resetNumbers({ ...PREVIEW, runs: 0, runs_already_reset: 1 })).toEqual([
      'This run was reset before. Restore it first to reset it again.',
    ])
  })

  it('the Delete box: a run and its leads, and the leads in HubSpot', () => {
    expect(deleteRunsTitle(1, 14)).toBe('Delete this run and its 14 leads?')
    expect(deleteRunsTitle(3, 30)).toBe('Delete 3 runs and their 30 leads?')
    expect(deleteRunsTitle(1)).toBe('Delete this run?')
    expect(RECYCLE_BIN).toBe(
      "They move to the recycle bin. The Lead Finder still remembers them, so their companies aren't researched again within 30 days. To research a company again, reset its run instead.",
    )
    expect(
      deleteRunsNumbers(
        { runs: 1, runs_already_deleted: 0, leads: 14, leads_test: 0, leads_in_hubspot: 2 },
        1,
      ),
    ).toEqual([
      RECYCLE_BIN,
      'Its 2 leads in HubSpot stay where they are, in Contour and in HubSpot.',
    ])
    expect(deleteLeadsTitle(5)).toBe('Delete 5 leads?')
    expect(inHubSpotWords(2)).toBe('2 are in HubSpot. They stay there.')
    expect(inHubSpotWords(1)).toBe('1 is in HubSpot. It stays there.')
  })

  it('the toasts, each with Undo, and Restore’s', () => {
    expect(
      resetToast({
        ...PREVIEW,
        reset_at: '2026-12-06T01:30:00Z',
        run_ids: ['aaaaaaaa-1111-2222-3333-444444444444'],
      }),
    ).toBe('Run reset. 12 leads are test leads now.')
    const deleted = {
      in_hubspot: 0,
      already_deleted: 0,
      deleted_at: '2026-12-06T02:00:00Z',
      lead_ids: [],
    }
    expect(leadsDeletedToast({ ...deleted, deleted: 1 })).toBe('Lead deleted.')
    expect(leadsDeletedToast({ ...deleted, deleted: 5 })).toBe('5 leads deleted.')
    expect(
      leadsDeletedToast({ ...deleted, deleted: 0, already_deleted: 1, deleted_at: null }),
    ).toBe('Nothing changed: this lead was deleted before.')
    // One lead sent to HubSpot, on the card or on Results: many leads' box says so first.
    expect(leadsDeletedNote({ ...deleted, deleted: 1, in_hubspot: 1 })).toBe('It stays in HubSpot.')
    expect(leadsDeletedNote({ ...deleted, deleted: 1 })).toBeUndefined()
    expect(leadsDeletedNote({ ...deleted, deleted: 3, in_hubspot: 2 })).toBeUndefined()
    expect(
      runsDeletedToast({
        runs: 1,
        runs_already_deleted: 0,
        leads: 14,
        leads_test: 0,
        leads_in_hubspot: 2,
        deleted_at: '2026-12-06T02:00:00Z',
        run_ids: [],
      }),
    ).toBe('Run deleted, with its 14 leads.')
    expect(UNDO).toBe('Undo')
    expect(restoredResetToast({ runs: 1, restored: 12, stayed_test: 1 })).toBe(
      'Restored 12 leads. 1 stayed a test lead, because its company has a newer lead.',
    )
    expect(restoredResetToast({ runs: 1, restored: 10, stayed_test: 2 })).toBe(
      'Restored 10 leads. 2 stayed test leads, because their companies have newer leads.',
    )
    // The T1-6 check: someone restored it first, so this Restore found nothing to do.
    expect(restoredResetToast({ runs: 0, restored: 0, stayed_test: 0 })).toBe(
      "Nothing changed: this run isn't reset any more.",
    )
    expect(restoredResetToast({ runs: 0, restored: 0, stayed_test: 0 }, 2)).toBe(
      "Nothing changed: these runs aren't reset any more.",
    )
  })

  it('the labels, and choice 11’s words', () => {
    expect(resetLabel('2026-12-06T01:30:00Z', 'Jo Sample')).toBe('Reset 6 Dec by Jo Sample')
    expect(DELETED).toBe('Deleted')
    expect(TEST_SPEND).toBe('Test spend')
    expect(ONE_JOB_EACH).toEqual([
      'Reject: a bad lead. Its reason teaches the rules.',
      'Reset: an old test run. Its companies can be researched again.',
      'Delete: clutter, like a duplicate.',
    ])
  })
})

describe('what Part 1 never says', () => {
  it('reads Part 1’s files and the screens it changed, and sees their words', () => {
    expect(files).toEqual(
      expect.arrayContaining([
        'apps/lead-finder/reset-delete/boxes.tsx',
        'apps/lead-finder/reset-delete/words.ts',
        'apps/lead-finder/run/runs-table.tsx',
        'apps/lead-finder/results/review-bar.tsx',
      ]),
    )
    expect(files.some((file) => /\.test\.tsx?$/.test(file))).toBe(false)
    const said = texts.map(({ text }) => text)
    for (const words of [RECYCLE_BIN, ...ONE_JOB_EACH, SHOW_DELETED, SHOW_RESET_LEADS]) {
      expect(said).toContain(words)
    }
  })

  it.each(NEVER_SAID)('never says $what', ({ says }) => {
    // A run's "Ranked leads" (PLAN-V16 T3-3) ranks leads, not people.
    const leadsRanked = new Set(['Ranked leads', 'run-ranked'])
    expect(texts.filter(({ text }) => !leadsRanked.has(text) && says(text)).map(where)).toEqual([])
  })

  it('never asks "Are you sure", and has no long dash', () => {
    expect(texts.filter(({ text }) => /are you sure/i.test(text)).map(where)).toEqual([])
    expect(texts.filter(({ text }) => /[–—]/.test(text)).map(where)).toEqual([])
  })
})
