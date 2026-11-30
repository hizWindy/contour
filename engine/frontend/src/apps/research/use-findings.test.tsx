/**
 * The findings stream (`use-findings.ts`, PLAN-V29 T3-3, choice 21): it opens on the report's
 * relay, reads one event a message, opens again after a break from the last finding read (so none
 * is missed and none shows twice), stops once the report says it is over or gone, and closes when
 * it is no longer wanted. Made-up names only.
 */
import { act, renderHook, waitFor } from '@testing-library/react'
import { StrictMode, type ReactNode } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { FakeEventSource } from '@/test/fake-event-source'
import { REPORT_ID, runEvent } from './test-reports'
import { findingsUrl, useFindings, type FindingsCheck } from './use-findings'

function finding(seq: number, text: string) {
  return runEvent(seq, 'finding', {
    company: 'Northwind',
    text,
    source_url: 'https://news.example.com/northwind',
  })
}

function texts(feed: readonly { type: string; event: { data: unknown } }[]): string[] {
  return feed
    .filter((item) => item.type === 'finding')
    .map((item) => String((item.event.data as { text: string }).text))
}

describe('useFindings', () => {
  it('opens on the report’s findings, after the last one read', () => {
    expect(findingsUrl(REPORT_ID, 0)).toBe(
      `/api/v1/companies/research/reports/${REPORT_ID}/findings?after=0`,
    )
    const { result } = renderHook(() =>
      useFindings(REPORT_ID, { enabled: true, check: () => Promise.resolve('running') }),
    )
    expect(FakeEventSource.instances).toHaveLength(1)
    expect(FakeEventSource.last().url).toBe(findingsUrl(REPORT_ID, 0))
    act(() => {
      FakeEventSource.last().emitOpen()
    })
    expect(result.current.connection).toBe('live')
  })

  it('opens again after a break, from the last finding, and shows none twice', async () => {
    const check = vi.fn<() => Promise<FindingsCheck>>(() => Promise.resolve('running'))
    const { result } = renderHook(() =>
      useFindings(REPORT_ID, { enabled: true, check, backoffMs: 5, maxBackoffMs: 5 }),
    )
    const first = FakeEventSource.last()
    act(() => {
      first.emitOpen()
      first.emitMessage(finding(1, 'Northwind hired 40 staff.'))
      first.emitMessage(finding(2, 'Northwind has a new chief.'))
      first.emitError({ closed: true })
    })
    expect(first.closedByClient).toBe(true)
    expect(result.current.connection).toBe('reconnecting')

    await waitFor(() => {
      expect(FakeEventSource.instances).toHaveLength(2)
    })
    expect(check).toHaveBeenCalledTimes(1)
    const second = FakeEventSource.last()
    expect(second.url).toBe(findingsUrl(REPORT_ID, 2))
    act(() => {
      second.emitOpen()
      // The relay replays from `after`, and a repeat changes nothing.
      second.emitMessage(finding(2, 'Northwind has a new chief.'))
      second.emitMessage(finding(3, 'Northwind leases a second floor.'))
    })
    expect(texts(result.current.state.feed)).toEqual([
      'Northwind hired 40 staff.',
      'Northwind has a new chief.',
      'Northwind leases a second floor.',
    ])
  })

  it('stops once the run has finished and the report says it is over', async () => {
    const check = vi.fn<() => Promise<FindingsCheck>>(() => Promise.resolve('over'))
    const { result } = renderHook(() => useFindings(REPORT_ID, { enabled: true, check }))
    const stream = FakeEventSource.last()
    act(() => {
      stream.emitMessage(finding(1, 'Northwind hired 40 staff.'))
      stream.emitMessage(runEvent(2, 'run_finished', { status: 'done', cost_usd: '0.41' }))
    })
    // The last event closes the stream at once, and the report is read with no wait.
    expect(stream.closedByClient).toBe(true)
    await waitFor(() => {
      expect(result.current.connection).toBe('closed')
    })
    expect(check).toHaveBeenCalledTimes(1)
    expect(result.current.state.finished).toBe(true)
    expect(FakeEventSource.instances).toHaveLength(1)
  })

  it('says it is lost when the report can no longer be read, and stops', async () => {
    const check = vi.fn<() => Promise<FindingsCheck>>(() => Promise.resolve('lost'))
    const { result } = renderHook(() =>
      useFindings(REPORT_ID, { enabled: true, check, backoffMs: 5 }),
    )
    act(() => {
      FakeEventSource.last().emitError({ closed: true })
    })
    await waitFor(() => {
      expect(result.current.lost).toBe(true)
    })
    expect(result.current.connection).toBe('closed')
    expect(FakeEventSource.instances).toHaveLength(1)
  })

  it('reads the report again, not the stream, while a finished run’s report is still being filled', async () => {
    const answers: FindingsCheck[] = ['running', 'over']
    const check = vi.fn<() => Promise<FindingsCheck>>(() =>
      Promise.resolve(answers.shift() ?? 'over'),
    )
    const { result } = renderHook(() =>
      useFindings(REPORT_ID, { enabled: true, check, backoffMs: 5, maxBackoffMs: 5 }),
    )
    act(() => {
      FakeEventSource.last().emitMessage(runEvent(1, 'run_finished', { status: 'done' }))
    })
    await waitFor(() => {
      expect(result.current.connection).toBe('closed')
    })
    expect(check).toHaveBeenCalledTimes(2)
    expect(FakeEventSource.instances).toHaveLength(1)
  })

  it('opens nothing while not wanted, and closes when it no longer is', () => {
    const check = () => Promise.resolve<FindingsCheck>('running')
    const { rerender, result } = renderHook(
      ({ enabled }: { enabled: boolean }) => useFindings(REPORT_ID, { enabled, check }),
      { initialProps: { enabled: false } },
    )
    expect(FakeEventSource.instances).toHaveLength(0)
    expect(result.current.connection).toBe('closed')

    rerender({ enabled: true })
    const stream = FakeEventSource.last()
    rerender({ enabled: false })
    expect(stream.closedByClient).toBe(true)
  })

  it('leaves one stream open under StrictMode’s second mount', () => {
    const wrapper = ({ children }: { children: ReactNode }) => <StrictMode>{children}</StrictMode>
    renderHook(
      () => useFindings(REPORT_ID, { enabled: true, check: () => Promise.resolve('running') }),
      { wrapper },
    )
    const open = FakeEventSource.instances.filter((stream) => !stream.closedByClient)
    expect(open).toHaveLength(1)
  })
})
