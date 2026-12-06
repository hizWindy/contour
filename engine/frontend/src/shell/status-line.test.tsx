/**
 * A project's status line (PLAN-V33 T5-1, choice 33), the rules on their own: the first fact with a
 * number above 0 shows, in bold, one and many read right, "Nothing new" with none, the room while a
 * fact before it loads, a fact that can't say skipped (T5-5), and no line when none is above 0 and
 * one couldn't say, or there is nothing to say.
 */
import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { countOf, listCount, statusOf, type StatusFact, type StatusWords } from './status-facts'
import { StatusLine } from './status-line'

const DEALS: StatusWords = {
  noun: ['deal', 'deals'],
  tail: ['needs a next step', 'need a next step'],
}
const CALLS: StatusWords = { noun: ['call', 'calls'], tail: 'prepped today' }

const fact = (count: StatusFact['count'], words: StatusWords = DEALS): StatusFact => ({
  count,
  ...words,
})

describe('a status line (choice 33)', () => {
  it('shows the first fact with a number above 0, in the list’s order', () => {
    expect(statusOf([fact(0), fact(3, CALLS)])).toEqual({
      kind: 'fact',
      strong: '3 calls',
      tail: 'prepped today',
    })
    expect(statusOf([fact(2), fact(3, CALLS)])).toMatchObject({ strong: '2 deals' })
  })

  it('reads right for one and for many', () => {
    expect(statusOf([fact(1)])).toEqual({
      kind: 'fact',
      strong: '1 deal',
      tail: 'needs a next step',
    })
    expect(statusOf([fact(2)])).toEqual({
      kind: 'fact',
      strong: '2 deals',
      tail: 'need a next step',
    })
    expect(statusOf([fact(1, CALLS)])).toEqual({
      kind: 'fact',
      strong: '1 call',
      tail: 'prepped today',
    })
    expect(statusOf([fact(1250, CALLS)])).toMatchObject({ strong: '1,250 calls' })
  })

  it('says "Nothing new" with no number above 0', () => {
    expect(statusOf([fact(0), fact(0, CALLS)])).toEqual({ kind: 'nothing_new' })
  })

  it('keeps its room while a fact before the first above 0 loads', () => {
    expect(statusOf([fact(undefined), fact(3, CALLS)])).toEqual({ kind: 'pending' })
    expect(statusOf([fact(0), fact(undefined, CALLS)])).toEqual({ kind: 'pending' })
    // A fact after the one shown doesn't hold it up.
    expect(statusOf([fact(2), fact(undefined, CALLS)])).toMatchObject({ kind: 'fact' })
  })

  it('skips a fact that can’t say, a failed read or a list that says why it is empty (T5-5)', () => {
    expect(statusOf([fact(null), fact(3, CALLS)])).toEqual({
      kind: 'fact',
      strong: '3 calls',
      tail: 'prepped today',
    })
    expect(statusOf([fact(2), fact(null, CALLS)])).toMatchObject({ strong: '2 deals' })
    // A fact after a skipped one still keeps the line's room while it loads.
    expect(statusOf([fact(null), fact(undefined, CALLS)])).toEqual({ kind: 'pending' })
  })

  it('has no line, never "Nothing new", when none is above 0 and one couldn’t say', () => {
    expect(statusOf([fact(null)])).toEqual({ kind: 'none' })
    expect(statusOf([fact(null), fact(0, CALLS)])).toEqual({ kind: 'none' })
    expect(statusOf([fact(0), fact(null, CALLS)])).toEqual({ kind: 'none' })
    expect(statusOf([fact(null), fact(null, CALLS)])).toEqual({ kind: 'none' })
  })

  it('has no line with nothing to say', () => {
    expect(statusOf([])).toEqual({ kind: 'none' })
  })

  it('counts a read once its data is there, even while a newer read fails', () => {
    const page = { total: 4 }
    expect(countOf({ data: page, isError: false }, (data) => data.total)).toBe(4)
    expect(countOf({ data: page, isError: true }, (data) => data.total)).toBe(4)
    expect(
      countOf<typeof page>({ data: undefined, isError: true }, (data) => data.total),
    ).toBeNull()
    expect(
      countOf<typeof page>({ data: undefined, isError: false }, (data) => data.total),
    ).toBeUndefined()
  })

  it('can’t count a list that is empty and says why, so it has no line (T5-5)', () => {
    const why = 'Your account has no HubSpot user, so Me is empty.'
    expect(listCount(0, why)).toBeNull()
    expect(listCount(0, null)).toBe(0)
    expect(listCount(0, '')).toBe(0)
    expect(listCount(2, why)).toBe(2)
    const empty = { total: 0, sentence: why }
    expect(
      statusOf([
        fact(
          countOf({ data: empty, isError: false }, (data) => listCount(data.total, data.sentence)),
        ),
      ]),
    ).toEqual({ kind: 'none' })
  })
})

describe('the line on screen', () => {
  it('puts the number and what it counts in bold, and the rest in quiet words', () => {
    const { container } = render(<StatusLine facts={[fact(0), fact(2)]} />)
    expect(container).toHaveTextContent('2 deals need a next step')
    const strong = screen.getByText('2 deals')
    expect(strong.tagName).toBe('STRONG')
    expect(strong).toHaveClass('font-semibold', 'text-foreground')
    expect(container.querySelector('[data-slot="status-line"]')).toHaveClass(
      'text-ui',
      'text-muted-foreground',
    )
  })

  it('says "Nothing new", keeps its room hidden from a screen reader, or shows nothing', () => {
    const { container, rerender } = render(<StatusLine facts={[fact(0)]} />)
    expect(container).toHaveTextContent('Nothing new')
    expect(container.querySelector('strong')).toBeNull()
    rerender(<StatusLine facts={[fact(undefined)]} />)
    const room = container.querySelector('[data-slot="status-room"]')
    expect(room).toHaveAttribute('aria-hidden', 'true')
    expect(container).toHaveTextContent('')
    rerender(<StatusLine facts={[fact(null)]} />)
    expect(container).toBeEmptyDOMElement()
  })
})
