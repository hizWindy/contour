import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest'
import { REDUCED_MOTION } from '@/lib/use-media-query'
import {
  HAND_OVER_MS,
  LONGEST_WAIT_MS,
  SPLASH_ID,
  TABLET,
  WIDE,
  takeSplash,
  whenStarted,
  type StartingRouter,
} from '.'
import { LAPTOP } from './laptop'
import { PHONE } from './phone'
import { TABLET as TABLET_MAP } from './tablet'

/*
  The installed app's splash (option C, "Site model"): when it plays, how long the Navy waits, and
  how it lifts away. The look itself is checked in play.test.ts.
*/

/** The first frame, as index.html has it. */
function firstFrame(): HTMLElement {
  const box = document.createElement('div')
  box.id = SPLASH_ID
  box.setAttribute('aria-hidden', 'true')
  box.innerHTML = '<svg class="splash-mark" viewBox="4 8 24 16"><path d="M6 21" /></svg>'
  document.body.append(box)
  return box
}

/** Where this visit is: a browser tab unless told otherwise, on a phone, with motion allowed. */
function viewAs(options: {
  installed?: boolean
  wide?: boolean
  tablet?: boolean
  still?: boolean
}) {
  const matching = new Set<string>()
  if (options.installed === true) matching.add('(display-mode: standalone)')
  if (options.wide === true) matching.add(WIDE)
  if (options.tablet === true) matching.add(TABLET)
  if (options.still === true) matching.add(REDUCED_MOTION)
  vi.spyOn(window, 'matchMedia').mockImplementation(
    (query: string) =>
      ({
        matches: matching.has(query),
        media: query,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
      }) as unknown as MediaQueryList,
  )
}

/** jsdom has no animations: a stand-in for the Navy's lift that finishes at once. */
function watchLift(
  box: HTMLElement,
): Mock<(frames: Keyframe[], options: KeyframeAnimationOptions) => Animation> {
  const animate = vi.fn(
    (_frames: Keyframe[], _options: KeyframeAnimationOptions) =>
      ({ finished: Promise.resolve() }) as unknown as Animation,
  )
  box.animate = animate
  return animate
}

/** A promise the test settles. */
function later() {
  let settle = (): void => undefined
  const promise = new Promise<void>((resolve) => {
    settle = resolve
  })
  return { promise, settle }
}

/** Moves the fake clock, letting promises and the hill's code run on the way. */
async function after(ms: number): Promise<void> {
  await vi.advanceTimersByTimeAsync(ms)
}

/** Waits for the hill to be built, and says when that was on the fake clock. */
async function built(box: HTMLElement): Promise<number> {
  for (let step = 0; step < 50 && !box.classList.contains('is-playing'); step += 1) {
    await after(1)
  }
  expect(box.classList.contains('is-playing')).toBe(true)
  return performance.now()
}

beforeEach(async () => {
  // The hill's code loads on demand. Loaded once here, it comes at once in the tests below.
  await Promise.all([import('./play'), import('./phone'), import('./tablet'), import('./laptop')])
  window.sessionStorage.clear()
  window.history.replaceState(null, '', '/')
  viewAs({})
})

afterEach(() => {
  document.getElementById(SPLASH_ID)?.remove()
  window.sessionStorage.clear()
  window.history.replaceState(null, '', '/')
})

describe('when it plays', () => {
  it('never in a browser tab: the box goes, and nothing more loads', () => {
    firstFrame()
    expect(takeSplash()).toBeNull()
    expect(document.getElementById(SPLASH_ID)).toBeNull()
  })

  it('in the installed app, shown from the first frame', () => {
    viewAs({ installed: true })
    const box = firstFrame()
    expect(takeSplash()).not.toBeNull()
    expect(box).toHaveClass('is-shown')
  })

  it('in the home-screen app of an older iPhone, which only the code knows as the app', () => {
    Object.defineProperty(navigator, 'standalone', { value: true, configurable: true })
    try {
      const box = firstFrame()
      expect(takeSplash()).not.toBeNull()
      expect(box).toHaveClass('is-shown')
    } finally {
      Reflect.deleteProperty(navigator, 'standalone')
    }
  })

  it('in a browser tab whose address asks for it, and the address then drops it, keeping the rest', () => {
    window.history.replaceState(null, '', '/companies?q=acme&splash#top')
    const box = firstFrame()
    expect(takeSplash()).not.toBeNull()
    expect(box).toHaveClass('is-shown')
    expect(`${window.location.pathname}${window.location.search}${window.location.hash}`).toBe(
      '/companies?q=acme#top',
    )
  })

  it('takes nothing out of an address that does not ask for it', () => {
    window.history.replaceState(null, '', '/companies?q=acme#top')
    firstFrame()
    takeSplash()
    expect(`${window.location.pathname}${window.location.search}${window.location.hash}`).toBe(
      '/companies?q=acme#top',
    )
  })

  it('without a box (an old index.html kept by the browser), does nothing', () => {
    viewAs({ installed: true })
    expect(takeSplash()).toBeNull()
  })
})

