import { vi } from 'vitest'

/**
 * Makes the test window a phone: every `max-width` media query matches (the phone, the tablet and
 * the under-a-laptop ones) and no `min-width` query does, and the pointer is a finger. The spy
 * goes away after the test (vite.config.ts restores mocks).
 *
 *     asPhone()
 *     renderWithProviders(<Page />)
 */
export function asPhone(): void {
  vi.spyOn(window, 'matchMedia').mockImplementation((query: string): MediaQueryList => ({
    matches: query.includes('max-width') || query.includes('pointer: coarse'),
    media: query,
    onchange: null,
    addListener: () => undefined,
    removeListener: () => undefined,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    dispatchEvent: () => false,
  }))
}

/** A wide screen: every `min-width` query matches (a laptop), no `max-width` one does. */
export function asLaptop(): void {
  vi.spyOn(window, 'matchMedia').mockImplementation((query: string): MediaQueryList => ({
    matches: query.includes('min-width'),
    media: query,
    onchange: null,
    addListener: () => undefined,
    removeListener: () => undefined,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    dispatchEvent: () => false,
  }))
}

/** True when `query` matches a window `width` px wide, with a finger (`touch`) or a mouse. */
function matchesAt(query: string, width: number, touch: boolean): boolean {
  return query.split(',').some((part) => {
    const tests = [...part.matchAll(/\(([a-z-]+):\s*([^)]+)\)/g)]
    return (
      tests.length > 0 &&
      tests.every(([, feature = '', given = '']) => {
        const value = given.trim()
        if (feature === 'min-width') return width >= Number.parseFloat(value)
        if (feature === 'max-width') return width <= Number.parseFloat(value)
        if (feature === 'pointer') return value === (touch ? 'coarse' : 'fine')
        if (feature === 'hover') return value === (touch ? 'none' : 'hover')
        return false // reduced motion, dark mode and the rest: not asked for
      })
    )
  })
}

/**
 * A window of this width, worked out query by query as a browser would, with a finger under
 * 1024px (`touch`). For a width between a phone and a laptop, like 700px: the side menu is still
 * a panel from the left there, and the phone's Menu at the bottom isn't (PLAN-V33 T5-4).
 *
 *     asWidth(700)
 *     renderWithProviders(<Page />)
 */
export function asWidth(width: number, touch = width < 1024): void {
  vi.spyOn(window, 'matchMedia').mockImplementation((query: string): MediaQueryList => ({
    matches: matchesAt(query, width, touch),
    media: query,
    onchange: null,
    addListener: () => undefined,
    removeListener: () => undefined,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    dispatchEvent: () => false,
  }))
}
