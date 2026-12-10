/**
 * The splash: what the installed app shows as it opens. It is option C, "Site model", of the
 * design canvas "Contour splash screen" (Al-khair's pick, 10 Dec 2026).
 *
 * From the tap:
 *   1. Navy and Contour's mark, as the phone shows them. index.html and styles/index.css draw this
 *      from the first paint, before any code has loaded.
 *   2. A hill builds up in solid layers under the mark, like an architect's cut-paper model, the
 *      lowest layer first (play.ts and play.css, 0.15 to 1.37s).
 *   3. The mark lifts and "Contour | HQ" comes in under it (1.2 to 1.65s).
 *   4. The Navy lifts away on the one curve (1.95 to 2.35s), and the page is there under it.
 *
 * - **Only in the installed app,** once each time it opens. A reload in the same window shows the
 *   first frame only, until the page is ready. A browser tab never shows it, so a visit to the
 *   website loads nothing more. `?splash` in the address shows it in a tab too, to look at it;
 *   the address then drops it.
 * - **Never in the way.** The page loads under it from the start, and the Navy waits for it (who
 *   is signed in, and the page's own code), but never longer than 8s. Clicks never reach the page
 *   under it, and reach it again as soon as the Navy starts to lift.
 * - **Light.** The hill and its code load only when it plays, and only the drawing for this
 *   screen's shape: a phone, a tablet or a laptop.
 * - **Reduced motion:** the finished model shows still, then fades to the page.
 * - **The page doesn't zoom in under it** (the design's 98% to 100%): a transform on the page
 *   would move every fixed bar inside it, like a phone's Menu (see shell/app-frame.tsx).
 */
import { REDUCED_MOTION } from '@/lib/use-media-query'
import { isInstalledApp } from '../install'

/** One drawing of the hill (phone.ts, tablet.ts, laptop.ts). */
export interface SplashMap {
  /** The screen it was drawn for, in px. It shows 1px a unit, its middle in the screen's middle. */
  width: number
  height: number
  /** Each layer's drop shadow: how far down, and how soft (the blur's standard deviation), in px. */
  shadow: { dy: number; deviation: number }
  /** The layers' outlines (SVG paths), the hill's foot first. */
  layers: readonly string[]
}

/** The box index.html draws the first frame in. */
export const SPLASH_ID = 'splash'

/** A laptop's screen, or a tablet on its side. The same words are in index.css and play.css. */
export const WIDE = '(orientation: landscape) and (min-width: 1024px)'
/** A tablet, or a phone on its side: 600px wide and up, when it isn't WIDE. */
export const TABLET = '(min-width: 600px)'

/** The part of the address that shows the splash in a browser tab: `/?splash`. */
export const PREVIEW = 'splash'

/** When the Navy starts to lift away, counted from the moment the hill starts to build. */
export const HAND_OVER_MS = 1950
/** How long the Navy takes to lift away. */
export const LEAVE_MS = 400
/** The longest the Navy waits for the page. */
export const LONGEST_WAIT_MS = 8000

/** This window has seen it whole (`sessionStorage`: one window, until it closes). */
const PLAYED = 'contour.splash-played'
/** The one curve (tokens.css `--ease`). */
const EASE = 'cubic-bezier(0.4, 0, 0.2, 1)'

export interface Splash {
  /** Plays it (on a reload, only waits), then lifts the Navy once `ready` has settled. */
  play(ready: Promise<unknown>): void
}

/** Just enough of the router to know when its first page has its code. */
export interface StartingRouter {
  state: { initialized: boolean }
  subscribe(listener: (state: { initialized: boolean }) => void): () => void
}

/**
 * Takes the splash in hand, early in main.tsx: before the router reads the address, as `?splash`
 * leaves it here. Null when it doesn't play; then its box is gone.
 */
export function takeSplash(): Splash | null {
  const box = document.getElementById(SPLASH_ID)
  if (!box) return null
  const preview = takePreview()
  if (!preview && !isInstalledApp()) {
    box.remove()
    return null
  }
  // Shown whenever it plays: an iPhone's older home-screen app is the installed app to the code
  // (pwa/install.ts) but not always to index.css.
  box.classList.add('is-shown')
  const whole = preview || !playedBefore()
  rememberPlayed()
  return {
    play(ready) {
      void run(box, ready, whole)
    },
  }
}

/** Settles once the router's first page has its code (and its data, where it loads any). */
export function whenStarted(router: StartingRouter): Promise<void> {
  if (router.state.initialized) return Promise.resolve()
  return new Promise((resolve) => {
    const stop = router.subscribe((state) => {
      if (state.initialized) {
        stop()
        resolve()
      }
    })
  })
}

async function run(box: HTMLElement, ready: Promise<unknown>, whole: boolean): Promise<void> {
  // The code is here, so the first frame's own way out (index.css, after 8s) is no longer needed.
  box.style.animation = 'none'
  await Promise.race([sequence(box, ready, whole), wait(LONGEST_WAIT_MS)]).catch(nothing)
  leave(box)
}

async function sequence(box: HTMLElement, ready: Promise<unknown>, whole: boolean): Promise<void> {
  const handOver = whole ? await build(box) : 0
  await ready.then(nothing, nothing)
  // The page has what it needs: give it a frame to draw it.
  await nextFrame()
  await nextFrame()
  await wait(handOver - performance.now())
}

/**
 * Builds the hill and starts it; says when the Navy may lift. With its code missing (a deploy, no
 * network), the first frame simply waits for the page.
 */
async function build(box: HTMLElement): Promise<number> {
  try {
    const [play, map] = await Promise.all([import('./play'), loadMap()])
    if (!box.isConnected || box.classList.contains('is-leaving')) return 0
    play.build(box, map)
    return performance.now() + HAND_OVER_MS
  } catch {
    return 0
  }
}

/** The drawing for this screen's shape. Only that one loads. */
function loadMap(): Promise<SplashMap> {
  if (window.matchMedia(WIDE).matches) return import('./laptop').then((file) => file.LAPTOP)
  if (window.matchMedia(TABLET).matches) return import('./tablet').then((file) => file.TABLET)
  return import('./phone').then((file) => file.PHONE)
}

/** The Navy fades and grows a little as it lifts away (with reduced motion, it only fades). */
function leave(box: HTMLElement): void {
  if (box.classList.contains('is-leaving')) return
  box.classList.add('is-leaving')
  box.style.pointerEvents = 'none'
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

/** Reads `?splash` and takes it out of the address, keeping the rest. */
function takePreview(): boolean {
  const url = new URL(window.location.href)
  if (!url.searchParams.has(PREVIEW)) return false
  url.searchParams.delete(PREVIEW)
  window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`)
  return true
}

function playedBefore(): boolean {
  try {
    return window.sessionStorage.getItem(PLAYED) !== null
  } catch {
    return false // storage blocked: it plays whole each time
  }
}

function rememberPlayed(): void {
  try {
    window.sessionStorage.setItem(PLAYED, '1')
  } catch {
    // Storage blocked: it plays whole on a reload too.
  }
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