describe('the hand-over', () => {
  it('builds the hill, and the Navy lifts at the hand-over even when the page was ready long before', async () => {
    vi.useFakeTimers()
    viewAs({ installed: true })
    const box = firstFrame()
    const lift = watchLift(box)
    const ready = later()
    takeSplash()?.play(ready.promise)
    const start = await built(box)
    expect(box.querySelectorAll('.splash-layer')).toHaveLength(PHONE.layers.length)
    expect(box.querySelector('.splash-name')).not.toBeNull()
    // The code has come, so the first frame's own way out (index.css, after 8s) is off.
    expect(box.style.animation).toContain('none')

    ready.settle()
    await after(start + HAND_OVER_MS - 100 - performance.now())
    expect(lift).not.toHaveBeenCalled()
    expect(box.style.pointerEvents).toBe('')

    await after(200)
    expect(lift).toHaveBeenCalledTimes(1)
    expect(box).toHaveClass('is-leaving')
    expect(box.style.pointerEvents).toBe('none')
    await after(0)
    expect(document.getElementById(SPLASH_ID)).toBeNull()
  })

  it('waits for a slow page, then gives it two frames to draw before it lifts', async () => {
    vi.useFakeTimers()
    viewAs({ installed: true })
    const box = firstFrame()
    const lift = watchLift(box)
    const ready = later()
    takeSplash()?.play(ready.promise)
    await built(box)

    await after(4000)
    expect(lift).not.toHaveBeenCalled()
    ready.settle()
    await after(5)
    expect(lift).not.toHaveBeenCalled()
    await after(60)
    expect(lift).toHaveBeenCalledTimes(1)
  })

  it('lifts on a page that failed to load too: it has a page to show', async () => {
    vi.useFakeTimers()
    viewAs({ installed: true })
    const box = firstFrame()
    const lift = watchLift(box)
    takeSplash()?.play(Promise.reject(new Error('offline')))
    await after(HAND_OVER_MS + 200)
    expect(lift).toHaveBeenCalledTimes(1)
  })

  it('never waits longer than 8s for the page', async () => {
    vi.useFakeTimers()
    viewAs({ installed: true })
    const box = firstFrame()
    const lift = watchLift(box)
    takeSplash()?.play(later().promise)
    await after(LONGEST_WAIT_MS - 100)
    expect(lift).not.toHaveBeenCalled()
    await after(200)
    expect(lift).toHaveBeenCalledTimes(1)
    await after(0)
    expect(document.getElementById(SPLASH_ID)).toBeNull()
  })

  it('on a reload in the same window, shows no hill and lifts as soon as the page is ready', async () => {
    vi.useFakeTimers()
    viewAs({ installed: true })
    window.sessionStorage.setItem('contour.splash-played', '1')
    const box = firstFrame()
    const lift = watchLift(box)
    takeSplash()?.play(Promise.resolve())
    await after(100)
    expect(lift).toHaveBeenCalledTimes(1)
    expect(box.querySelector('.splash-layer')).toBeNull()
  })

  it('plays whole once a window: the next open in it is a reload', () => {
    viewAs({ installed: true })
    firstFrame()
    takeSplash()
    expect(window.sessionStorage.getItem('contour.splash-played')).toBe('1')
  })

  it('always plays whole when the address asks for it', async () => {
    vi.useFakeTimers()
    window.sessionStorage.setItem('contour.splash-played', '1')
    window.history.replaceState(null, '', '/?splash')
    const box = firstFrame()
    watchLift(box)
    takeSplash()?.play(Promise.resolve())
    await built(box)
    expect(box.querySelectorAll('.splash-layer')).toHaveLength(PHONE.layers.length)
  })

  it('without animations in the browser, the Navy simply goes', async () => {
    vi.useFakeTimers()
    viewAs({ installed: true })
    window.sessionStorage.setItem('contour.splash-played', '1')
    const box = firstFrame()
    Object.defineProperty(box, 'animate', { value: undefined })
    takeSplash()?.play(Promise.resolve())
    await after(100)
    expect(document.getElementById(SPLASH_ID)).toBeNull()
  })
})

