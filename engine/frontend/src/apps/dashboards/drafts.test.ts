/**
 * What "Draft a follow-up" and "Set a reminder" put in the Assistant's task card (`drafts.ts`,
 * PLAN-V30 choice 24): the row's company, a subject, a day and a kind, ready for the rep to check
 * and send. No AI read anything. Made-up names only.
 */
import { describe, expect, it } from 'vitest'
import { nextWorkingDay } from '@/lib/due-date'
import { followUpDraft, nudgeDraft, proposalDraft, reminderDraft } from './drafts'
import {
  CALL_ROW,
  DEAL_FOLLOW_UP_ROW,
  FOLLOW_UP_ROW,
  LATE_ROW,
  PROPOSAL_ROW,
  WON_ROW,
} from './fixtures'

// 3 Dec 2026 is a Thursday in Melbourne (2 Dec, 9 pm in UTC).
const THURSDAY = new Date('2026-12-02T21:00:00Z')

describe('the next working day', () => {
  it.each([
    ['2026-12-03', '2026-12-04'], // Thursday: Friday
    ['2026-12-04', '2026-12-07'], // Friday: Monday
    ['2026-12-05', '2026-12-07'], // Saturday: Monday
    ['2026-12-31', '2027-01-01'], // the year turns (public holidays aren't known yet, TBC)
  ])('after %s is %s', (today, next) => {
    expect(nextWorkingDay(today)).toBe(next)
  })
})

describe('a follow-up', () => {
  it('is a call task for the row’s company, due the next working day, with the row’s words', () => {
    const draft = followUpDraft(FOLLOW_UP_ROW, 'u-1', THURSDAY)
    expect(draft).toMatchObject({
      action: 'task',
      by: 'u-1',
      subject: 'Follow up with Sample Logistics Pty Ltd',
      due: '2026-12-04',
      when: 'Fri 4 Dec 2026',
      whenStart: 'Fri 4 Dec 2026',
      kind: 'call',
      forWhom: null,
      body: 'Called 9 days ago. No meeting since.',
      edited: true,
      spoken: false,
    })
    expect(draft.company.found).toEqual({ key: '302', name: 'Sample Logistics Pty Ltd' })
    expect(draft.key).toMatch(/\S{8,}/)
    // Each draft has its own key, so each send is its own task.
    expect(followUpDraft(FOLLOW_UP_ROW, 'u-1', THURSDAY).key).not.toBe(draft.key)
  })
})

describe('a reminder', () => {
  it('is the task the server worked out', () => {
    const [, remind] = CALL_ROW.actions
    if (!remind?.reminder) throw new Error('no reminder')
    expect(reminderDraft(CALL_ROW, remind.reminder, null, THURSDAY)).toMatchObject({
      action: 'task',
      by: null,
      subject: 'Call Sample Freight',
      due: '2026-12-04',
      kind: 'call',
      body: 'New lead 6 days ago. Not called yet.',
      company: { found: { key: '305', name: 'Sample Freight' } },
    })
  })

  it('moves a day that has gone (the page stayed open) to the next working day', () => {
    const draft = reminderDraft(
      CALL_ROW,
      { subject: 'Call Sample Freight', due: '2026-12-01', kind: 'call' },
      null,
      THURSDAY,
    )
    expect(draft.due).toBe('2026-12-04')
  })
})

describe('a deal’s tasks (Sales)', () => {
  it('Draft a nudge is a call task to nudge the company, due the next working day, naming the deal', () => {
    expect(nudgeDraft(LATE_ROW, 'u-1', THURSDAY)).toMatchObject({
      action: 'task',
      subject: 'Nudge Northwind',
      kind: 'call',
      due: '2026-12-04',
      body: 'Northwind - Fitout: Close date passed 5 days ago. Qualified Deal, A$450K.',
      company: { found: { key: '301', name: 'Northwind' } },
    })
  })

  it('Send the proposal is an email task to the company that asked for it', () => {
    expect(proposalDraft(PROPOSAL_ROW, 'u-1', THURSDAY)).toMatchObject({
      subject: 'Send the proposal to Sample Systems',
      kind: 'email',
      due: '2026-12-04',
      body: 'Level 12 refit: Proposal asked for 3 days ago. Proposal Requested, A$300K.',
    })
  })

  it('a deal’s follow-up and a reminder on a deal name the deal in their words', () => {
    expect(followUpDraft(DEAL_FOLLOW_UP_ROW, 'u-1', THURSDAY)).toMatchObject({
      subject: 'Follow up with Bluegum Sample',
      body: 'Bluegum Sample - Office: Proposal in, no contact for 9 days. Proposal Submitted, A$250K.',
    })
    // Hand over to Ops is no task any more (PLAN-V35 T4-4): a reminder on a won deal still is.
    const reminder = { subject: 'Thank Sample Freight', due: '2026-12-04', kind: 'todo' as const }
    expect(reminderDraft(WON_ROW, reminder, 'u-1', THURSDAY)).toMatchObject({
      subject: 'Thank Sample Freight',
      kind: 'todo',
      body: 'Sample Freight - Fitout: Won 2 days ago. A$350K.',
    })
  })
})
