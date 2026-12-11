import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest'
import { REDUCED_MOTION } from '@/lib/use-media-query'
import type * as Splash from '.'
import {
  HAND_OVER_MS,
  LANDSCAPE,
  LONGEST_WAIT_MS,
  SPLASH_ID,
  TABLET,
  WIDE,
  whenSettled,
  type PageRouter,
} from '.'
import { LAPTOP } from './laptop'
import { PHONE } from './phone'
import { TABLET as TABLET_MAP } from './tablet'

/*
  The splash (option C, "Site model"): it plays each time the website opens, at every screen size,
  and again after a sign-in and a sign-out; how long the Navy waits, and how it lifts away. The
  look itself is checked in play.test.ts.
*/

/** The splash's code, fresh for each test: it keeps the first frame and the router. */
let splash: typeof Splash

/** The first frame, as index.html has it. */
function firstFrame(): HTMLElement {
  const box = document.createElement('div')
  box.id = SPLASH_ID
  box.setAttribute('aria-hidden', 'true')
  box.innerHTML = '<svg class="splash-mark" viewBox="4 8 24 16"><path d="M6 21" /></svg>'
  document.body.append(box)
  return box
}

/** The screen: a phone with motion allowed, unless told otherwise. */
function viewAs(options: { wide?: boolean; side?: boolean; tablet?: boolean; still?: boolean }) {
  const matching = new Set<string>()
  // A wide screen is always on its side.
  if (options.wide === true) matching.add(WIDE).add(LANDSCAPE)
  if (options.side === true) matching.add(LANDSCAPE)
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

/** A router whose page has arrived, unless told otherwise. */
function aRouter(options: { started?: boolean } = {}) {
  const listeners = new Set<(state: PageRouter['state']) => void>()
  const router: PageRouter = {
    state: { initialized: options.started ?? true, navigation: { state: 'idle' } },
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
  const move = (state: PageRouter['state']): void => {
    router.state = state
    for (const listener of [...listeners]) listener(state)
  }
  return {
    router,
    listeners,
    /** A page is on its way (its code and data loading). */
    goes: () => {
      move({ initialized: true, navigation: { state: 'loading' } })
    },
    /** The page is there. */
    arrives: () => {
      move({ initialized: true, navigation: { state: 'idle' } })
    },
  }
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

function boxes(): NodeListOf<Element> {
  return document.querySelectorAll(`#${SPLASH_ID}`)
}

beforeEach(async () => {
  vi.resetModules()
  splash = await import('.')
  // The hill's code loads on demand. Loaded once here, it comes at once in the tests below.
  await Promise.all([import('./play'), import('./phone'), import('./tablet'), import('./laptop')])
  viewAs({})
})

afterEach(() => {
  for (const box of boxes()) box.remove()
})

describe('as the website opens', () => {
  it('builds the hill in the first frame, and lifts at the hand-over even when the page was ready long before', async () => {
    vi.useFakeTimers()
    const box = firstFrame()
    const lift = watchLift(box)
    splash.startSplash(aRouter().router, Promise.resolve())
    const start = await built(box)
    expect(box.querySelectorAll('.splash-layer')).toHaveLength(PHONE.layers.length)
    expect(box.querySelector('.splash-name')).not.toBeNull()
    // The code has come, so the first frame's own way out (index.css, after 8s) is off.
    expect(box.style.animation).toContain('none')

    await after(start + HAND_OVER_MS - 100 - performance.now())
    expect(lift).not.toHaveBeenCalled()
    expect(box.style.pointerEvents).toBe('')

    await after(200)
    expect(lift).toHaveBeenCalledTimes(1)
    expect(box).toHaveClass('is-leaving')
    expect(box.style.pointerEvents).toBe('none')
    await after(0)
    expect(boxes()).toHaveLength(0)
  })

  it('waits for a slow sign-in check, then gives the page two frames to draw before it lifts', async () => {
    vi.useFakeTimers()
    const box = firstFrame()
    const lift = watchLift(box)
    const check = later()
    splash.startSplash(aRouter().router, check.promise)
    await built(box)

    await after(4000)
    expect(lift).not.toHaveBeenCalled()
    check.settle()
    await after(5)
    expect(lift).not.toHaveBeenCalled()
    await after(60)
    expect(lift).toHaveBeenCalledTimes(1)
  })

  it('waits for the first page’s own code', async () => {
    vi.useFakeTimers()
    const box = firstFrame()
    const lift = watchLift(box)
    const page = aRouter({ started: false })
    splash.startSplash(page.router, Promise.resolve())
    await built(box)
    await after(3000)
    expect(lift).not.toHaveBeenCalled()
    page.arrives()
    await after(60)
    expect(lift).toHaveBeenCalledTimes(1)
  })

  it('lifts on a failed sign-in check too: there is a page to show', async () => {
    vi.useFakeTimers()
    const box = firstFrame()
    const lift = watchLift(box)
    splash.startSplash(aRouter().router, Promise.reject(new Error('offline')))
    await after(HAND_OVER_MS + 200)
    expect(lift).toHaveBeenCalledTimes(1)
  })

  it('never waits longer than 8s for the page', async () => {
    vi.useFakeTimers()
    const box = firstFrame()
    const lift = watchLift(box)
    splash.startSplash(aRouter().router, later().promise)
    await after(LONGEST_WAIT_MS - 100)
    expect(lift).not.toHaveBeenCalled()
    await after(200)
    expect(lift).toHaveBeenCalledTimes(1)
    await after(0)
    expect(boxes()).toHaveLength(0)
  })

  it('without animations in the browser, the Navy simply goes', async () => {
    vi.useFakeTimers()
    const box = firstFrame()
    Object.defineProperty(box, 'animate', { value: undefined })
    splash.startSplash(aRouter().router, Promise.resolve())
    await after(HAND_OVER_MS + 100)
    expect(boxes()).toHaveLength(0)
  })

  it('without a first frame (an old page kept by the browser), plays nothing, then or later', () => {
    splash.startSplash(aRouter().router, Promise.resolve())
    splash.playSplash()
    expect(boxes()).toHaveLength(0)
  })
})

describe('after a sign-in or a sign-out', () => {
  it('plays again from the first frame, over the page, and lifts once the next page is there', async () => {
    vi.useFakeTimers()
    const page = aRouter()
    firstFrame()
    splash.startSplash(page.router, Promise.resolve())
    await after(HAND_OVER_MS + 200)
    expect(boxes()).toHaveLength(0)

    splash.playSplash()
    page.goes()
    const again = document.getElementById(SPLASH_ID)
    expect(again).not.toBeNull()
    if (!again) return
    const lift = watchLift(again)
    expect(again.querySelector('.splash-mark')).not.toBeNull()
    const start = await built(again)
    // A fresh first frame: the opening's hill isn't in it twice.
    expect(again.querySelectorAll('.splash-layer')).toHaveLength(PHONE.layers.length)

    await after(start + HAND_OVER_MS + 500 - performance.now())
    expect(lift).not.toHaveBeenCalled()
    page.arrives()
    await after(60)
    expect(lift).toHaveBeenCalledTimes(1)
    await after(0)
    expect(boxes()).toHaveLength(0)
  })

  it('lifts at the hand-over when the next page came quickly', async () => {
    vi.useFakeTimers()
    firstFrame()
    splash.startSplash(aRouter().router, Promise.resolve())
    await after(HAND_OVER_MS + 200)
    splash.playSplash()
    const again = document.getElementById(SPLASH_ID)
    if (!again) throw new Error('no splash')
    const lift = watchLift(again)
    const start = await built(again)
    await after(start + HAND_OVER_MS - 100 - performance.now())
    expect(lift).not.toHaveBeenCalled()
    await after(200)
    expect(lift).toHaveBeenCalledTimes(1)
  })

  it('adds nothing while the Navy is already up', () => {
    firstFrame()
    splash.startSplash(aRouter().router, later().promise)
    splash.playSplash()
    expect(boxes()).toHaveLength(1)
  })

  it('takes the place of a Navy that is lifting', async () => {
    vi.useFakeTimers()
    const box = firstFrame()
    box.animate = vi.fn(() => ({ finished: new Promise(() => undefined) }) as unknown as Animation)
    splash.startSplash(aRouter().router, Promise.resolve())
    await after(HAND_OVER_MS + 200)
    expect(box).toHaveClass('is-leaving')
    splash.playSplash()
    expect(box.isConnected).toBe(false)
    expect(boxes()).toHaveLength(1)
  })
})

describe('how the Navy lifts away', () => {
  async function liftOf(view: { still?: boolean }) {
    vi.useFakeTimers()
    viewAs(view)
    const box = firstFrame()
    const lift = watchLift(box)
    splash.startSplash(aRouter().router, Promise.resolve())
    await after(HAND_OVER_MS + 200)
    return lift.mock.calls[0]
  }

  it('fades and grows a little, on the one curve', async () => {
    const [frames, options] = (await liftOf({})) ?? []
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
    const [frames] = (await liftOf({ still: true })) ?? []
    expect(frames).toEqual([{ opacity: 1 }, { opacity: 0 }])
  })

  it('is gone a little later even when the browser never finishes the fade', async () => {
    vi.useFakeTimers()
    const box = firstFrame()
    box.animate = vi.fn(() => ({ finished: new Promise(() => undefined) }) as unknown as Animation)
    splash.startSplash(aRouter().router, Promise.resolve())
    await after(HAND_OVER_MS + 100)
    expect(boxes()).toHaveLength(1)
    await after(1200)
    expect(boxes()).toHaveLength(0)
  })

  it('says when it is up, and when it starts to lift, for the sign-in page’s own motion', async () => {
    vi.useFakeTimers()
    const box = firstFrame()
    watchLift(box)
    const seen: boolean[] = []
    splash.watchSplash(() => {
      seen.push(splash.isSplashShowing())
    })
    expect(splash.isSplashShowing()).toBe(false)
    splash.startSplash(aRouter().router, Promise.resolve())
    expect(splash.isSplashShowing()).toBe(true)
    await after(HAND_OVER_MS + 200)
    expect(splash.isSplashShowing()).toBe(false)
    expect(seen).toEqual([true, false])
  })
})

describe('the drawing for the screen', () => {
  async function layersOn(view: {
    wide?: boolean
    side?: boolean
    tablet?: boolean
  }): Promise<number> {
    vi.useFakeTimers()
    viewAs(view)
    const box = firstFrame()
    watchLift(box)
    splash.startSplash(aRouter().router, later().promise)
    await built(box)
    return box.querySelectorAll('.splash-layer').length
  }

  it('is the phone’s on a phone', async () => {
    expect(await layersOn({})).toBe(PHONE.layers.length)
  })

  it('is the tablet’s on a tablet held upright', async () => {
    expect(await layersOn({ tablet: true })).toBe(TABLET_MAP.layers.length)
  })

  it('is the laptop’s on a small phone on its side, as it is wider than it is tall', async () => {
    expect(await layersOn({ side: true })).toBe(LAPTOP.layers.length)
  })

  it('is the laptop’s on a large phone on its side too', async () => {
    expect(await layersOn({ side: true, tablet: true })).toBe(LAPTOP.layers.length)
  })

  it('is the laptop’s on a laptop, or a tablet on its side', async () => {
    expect(await layersOn({ wide: true, tablet: true })).toBe(LAPTOP.layers.length)
  })
})

describe('the page under the Navy is ready', () => {
  it('at once when its page is there', async () => {
    await expect(whenSettled(aRouter().router)).resolves.toBeUndefined()
  })

  it('once the first page starts, and a page on its way arrives, and then stops listening', async () => {
    const page = aRouter({ started: false })
    let ready = false
    const waiting = whenSettled(page.router).then(() => {
      ready = true
    })
    await Promise.resolve()
    expect(ready).toBe(false)
    page.goes()
    await Promise.resolve()
    expect(ready).toBe(false)
    expect(page.listeners.size).toBe(1)
    page.arrives()
    await waiting
    expect(ready).toBe(true)
    expect(page.listeners.size).toBe(0)
  })
})
