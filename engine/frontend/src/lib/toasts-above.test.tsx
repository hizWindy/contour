/**
 * The messages' room over an open box (PLAN-V41 T1-6): no message covers the box's own row of
 * buttons. The rule is a plain function with its table. jsdom has no layout, so the rows' places
 * are faked where the page is asked.
 */
import { act, render } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { roomAbove, toastsAbove } from './toasts-above'

const PHONE = { width: 390, height: 844 }
const SMALL = { width: 375, height: 667 }
const LAPTOP = { width: 1440, height: 900 }
const NARROW = { width: 1024, height: 768 }
/** A message's usual place: above the phone's Menu (60px), and Sonner's own on a laptop. */
const OVER_MENU = 76
const USUAL = 24

/** A row, as its two sides and its top and bottom edge. */
function row(left: number, right: number, top: number, bottom: number): DOMRect {
  return new DOMRect(left, top, right - left, bottom - top)
}

describe('how far up a message starts', () => {
  it.each<[string, DOMRect[], { width: number; height: number }, number, number]>([
    ['nothing is open', [], PHONE, OVER_MENU, 0],
    ['a tall card’s buttons', [row(16, 374, 690, 828)], PHONE, OVER_MENU, 170],
    ['on a small phone', [row(16, 359, 523, 651)], SMALL, OVER_MENU, 160],
    ['a short card in the middle: they never meet', [row(16, 374, 500, 560)], PHONE, OVER_MENU, 0],
    ['a panel’s foot on a phone', [row(0, 390, 674, 844)], PHONE, OVER_MENU, 186],
    ['a low foot, under the message already', [row(0, 390, 790, 844)], PHONE, OVER_MENU, 0],
    [
      'the card’s buttons over its pill: above both',
      [row(16, 374, 600, 672), row(60, 330, 680, 740)],
      PHONE,
      OVER_MENU,
      260,
    ],
    [
      'the pill of a short card: between the two there is no room, and above is not needed',
      [row(16, 374, 430, 500), row(60, 330, 508, 568)],
      PHONE,
      OVER_MENU,
      0,
    ],
    ['a panel’s foot on a laptop', [row(864, 1440, 843, 900)], LAPTOP, USUAL, 73],
    ['a card in the middle of a laptop: beside it', [row(520, 920, 760, 830)], LAPTOP, USUAL, 0],
    ['the same card on a narrow one', [row(312, 712, 620, 690)], NARROW, USUAL, 164],
    ['a row that isn’t drawn', [row(0, 0, 0, 0)], PHONE, OVER_MENU, 0],
  ])('%s', (_name, rows, screen, usual, expected) => {
    expect(roomAbove(rows, screen, usual)).toBe(expected)
  })
})

const room = (): string => document.documentElement.style.getPropertyValue('--toast-room')

/** A box's foot, 57px tall at the very bottom of the window. */
function Foot({ state = 'open', covered = false }: { state?: string; covered?: boolean }) {
  return (
    <div role="dialog" data-state={state}>
      <div inert={covered}>
        <div data-testid="foot" ref={toastsAbove} />
      </div>
    </div>
  )
}

describe('the row of a box', () => {
  beforeEach(() => {
    const { innerWidth, innerHeight } = window
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement,
    ) {
      const isFoot = this.dataset.testid === 'foot'
      return isFoot ? row(0, innerWidth, innerHeight - 57, innerHeight) : new DOMRect()
    })
  })

  it('keeps the messages above it while it shows', () => {
    const { unmount } = render(<Foot />)
    expect(room()).toBe('73px')
    unmount()
    expect(room()).toBe('')
  })

  it('touches neither the page’s scrolling nor the room of a page’s bar', () => {
    const { style } = document.documentElement
    render(<Foot />)
    expect(style.getPropertyValue('scroll-padding-bottom')).toBe('')
    expect(style.getPropertyValue('--bottom-bar')).toBe('')
  })

  it('lets go at once when its box closes, before it has left the screen', async () => {
    const { rerender } = render(<Foot />)
    expect(room()).toBe('73px')
    rerender(<Foot state="closed" />)
    // The browser tells of the change a moment later, before it draws.
    await act(() => Promise.resolve())
    expect(room()).toBe('')
  })

  it('doesn’t count while another view covers it', () => {
    render(<Foot covered />)
    expect(room()).toBe('')
  })

  it('leaves the room of the other box when one of two goes', () => {
    const { rerender } = render(
      <>
        <Foot key="a" />
        <Foot key="b" />
      </>,
    )
    rerender(<Foot key="b" />)
    expect(room()).toBe('73px')
  })
})
