/**
 * A busy button's look (DESIGN.md "A busy button keeps the focus"): while its change is on its
 * way it is dimmed and marked `aria-disabled`, never `disabled`, so the focus stays on it. One
 * class for the tab's pages, so they all wait the same way.
 */
export const WAITS = 'aria-disabled:opacity-50'
