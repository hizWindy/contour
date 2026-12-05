/**
 * The review's plain parts (PLAN-V29 choices 33 and 35): its sources by id, the email as text for
 * Copy, and the email as one HubSpot task within the task route's limits. Made-up names only.
 */
import { describe, expect, it } from 'vitest'
import { fillsOut, oldReview, readyReview, RED, sampleReview } from './fixtures'
import {
  callsRead,
  emailText,
  plainSourcesOf,
  sentFills,
  sourceMapOf,
  stepTaskOf,
  TASK_BODY_MAX,
  TASK_SUBJECT_MAX,
  taskBodyOf,
} from './review-data'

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
    expect(sources.get('C1')?.label).toBe('HubSpot call, 12 Nov 2026')
    expect(sources.get('Z9')).toBeUndefined()
    expect(sourceMapOf(undefined).size).toBe(0)
  })

  it('go to the source line in the plain shape: kind, date and who, never the label (PLAN-V32 T1-2)', () => {
    const sources = sourceMapOf(readyReview())
    expect(plainSourcesOf(['F3', 'C1', 'Z9'], sources)).toEqual([
      { id: 'F3', kind: 'checks', date: null, url: null },
      {
        id: 'C1',
        kind: 'call',
        date: '2026-11-12',
        url: 'https://app.hubspot.com/contacts/1/record/0-48/9001',
        who: 'Jo Sample with Dana Reid',
      },
    ])
    expect(plainSourcesOf([], sources)).toEqual([])
    // A review saved before PLAN-V32: the checks' facts are the deal's, and no one is named.
    expect(plainSourcesOf(['F3', 'C1'], sourceMapOf(oldReview()))).toEqual([
      { id: 'F3', kind: 'deal', date: null, url: null },
      {
        id: 'C1',
        kind: 'call',
        date: '2026-11-12',
        url: 'https://app.hubspot.com/contacts/1/record/0-48/9001',
      },
    ])
  })

  it('count the calls the review read: those its lines cite, each once, or the count it sent', () => {
    expect(callsRead(readyReview())).toBe(1)
    expect(callsRead(sampleReview())).toBe(2)
    expect(callsRead(readyReview({ sources: [] }))).toBeNull()
    expect(
      callsRead(readyReview({ sources: [], stage_count: { what: 'calls', count: 10 } })),
    ).toBe(10)
    expect(
      callsRead(readyReview({ sources: [], stage_count: { what: 'news_items', count: 4 } })),
    ).toBeNull()
  })
})

describe('a step as a task (PLAN-V32 choice 18)', () => {
  it('takes the step as its subject and its why as its body, due today, on the company and deal', () => {
    expect(
      stepTaskOf(
        RED,
        { text: 'Book a site walk with the CFO.', why: 'The CFO asked to see the space.' },
        'call',
        '2026-11-30',
      ),
    ).toEqual({
      company_key: '201',
      subject: 'Book a site walk with the CFO.',
      body: 'The CFO asked to see the space.',
      due: '2026-11-30',
      kind: 'call',
      deal_id: '501',
    })
    // No why: an empty body, as the task route allows.
    expect(stepTaskOf(RED, { text: 'Send the plan.' }, 'todo', '2026-11-30').body).toBe('')
    expect(stepTaskOf(RED, { text: 's'.repeat(250) }, 'todo').subject).toHaveLength(
      TASK_SUBJECT_MAX,
    )
  })
})

describe('what a sent fill did (PLAN-V32 choice 14)', () => {
  it("shows the log's marks for this review once sent, and nothing before or for another review", () => {
    const review = readyReview()
    expect(sentFills(review, null).size).toBe(0)
    expect(sentFills(review, fillsOut()).size).toBe(0)
    const sent = fillsOut({
      status: 'done',
      fills: fillsOut().fills.map((line) => ({ ...line, state: 'written' as const })),
    })
    expect(sentFills(review, sent).get('second_contact_talked_to')?.state).toBe('written')
    expect(sentFills({ id: 'another' }, sent).size).toBe(0)
  })
})
