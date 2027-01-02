import { describe, expect, it } from 'vitest'
import { thankYouTask } from './thank-you-task'

const EMAIL = { subject: 'Thank you for your time ', body: 'Hi Jo,\n\nThank you.\n' }
const NORTHWIND = { id: 't-1', company_key: '101', company_name: 'Northwind' }

describe('a task from a thank-you email (PLAN-V41 T3-4)', () => {
  it('is an email to send today, about this company, with the email as it stands', () => {
    // 9:00 am on Wednesday 18 Nov 2026 in Melbourne.
    const draft = thankYouTask(NORTHWIND, EMAIL, 'u-1', new Date('2026-11-17T22:00:00Z'))
    expect(draft).toMatchObject({
      action: 'task',
      kind: 'email',
      by: 'u-1',
      subject: 'Thank you for your time',
      body: 'Hi Jo,\n\nThank you.',
      due: '2026-11-18',
      forWhom: null,
      company: { found: { key: '101', name: 'Northwind' } },
      // The email it is for, so that it says "Task added" (T2-11).
      thankYouId: 't-1',
    })
    expect(draft.when).toBe(draft.whenStart)
  })

  it('is for Monday when the meeting’s notes are sent at a weekend', () => {
    // Saturday 21 Nov 2026, 10:00 am in Melbourne.
    const due = (now: string) => thankYouTask(NORTHWIND, EMAIL, null, new Date(now)).due
    expect(due('2026-11-20T23:00:00Z')).toBe('2026-11-23')
    expect(due('2026-11-21T23:00:00Z')).toBe('2026-11-23')
  })

  it('asks for the company when the meeting has none in HubSpot', () => {
    const none = { id: 't-1', company_key: null, company_name: 'Sample Labs' }
    expect(thankYouTask(none, EMAIL, null).company).toMatchObject({
      found: null,
      heard: 'Sample Labs',
    })
  })
})
