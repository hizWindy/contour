/**
 * The splash: option C, "Site model", of the design canvas "Contour splash screen" (Al-khair's
 * pick, 10 Dec 2026). It plays at every screen size, in a browser tab and in the installed app:
 *
 *   - each time the website opens: a new tab, a reload, or the installed app;
 *   - after a sign-in and after a sign-out (`playSplash`, from api/hooks/auth.ts).
 *
 * What it shows:
 *   1. Navy and Contour's mark. As the website opens, index.html and styles/index.css draw this
 *      from the first paint, before any code has loaded.
 *   2. A hill builds up in solid layers under the mark, like an architect's cut-paper model, the
 *      lowest layer first, its rings gliding in together (play.ts and play.css, 0.1 to 1.7s).
 *   3. The mark lifts and "Contour | HQ" comes in under it (0.9 to 1.7s), then a quiet beat.
 *   4. The Navy lifts away on the one curve (1.95 to 2.35s), and the page is there under it.
 *
 * - **Never in the way.** The page loads under it from the start. The Navy waits for it (who is
 *   signed in, and the page's code), but never longer than 8s. Clicks never reach the page under
 *   it, and reach it again as soon as the Navy starts to lift.
 * - **Light.** The hill and its code load only when it plays, and only the drawing for this
 *   screen's shape: a phone, a tablet or a laptop. After the first time they come from the device
 *   (pwa/sw.js keeps them).
 * - **Reduced motion:** the finished model shows still, then fades to the page.
 * - **The page doesn't zoom in under it** (the design's 98% to 100%): a transform on the page
 *   would move every fixed bar inside it, like a phone's Menu (see shell/app-frame.tsx).
 * - **The sign-in page waits for it:** its lines draw, and its avatar waves after a sign-out, once
 *   the Navy starts to lift (index.css, auth/login-view.tsx).
 */
import { REDUCED_MOTION } from '@/lib/use-media-query'

/** One drawing of the hill (phone.ts, tablet.ts, laptop.ts). */
export interface SplashMap {
  /**
   * The screen it was drawn for, in px (its design board). It shows with its middle in the
   * screen's middle, 1px a unit on a screen that size, and larger or smaller to cover any other.
   */
  width: number
  height: number
  /** Each layer's drop shadow: how far down, and how soft (the blur's standard deviation), in px. */
  shadow: { dy: number; deviation: number }
  /** The layers' outlines (SVG paths), the hill's foot first. */
  layers: readonly string[]
}

/** The box the splash plays in. index.html has the first one. */
export const SPLASH_ID = 'splash'

/** A laptop's screen, or a tablet on its side. The same words are in index.css and play.css. */
export const WIDE = '(orientation: landscape) and (min-width: 1024px)'
/** Any screen wider than it is tall: it gets the laptop's drawing, sized to cover it. */
export const LANDSCAPE = '(orientation: landscape)'
/** A tablet held upright: 600px wide and up, when it isn't LANDSCAPE. */
export const TABLET = '(min-width: 600px)'

/** When the Navy starts to lift away, counted from the moment the hill starts to build. */
export const HAND_OVER_MS = 1950
/** How long the Navy takes to lift away. */
export const LEAVE_MS = 400
/** The longest the Navy waits for the page. */
export const LONGEST_WAIT_MS = 8000

/** The one curve (tokens.css `--ease`). */
const EASE = 'cubic-bezier(0.4, 0, 0.2, 1)'

/** Just enough of the router to know when the page under the Navy has its code. */
export interface PageRouter {
  state: { initialized: boolean; navigation: { state: string } }
  subscribe(listener: (state: PageRouter['state']) => void): () => void
}

/** The first frame as index.html has it, kept to play the splash again. */
let firstFrame: HTMLElement | null = null
/** The app's router, to know when the page under the Navy is ready. */
let pageRouter: PageRouter | null = null
/** True while the Navy is up and not yet lifting. */
let showing = false
const watchers = new Set<() => void>()

/**
 * Plays the splash as the website opens (main.tsx, once, with the first frame already up). The
 * Navy lifts once the page knows who is signed in (`signedIn`) and has its own code.
 */
export function startSplash(router: PageRouter, signedIn: Promise<unknown>): void {
  pageRouter = router
  const box = document.getElementById(SPLASH_ID)
  if (!box) return
  firstFrame = box.cloneNode(true) as HTMLElement
  // Whether the check works or fails, the page has something to show.
  const known = signedIn.then(nothing, nothing)
  void run(box, () => Promise.all([known, whenSettled(router)]))
}