describe('how the Navy lifts away', () => {
  it('fades and grows a little, on the one curve', async () => {
    vi.useFakeTimers()
    viewAs({ installed: true })
    window.sessionStorage.setItem('contour.splash-played', '1')
    const box = firstFrame()
    const lift = watchLift(box)
    takeSplash()?.play(Promise.resolve())
    await after(100)
    const [frames, options] = lift.mock.calls[0] ?? []
    expect(frames).toEqual([
      { opacity: 1, transform: 'none' },
      { opacity: 0, transform: 'scale(1.08)' },
    ])
    expect(options).toEqual({
      duration: 400,
      easing: 'cubic-bezier(0.4, 0, 0.2, 1)',
      fill: 'forwards',
    })
  })

  it('only fades with reduced motion', async () => {
    vi.useFakeTimers()
    viewAs({ installed: true, still: true })
    window.sessionStorage.setItem('contour.splash-played', '1')
    const box = firstFrame()
    const lift = watchLift(box)
    takeSplash()?.play(Promise.resolve())
    await after(100)
    expect(lift.mock.calls[0]?.[0]).toEqual([{ opacity: 1 }, { opacity: 0 }])
  })

  it('is gone a little later even when the browser never finishes the fade', async () => {
    vi.useFakeTimers()
    viewAs({ installed: true })
    window.sessionStorage.setItem('contour.splash-played', '1')
    const box = firstFrame()
    box.animate = vi.fn(() => ({ finished: new Promise(() => undefined) }) as unknown as Animation)
    takeSplash()?.play(Promise.resolve())
    await after(100)
    expect(document.getElementById(SPLASH_ID)).not.toBeNull()
    await after(1200)
    expect(document.getElementById(SPLASH_ID)).toBeNull()
  })
})

describe('the drawing for the screen', () => {
  async function layersOn(view: { wide?: boolean; tablet?: boolean }): Promise<number> {
    vi.useFakeTimers()
    viewAs({ installed: true, ...view })
    const box = firstFrame()
    watchLift(box)
    takeSplash()?.play(later().promise)
    await built(box)
    return box.querySelectorAll('.splash-layer').length
  }

  it('is the phone’s on a phone', async () => {
    expect(await layersOn({})).toBe(PHONE.layers.length)
  })

  it('is the tablet’s on a tablet, or a phone on its side', async () => {
    expect(await layersOn({ tablet: true })).toBe(TABLET_MAP.layers.length)
  })

  it('is the laptop’s on a laptop, or a tablet on its side', async () => {
    expect(await layersOn({ wide: true, tablet: true })).toBe(LAPTOP.layers.length)
  })
})

describe('the page has its code', () => {
  /** A router that starts its first page, and says so to whoever listens. */
  function aRouter(initialized: boolean) {
    const listeners = new Set<(state: { initialized: boolean }) => void>()
    const router: StartingRouter = {
      state: { initialized },
      subscribe(listener) {
        listeners.add(listener)
        return () => {
          listeners.delete(listener)
        }
      },
    }
    const start = (): void => {
      router.state = { initialized: true }
      for (const listener of [...listeners]) listener(router.state)
    }
    return { router, listeners, start }
  }

  it('at once when the first page has already started', async () => {
    const { router } = aRouter(true)
    await expect(whenStarted(router)).resolves.toBeUndefined()
  })

  it('once the first page starts, and then stops listening', async () => {
    const { router, listeners, start } = aRouter(false)
    let started = false
    const waiting = whenStarted(router).then(() => {
      started = true
    })
    await Promise.resolve()
    expect(started).toBe(false)
    expect(listeners.size).toBe(1)
    start()
    await waiting
    expect(started).toBe(true)
    expect(listeners.size).toBe(0)
  })
})
