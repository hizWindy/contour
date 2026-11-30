/**
 * The review's plain parts (PLAN-V29 choices 33 and 35): its sources by id, the email as text for
 * Copy, and the email as one HubSpot task within the task route's limits. Made-up names only.
 */
import { describe, expect, it } from 'vitest'
import { readyReview, RED } from './fixtures'
import { emailText, sourceMapOf, TASK_BODY_MAX, TASK_SUBJECT_MAX, taskBodyOf } from './review-data'

const EMAIL = {
  subject: 'Northwind: the revised floor plan',
  subject_sources: ['F5'],
  lines: [
    { text: 'Hi, thanks for your time on the call last week.', sources: ['C1'] },
    { text: 'Could we walk the site before the board meets?', sources: ['F3'] },
  ],
}

describe("the review's email", () => {
  it('copies as its subject, then its lines', () => {
    expect(emailText(EMAIL)).toBe(
      'Subject: Northwind: the revised floor plan\n\nHi, thanks for your time on the call last week.\nCould we walk the site before the board meets?',
    )
  })

  it('becomes one email task, due today in Melbourne, on the company and the deal', () => {
    expect(taskBodyOf(RED, EMAIL, '2026-11-30')).toEqual({
      company_key: '201',
      subject: 'Northwind: the revised floor plan',
      body: 'Hi, thanks for your time on the call last week.\nCould we walk the site before the board meets?',
      due: '2026-11-30',
      kind: 'email',
      deal_id: '501',
    })
  })

  it("keeps within the task route's limits: a subject of 200 characters and a body of 2,000", () => {
    const long = {
      subject: 's'.repeat(250),
      subject_sources: [],
      lines: Array.from({ length: 30 }, () => ({ text: 'b'.repeat(100), sources: [] })),
    }
    const task = taskBodyOf(RED, long, '2026-11-30')
    expect(task.subject).toHaveLength(TASK_SUBJECT_MAX)
    expect(task.body).toHaveLength(TASK_BODY_MAX)
  })
})

describe("the review's sources", () => {
  it('are found by id, and a review with none has none', () => {
    const sources = sourceMapOf(readyReview())
    expect(sources.get('C1')?.label).toBe('Call with the CFO')
    expect(sources.get('Z9')).toBeUndefined()
    expect(sourceMapOf(undefined).size).toBe(0)
  })
})