/**
 * Plays it again, over the page: after a sign-in and after a sign-out. Call it just before the
 * page changes, so the Navy covers the change. Nothing happens while it is already up.
 */
export function playSplash(): void {
  const up = document.getElementById(SPLASH_ID)
  if (up && !up.classList.contains('is-leaving')) return
  up?.remove()
  if (!firstFrame) return
  const box = firstFrame.cloneNode(true) as HTMLElement
  document.body.append(box)
  const router = pageRouter
  void run(box, () => (router ? whenSettled(router) : Promise.resolve()))
}

/** True while the Navy is up and not yet lifting. */
export function isSplashShowing(): boolean {
  return showing
}

/** Calls `listener` when the Navy goes up, and when it starts to lift. Returns the way to stop. */
export function watchSplash(listener: () => void): () => void {
  watchers.add(listener)
  return () => {
    watchers.delete(listener)
  }
}

/**
 * Settles once the router has its page: the first page has started, and no other page is on its
 * way (its code and data loaded).
 */
export function whenSettled(router: PageRouter): Promise<void> {
  const settled = (state: PageRouter['state']): boolean =>
    state.initialized && state.navigation.state === 'idle'
  if (settled(router.state)) return Promise.resolve()
  return new Promise((resolve) => {
    const stop = router.subscribe((state) => {
      if (settled(state)) {
        stop()
        resolve()
      }
    })
  })
}

async function run(box: HTMLElement, ready: () => Promise<unknown>): Promise<void> {
  // The code is here, so the first frame's own way out (index.css, after 8s) is no longer needed.
  box.style.animation = 'none'
  setShowing(true)
  await Promise.race([sequence(box, ready), wait(LONGEST_WAIT_MS)]).catch(nothing)
  leave(box)
}

async function sequence(box: HTMLElement, ready: () => Promise<unknown>): Promise<void> {
  const handOver = await build(box)
  await wait(handOver - performance.now())
  await ready().then(nothing, nothing)
  // The page has what it needs: give it a frame to draw it.
  await nextFrame()
  await nextFrame()
}

/**
 * Builds the hill and starts it; says when the Navy may lift. With its code missing (a deploy, no
 * network), the Navy and the mark simply wait for the page.
 */
async function build(box: HTMLElement): Promise<number> {
  try {
    const [play, map] = await Promise.all([import('./play'), loadMap()])
    if (!box.isConnected || box.classList.contains('is-leaving')) return 0
    await play.build(box, map)
    return performance.now() + HAND_OVER_MS
  } catch {
    return 0
  }
}

/**
 * The drawing for this screen's shape, and only that one loads: the laptop's for any screen on
 * its side (a phone or a tablet too), the tablet's or the phone's for one held upright. play.ts
 * then sizes it to cover the screen.
 */
function loadMap(): Promise<SplashMap> {
  if (window.matchMedia(LANDSCAPE).matches) return import('./laptop').then((file) => file.LAPTOP)
  if (window.matchMedia(TABLET).matches) return import('./tablet').then((file) => file.TABLET)
  return import('./phone').then((file) => file.PHONE)
}

/** The Navy fades and grows a little as it lifts away (with reduced motion, it only fades). */
function leave(box: HTMLElement): void {
  if (box.classList.contains('is-leaving')) return
  box.classList.add('is-leaving')
  box.style.pointerEvents = 'none'
  setShowing(false)
  const gone = (): void => {
    box.remove()
  }
  if (typeof box.animate !== 'function') {
    gone()
    return
  }
  const still = window.matchMedia(REDUCED_MOTION).matches
  const frames: Keyframe[] = still
    ? [{ opacity: 1 }, { opacity: 0 }]
    : [
        { opacity: 1, transform: 'none' },
        { opacity: 0, transform: 'scale(1.08)' },
      ]
  const lift = box.animate(frames, { duration: LEAVE_MS, easing: EASE, fill: 'forwards' })
  void lift.finished.then(gone, gone)
  // In case the browser never finishes it (a window in the background): gone a little later.
  window.setTimeout(gone, LEAVE_MS * 3)
}

function setShowing(value: boolean): void {
  if (showing === value) return
  showing = value
  for (const watcher of [...watchers]) watcher()
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, Math.max(0, ms))
  })
}

function nextFrame(): Promise<void> {
  return new Promise((resolve) => {
    window.requestAnimationFrame(() => {
      resolve()
    })
  })
}

/** Ends a wait the same way however it ended: a failed sign-in check has a page to show too. */
function nothing(): void {
  // Nothing to do.
}
