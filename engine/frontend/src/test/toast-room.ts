/**
 * Where the messages start, for a panel's test (`lib/toasts-above.ts`, PLAN-V41 T1-6).
 *
 *     atTheFoot({ 'Log call': 57 })       // before the panel opens
 *     ...
 *     expect(toastRoom()).toBe('73px')    // 57 and the gap of 16: clear of the row
 *
 * jsdom has no layout, so `atTheFoot` gives the panel's row of buttons the place it has on the
 * screen: the whole width, at the bottom, as tall as given. A row is known by words in it. The spy
 * goes away after the test (vite.config.ts restores mocks).
 */
import { vi } from 'vitest'

export function atTheFoot(rows: Record<string, number>): void {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: HTMLElement,
  ) {
    const found = this.classList.contains('border-t')
      ? Object.entries(rows).find(([words]) => this.textContent.includes(words))
      : undefined
    if (!found) return new DOMRect()
    const [, height] = found
    return new DOMRect(0, window.innerHeight - height, window.innerWidth, height)
  })
}

/** How far up from the bottom edge a message starts for an open box. '': at its usual place. */
export const toastRoom = (): string =>
  document.documentElement.style.getPropertyValue('--toast-room')
