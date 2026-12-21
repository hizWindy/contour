/**
 * Keeps a reader's place when a press makes part of the page longer or shorter (PLAN-V40 T4-5):
 * "Show less" folds a long list and its button jumps up the page, and "Less" does the same to a
 * long note. Without this, the screen was left showing whatever came after.
 *
 * `first` is brought into view, then `last`, each by the least scroll that shows it, so when both
 * fit they both show, and when they can't, `last` wins. The page moves at once: nothing slides,
 * so reduced motion has nothing to turn off. Each element's own scroll margin keeps it clear of
 * the top bar, and the page's own room keeps it clear of a phone's bar (`lib/use-bar-room.ts`).
 * It works the same in a box that scrolls by itself, like the company's dialog.
 *
 * "The least scroll" can't keep a tall element's top in view: one taller than the screen is
 * shown by its bottom edge. So a caller that needs the top asks `fitsInView` first. After "More"
 * on a text taller than the screen, the page then stays put, with the text's first line where it
 * was (found in the T4-5 check: the reader landed in the middle of the text).
 */
export function keepInView(
  first: Element | null | undefined,
  last: Element | null | undefined,
): void {
  for (const element of [first, last]) {
    // jsdom has no layout, so no scrolling either.
    if (element && typeof element.scrollIntoView === 'function') {
      element.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' })
    }
  }
}

/** A length from computed style, in pixels: "auto" and "" are 0. */
function px(value: string): number {
  const found = Number.parseFloat(value)
  return Number.isFinite(found) ? found : 0
}

/** The box that scrolls `element`: its nearest ancestor that scrolls now, else the page. */
function scrollerOf(element: Element): Element {
  for (let up = element.parentElement; up; up = up.parentElement) {
    const { overflowY } = getComputedStyle(up)
    if ((overflowY === 'auto' || overflowY === 'scroll') && up.scrollHeight > up.clientHeight) {
      return up
    }
  }
  return document.scrollingElement ?? document.documentElement
}

/**
 * True when `first` and `last` fit on the screen together: from the top of `first`, with its room
 * above, to the bottom of `last`, with its room under, inside what the box that scrolls them
 * shows, less the room it keeps for a phone's bar.
 */
export function fitsInView(first: Element, last: Element): boolean {
  const scroller = scrollerOf(first)
  const kept = getComputedStyle(scroller)
  const shown = scroller.clientHeight - px(kept.scrollPaddingTop) - px(kept.scrollPaddingBottom)
  const top = first.getBoundingClientRect().top - px(getComputedStyle(first).scrollMarginTop)
  const bottom =
    last.getBoundingClientRect().bottom + px(getComputedStyle(last).scrollMarginBottom)
  return bottom - top <= shown
}
