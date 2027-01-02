/**
 * Call tips' answers for the tests (PLAN-V41 T3-8), with made-up names only. The day is Monday 16
 * November 2026, Melbourne time, as in History's tests. Only tests import it; the app never does.
 */
import type { CallTip, MyCallTips, TipCall } from '@/api/hooks/call-tips'

/** One of my calls that a tip was seen in. */
export function tipCall(change: Partial<TipCall> = {}): TipCall {
  return {
    key: 'hubspot:9001',
    called_at: '2026-11-09T01:30:00Z',
    company_key: '101',
    company_name: 'Sample Logistics Pty Ltd',
    person_name: 'Jo Sample',
    note: 'Asked when the Perth lease ends. June 2028, and she wants a floor plan.',
    note_id: null,
    hubspot_url: 'https://app.hubspot.com/contacts/1/record/0-48/9001',
    ...change,
  }
}

/** The tip seen in most of my best calls. */
export function callTip(change: Partial<CallTip> = {}): CallTip {
  return {
    words: 'You asked about the lease in 3 of your 9 best calls.',
    times: 3,
    calls: [
      tipCall(),
      tipCall({
        key: 'note:n2',
        called_at: '2026-11-15T22:10:00Z',
        company_key: '102',
        company_name: 'Northwind Pty Ltd',
        person_name: null,
        note: 'They signed for two floors. Asked what happens to the old lease.',
        note_id: 'n2',
        hubspot_url: null,
      }),
      tipCall({
        key: 'hubspot:9003',
        called_at: '2026-10-22T03:00:00Z',
        company_key: null,
        company_name: null,
        person_name: 'Sam',
        note: null,
        hubspot_url: null,
      }),
    ],
    ...change,
  }
}

/** Two tips, written this morning. */
export function callTips(change: Partial<MyCallTips> = {}): MyCallTips {
  return {
    state: 'ready',
    sentence: null,
    tips: [
      callTip(),
      callTip({
        words: 'You agreed on the next step before you hung up in 2 of your 9 best calls.',
        times: 2,
        calls: [tipCall()],
      }),
    ],
    best_calls: 9,
    connected_calls: null,
    calls_needed: 20,
    written_at: '2026-11-08T20:31:00Z',
    copied_at: '2026-11-15T19:00:00Z',
    ...change,
  }
}

/** None yet: too few calls, with how many I have. */
export function noCallTips(change: Partial<MyCallTips> = {}): MyCallTips {
  return callTips({
    state: 'not_enough',
    sentence: 'Not enough calls yet. Tips need about 20 connected calls with notes.',
    tips: [],
    best_calls: 0,
    connected_calls: 7,
    written_at: null,
    ...change,
  })
}
