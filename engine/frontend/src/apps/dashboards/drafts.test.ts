/**
 * What "Draft a follow-up" and "Set a reminder" put in the Assistant's task card (`drafts.ts`,
 * PLAN-V30 choice 24): the row's company, a subject, a day and a kind, ready for the rep to check
 * and send. No AI read anything. Made-up names only.
 */
import { describe, expect, it } from 'vitest'
import { followUpDraft, nextWorkingDay, reminderDraft } from './drafts'
import { CALL_ROW, FOLLOW_UP_ROW } from './fixtures'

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
