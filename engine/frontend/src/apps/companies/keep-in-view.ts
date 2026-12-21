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
