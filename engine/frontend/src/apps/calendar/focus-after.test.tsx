/**
 * Where the focus goes when the meeting that had it leaves its list (PLAN-V41 T2-4): the same
 * meeting in another list, the next one, the one before, then the heading. With a panel open, that
 * is where the focus goes when it closes.
 */
import { render, screen } from '@testing-library/react'
import { useRef } from 'react'
import { beforeEach, describe, expect, it } from 'vitest'
import { placesAfter, useFocusAfter } from './focus-after'

type Lists = Record<string, string[]>

const places = (lists: Lists) =>
  Object.entries(lists).flatMap(([list, ids]) => ids.map((id) => ({ id, list })))

describe('the places to try', () => {
  it.each<[string, { id: string; list: string }, Lists, Lists, string[]]>([
    [
      'the same meeting first, in its new list',
      { id: 'b', list: 'one' },
      { one: ['a', 'b', 'c'], two: ['d'] },
      { one: ['a', 'c'], two: ['b', 'd'] },
      ['b in two', 'c in one', 'a in one'],
    ],
    [
      'the ones after it, then the ones before it, the nearest first',
      { id: 'c', list: 'one' },
      { one: ['a', 'b', 'c', 'd', 'e'], two: [] },
      { one: ['a', 'b', 'd', 'e'], two: [] },
      ['d in one', 'e in one', 'b in one', 'a in one'],
    ],
    [
      'never one that left too, or one in another list',
      { id: 'b', list: 'one' },
      { one: ['a', 'b', 'c'], two: ['d'] },
      { one: ['a'], two: ['c', 'd'] },
      ['a in one'],
    ],
    ['none in an empty list', { id: 'a', list: 'one' }, { one: ['a'] }, { one: [] }, []],
    [
      'the first of its list for one nobody saw before',
      { id: 'x', list: 'one' },
      { one: ['a', 'b'] },
      { one: ['a', 'b'] },
      ['a in one', 'b in one'],
    ],
  ])('are %s', (_, had, was, now, expected) => {
    expect(
      placesAfter(had, places(was), places(now)).map(({ id, list }) => `${id} in ${list}`),
    ).toEqual(expected)
  })
})

/** Two lists of cards, each with a link and a step's button, and what was focused last. */
function Lists({ lists, leaving }: { lists: Lists; leaving?: { id: string; list: string } }) {
  const box = useRef<HTMLDivElement>(null)
  const lastFocus = useRef<HTMLElement>(null)
  useFocusAfter({
    lastRef: lastFocus,
    box,
    heading: (list) => document.getElementById(`heading-${list}`),
  })
  return (
    <div
      onFocus={(event) => {
        lastFocus.current = event.target
      }}
    >
      <div ref={box}>
        {Object.entries(lists).map(([list, ids]) => (
          <section key={list}>
            <h3 id={`heading-${list}`} tabIndex={-1}>
              {list}
            </h3>
            <ul>
              {ids.map((id) => (
                <li
                  key={id}
                  data-row-id={id}
                  data-row-list={list}
                  inert={leaving?.id === id && leaving.list === list}
                >
                  <a href="/">{`${id} in ${list}`}</a>
                  <span data-slot="next-step">
                    <button type="button">{`step of ${id} in ${list}`}</button>
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
      <button type="button">elsewhere</button>
    </div>
  )
}

const link = (name: string): HTMLElement => screen.getByRole('link', { name })

describe('the focus', () => {
  beforeEach(() => {
    document.body.replaceChildren()
  })

  it('follows the meeting to its new list, past its card that is still fading out', () => {
    const { rerender } = render(<Lists lists={{ one: ['a', 'b'], two: ['c'] }} />)
    link('b in one').focus()
    rerender(
      <Lists lists={{ one: ['a', 'b'], two: ['b', 'c'] }} leaving={{ id: 'b', list: 'one' }} />,
    )
    expect(link('b in two')).toHaveFocus()
    rerender(<Lists lists={{ one: ['a'], two: ['b', 'c'] }} />)
    expect(link('b in two')).toHaveFocus()
  })

  it('goes from the meeting’s button to its button there', () => {
    const { rerender } = render(<Lists lists={{ one: ['a', 'b'], two: [] }} />)
    screen.getByRole('button', { name: 'step of b in one' }).focus()
    rerender(<Lists lists={{ one: ['a'], two: ['b'] }} />)
    expect(screen.getByRole('button', { name: 'step of b in two' })).toHaveFocus()
  })

  it('goes to the next one’s link, then the one before, then the heading', () => {
    const { rerender } = render(<Lists lists={{ one: ['a', 'b', 'c'], two: ['d'] }} />)
    screen.getByRole('button', { name: 'step of b in one' }).focus()
    rerender(<Lists lists={{ one: ['a', 'c'], two: ['d'] }} />)
    expect(link('c in one')).toHaveFocus()
    rerender(<Lists lists={{ one: ['a'], two: ['d'] }} />)
    expect(link('a in one')).toHaveFocus()
    rerender(<Lists lists={{ one: [], two: ['d'] }} />)
    expect(screen.getByRole('heading', { name: 'one' })).toHaveFocus()
  })

  it('stays where it is when it is somewhere else, and waits for a panel to close', () => {
    const { rerender } = render(<Lists lists={{ one: ['a', 'b'], two: [] }} />)
    link('a in one').focus()
    screen.getByRole('button', { name: 'elsewhere' }).focus()
    rerender(<Lists lists={{ one: ['b'], two: [] }} />)
    expect(screen.getByRole('button', { name: 'elsewhere' })).toHaveFocus()

    // A panel has it, outside the page's own box.
    const panel = document.createElement('button')
    document.body.append(panel)
    link('b in one').focus()
    panel.focus()
    rerender(<Lists lists={{ one: [], two: ['b'] }} />)
    expect(panel).toHaveFocus()
    // Once the panel is gone, the next change puts it where the meeting went.
    panel.remove()
    rerender(<Lists lists={{ one: [], two: [] }} />)
    expect(screen.getByRole('heading', { name: 'two' })).toHaveFocus()
  })
})
