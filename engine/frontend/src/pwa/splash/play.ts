/**
 * Builds the splash's hill and the name, and starts them (index.ts says when; play.css says how
 * they move). Plain DOM and no React, as it runs while the app's own code starts.
 *
 * Smooth while the page loads under it: only opacity and scale move, and the hill is cheap to
 * draw. Each layer is an `<svg>` of its own, so the browser moves it on the graphics card.
 *
 * Its shadow is a soft blur, and a blur is costly to draw. Drawn as an SVG filter, it was 85% of
 * the hill's drawing, and the browser drew it three times (as each layer came in, as it settled,
 * and as the Navy grew and lifted away), and each time the splash missed frames. So each layer's
 * blur is drawn once, on a canvas at half a pixel a point, and put under its outline as a picture
 * stretched to fit: a blur this soft looks the same. Its one sharp line is cut by the outline, so
 * it stays sharp (shadowParts). Where the browser can't draw on a canvas, the shadow is the SVG
 * filter, as it was until 11 Dec 2026.
 *
 * Made for every screen (11 Dec 2026): the drawing shows just large enough to cover the screen,
 * as on its design board, so a small phone, a big tablet and a phone on its side all get the whole
 * hill (scaleOf). And each layer's `<svg>` is only as large as the part of it on the screen, so a
 * phone keeps about half as many pixels for the hill as with one full screen a layer.
 */
import wordmark from '@/auth/wordmark.png'
import { WIDE, type SplashMap } from '.'
import './play.css'

const SVG = 'http://www.w3.org/2000/svg'
export const SHADE_ID = 'splash-shade'

/**
 * The first layer starts 100ms after the hill, and the last at 700ms. Each fades in over 700ms
 * and glides in over 1s (play.css), so several move at once and the last is still by 1.7s.
 */
export const FIRST_LAYER_MS = 100
export const LAST_LAYER_MS = 700

/** The shadows' canvas pixels a point: a blur this soft loses nothing at half size. */
export const SHADOW_PIXELS_A_POINT = 0.5
/** How dark the shadow is, as the design's drop shadow has it. */
const SHADOW_OPACITY = 0.5

/** The name's width under the mark, in px, as play.css sizes it: the wordmark, the rule and HQ. */
const NAME_WIDTH = { narrow: 204, wide: 292 }
/** The room the name keeps each side of it on the hill's top layer, in px. */
const NAME_ROOM = 8

/** The part of the screen a layer and its shadow are on, in the drawing's own units. */
export interface Frame {
  left: number
  top: number
  width: number
  height: number
}

/**
 * Puts the hill under the mark and the name under it, and starts them. It settles once the
 * shadows are ready to show, so none of them comes in late.
 */
export async function build(box: HTMLElement, map: SplashMap): Promise<void> {
  const doc = box.ownerDocument
  const canvases = canDrawShadows(doc)
  const shade = shadeOf(box)
  const view = sizeOf(box, map)
  const scale = scaleOf(map, view, isWide(doc))
  // The screen, in the drawing's own units.
  const screen = { width: view.width / scale, height: view.height / scale }
  const parts = map.layers.map((outline) => {
    const frame = frameOf(map, outline, screen)
    return { outline, frame, shadow: canvases ? shadowOf(doc, map, outline, frame, shade) : null }
  })
  const pictures = parts.flatMap(({ shadow }) => (shadow ? [decoded(doc, shadow.picture)] : []))
  if (pictures.length > 0) await Promise.race([Promise.all(pictures), wait(SHADOW_WAIT_MS)])
  const hill = doc.createDocumentFragment()
  if (parts.some(({ shadow }) => !shadow)) hill.append(sharedShadow(doc, map))
  const last = Math.max(1, parts.length - 1)
  parts.forEach(({ outline, frame, shadow }, index) => {
    hill.append(layer(doc, map, outline, frame, scale, index / last, index, shadow))
  })
  box.prepend(hill)
  box.append(name(doc))
  box.classList.add('is-playing')
}

/** The longest the hill waits for its shadows to be ready. */
const SHADOW_WAIT_MS = 300

/**
 * How large the drawing shows, in px a unit: just large enough to cover the screen, so every
 * screen gets the hill as its design board has it (1 on a screen the board's size). It is never
 * so small that the name is wider than the hill's top layer: a very small screen shows the
 * middle of the drawing instead.
 */
export function scaleOf(
  map: SplashMap,
  screen: { width: number; height: number },
  wide: boolean,
): number {
  const top = boundsOf(map.layers.at(-1) ?? '')
  const name = (wide ? NAME_WIDTH.wide : NAME_WIDTH.narrow) + 2 * NAME_ROOM
  const least = top.maxX > top.minX ? name / (top.maxX - top.minX) : 0
  return Math.max(screen.width / map.width, screen.height / map.height, least)
}

/**
 * One layer, its middle in the screen's middle, `scale` px a unit. Its `<svg>` is only as large
 * as `frame`, the part of it on the screen, so the browser keeps and blends no more of it than
 * shows; it still settles from the screen's middle. `rise` is how far up the hill it is, from 0
 * (its foot) to 1 (its top): it sets when it comes in and how light it is. Its shadow is a
 * picture under the outline, or else the shared SVG filter.
 */
function layer(
  doc: Document,
  map: SplashMap,
  outline: string,
  frame: Frame,
  scale: number,
  rise: number,
  index: number,
  shadow: Shadow | null,
): SVGSVGElement {
  const px = (units: number): string => `${String(Math.round(units * scale * 100) / 100)}px`
  const box = svg(doc, 'svg', {
    class: 'splash-layer',
    viewBox: [frame.left, frame.top, frame.width, frame.height].map(String).join(' '),
    width: px(frame.width),
    height: px(frame.height),
    focusable: 'false',
  })
  box.style.marginLeft = px(frame.left - map.width / 2)
  box.style.marginTop = px(frame.top - map.height / 2)
  box.style.transformOrigin = `${px(map.width / 2 - frame.left)} ${px(map.height / 2 - frame.top)}`
  const delay = Math.round(FIRST_LAYER_MS + rise * (LAST_LAYER_MS - FIRST_LAYER_MS))
  box.style.setProperty('--splash-delay', `${String(delay)}ms`)
  box.style.setProperty('--splash-rise', `${String(Math.round(rise * 1000) / 10)}%`)
  const path = svg(doc, 'path', { d: outline })
  if (shadow) {
    box.append(...shadowParts(doc, map, outline, index, shadow))
  } else {
    path.setAttribute('filter', `url(#${SHADE_ID})`)
  }
  box.append(path)
  return box
}

/**
 * The layer's shadow, as Chrome draws the design's SVG drop shadow: outside the outline moved
 * down by `dy`, the blur moved down by `dy`; inside it, the blur where it was. Where the two meet,
 * `dy` under each edge, there is a thin, sharp second line, like the edge of a sheet of card. The
 * blur is one small picture, used twice; the line is cut sharp by the outline itself.
 */
function shadowParts(
  doc: Document,
  map: SplashMap,
  outline: string,
  index: number,
  shadow: Shadow,
): SVGElement[] {
  const { frame, picture } = shadow
  const { dy } = map.shadow
  const moved = `translate(0 ${String(dy)})`
  const inside = `splash-cut-${String(index)}-in`
  const outside = `splash-cut-${String(index)}-out`
  const defs = svg(doc, 'defs', {})
  const cutIn = svg(doc, 'clipPath', { id: inside })
  cutIn.append(svg(doc, 'path', { d: outline, transform: moved }))
  const cutOut = svg(doc, 'clipPath', { id: outside })
  cutOut.append(
    svg(doc, 'path', {
      d: `M-99999 -99999H99999V99999H-99999Z${outline}`,
      'clip-rule': 'evenodd',
      transform: moved,
    }),
  )
  defs.append(cutIn, cutOut)
  const blur = (top: number, cut: string): SVGImageElement =>
    svg(doc, 'image', {
      class: 'splash-shadow',
      href: picture,
      x: String(frame.left),
      y: String(top),
      width: String(frame.width),
      height: String(frame.height),
      preserveAspectRatio: 'none',
      'clip-path': `url(#${cut})`,
    })
  return [defs, blur(frame.top + dy, outside), blur(frame.top, inside)]
}

/** A layer's shadow: a small picture (a PNG, as a data: address) and where it is stretched to. */
interface Shadow {
  picture: string
  frame: Frame
}

/**
 * A layer's shadow, blurred once on a small canvas, to be stretched over the part of the screen
 * it falls on. Null where the canvas can't be drawn on.
 */
function shadowOf(
  doc: Document,
  map: SplashMap,
  outline: string,
  frame: Frame,
  shade: string,
): Shadow | null {
  const canvas = doc.createElement('canvas')
  canvas.width = Math.max(1, Math.round(frame.width * SHADOW_PIXELS_A_POINT))
  canvas.height = Math.max(1, Math.round(frame.height * SHADOW_PIXELS_A_POINT))
  const context = canvas.getContext('2d')
  if (!context) return null
  castShadow(context, outline, frame, map, shade)
  return { picture: canvas.toDataURL('image/png'), frame }
}

/**
 * Draws the outline's blur alone: the outline itself goes off the canvas, to its left, and only
 * its shadow falls on it. A shadow's blur and offsets are in the canvas's own pixels.
 */
function castShadow(
  context: CanvasRenderingContext2D,
  outline: string,
  frame: Frame,
  map: SplashMap,
  shade: string,
): void {
  const scale = SHADOW_PIXELS_A_POINT
  // Far enough left that none of the outline is on the canvas, even where it runs past the screen.
  const aside = Math.ceil((boundsOf(outline).maxX - frame.left) * scale) + 64
  context.setTransform(scale, 0, 0, scale, -frame.left * scale - aside, -frame.top * scale)
  // The design's drop shadow is its colour at 50%; the shadow takes this alpha too.
  context.globalAlpha = SHADOW_OPACITY
  context.shadowColor = shade
  context.shadowBlur = map.shadow.deviation * 2 * scale
  context.shadowOffsetX = aside
  context.fillStyle = 'black'
  context.fill(new Path2D(outline))
}

/** Settles once the picture is decoded and ready to draw, or can't be. */
function decoded(doc: Document, picture: string): Promise<void> {
  const image = doc.createElement('img')
  image.src = picture
  if (typeof image.decode !== 'function') return Promise.resolve()
  return image.decode().catch(() => undefined)
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms)
  })
}

/**
 * The part of the screen a layer and its shadow are on: its outline, the blur's reach around it
 * and its drop, cut to the screen (the drawing's middle is the screen's middle, and `screen` is
 * in the drawing's units). Settling and lifting only grow the hill from the middle, so nothing
 * outside the screen ever comes in.
 */
export function frameOf(
  map: SplashMap,
  outline: string,
  screen: { width: number; height: number },
): Frame {
  const { minX, minY, maxX, maxY } = boundsOf(outline)
  // A blur reaches 3 deviations past the outline. It is also drawn `dy` lower, so it reaches `dy`
  // higher here: that part shows when it is moved down.
  const reach = Math.ceil(map.shadow.deviation * 3)
  const { dy } = map.shadow
  const left = Math.floor(Math.max(minX - reach, (map.width - screen.width) / 2))
  const top = Math.floor(Math.max(minY - reach, (map.height - screen.height) / 2 - dy))
  const right = Math.ceil(Math.min(maxX + reach, (map.width + screen.width) / 2))
  const bottom = Math.ceil(Math.min(maxY + reach, (map.height + screen.height) / 2))
  // A whole number of the canvas's pixels each way, so the picture stretches back exactly.
  const step = 1 / SHADOW_PIXELS_A_POINT
  const whole = (size: number): number => Math.ceil(Math.max(0, size) / step) * step
  return { left, top, width: whole(right - left), height: whole(bottom - top) }
}

/** The box round an outline's points (its curves' handles too, so it is never too small). */
function boundsOf(outline: string): { minX: number; minY: number; maxX: number; maxY: number } {
  const numbers = (outline.match(/-?\d*\.?\d+/g) ?? []).map(Number)
  const bounds = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity }
  for (let index = 0; index + 1 < numbers.length; index += 2) {
    const x = numbers[index] ?? 0
    const y = numbers[index + 1] ?? 0
    bounds.minX = Math.min(bounds.minX, x)
    bounds.maxX = Math.max(bounds.maxX, x)
    bounds.minY = Math.min(bounds.minY, y)
    bounds.maxY = Math.max(bounds.maxY, y)
  }
  return bounds
}

/** True where the shadows can be drawn on a canvas (every browser the site supports). */
function canDrawShadows(doc: Document): boolean {
  const view = doc.defaultView
  return Boolean(view && typeof view.Path2D === 'function')
}

/** The splash's own size in px: the screen. Where it has none yet, the window's, or the board's. */
function sizeOf(box: HTMLElement, map: SplashMap): { width: number; height: number } {
  const view = box.ownerDocument.defaultView
  return {
    width: box.clientWidth || view?.innerWidth || map.width,
    height: box.clientHeight || view?.innerHeight || map.height,
  }
}

/** True on a laptop's screen or a tablet on its side, where play.css shows the larger name. */
function isWide(doc: Document): boolean {
  const view = doc.defaultView
  return Boolean(view && typeof view.matchMedia === 'function' && view.matchMedia(WIDE).matches)
}

/** The shadow's colour, --splash-shade (tokens.css), as the browser works it out. */
function shadeOf(box: HTMLElement): string {
  const probe = box.ownerDocument.createElement('span')
  probe.style.color = 'var(--splash-shade)'
  box.append(probe)
  const colour = box.ownerDocument.defaultView?.getComputedStyle(probe).color ?? ''
  probe.remove()
  return colour || 'black'
}

/** Where there is no canvas: the drop shadow every layer shares, as an SVG filter. */
function sharedShadow(doc: Document, map: SplashMap): SVGSVGElement {
  const defs = svg(doc, 'svg', {
    class: 'splash-defs',
    width: '0',
    height: '0',
    focusable: 'false',
  })
  const filter = svg(doc, 'filter', { id: SHADE_ID })
  filter.append(
    svg(doc, 'feDropShadow', {
      class: 'splash-drop',
      dx: '0',
      dy: String(map.shadow.dy),
      stdDeviation: String(map.shadow.deviation),
      'flood-opacity': String(SHADOW_OPACITY),
    }),
  )
  defs.append(filter)
  return defs
}

/** "Contour | HQ": the cream wordmark (the sign-in page's), a thin rule and HQ. */
function name(doc: Document): HTMLParagraphElement {
  const row = doc.createElement('p')
  row.className = 'splash-name'
  const mark = doc.createElement('img')
  mark.src = wordmark
  mark.alt = ''
  mark.width = 532
  mark.height = 120
  const rule = doc.createElement('span')
  rule.className = 'splash-rule'
  const hq = doc.createElement('span')
  hq.textContent = 'HQ'
  row.append(mark, rule, hq)
  return row
}

function svg<K extends keyof SVGElementTagNameMap>(
  doc: Document,
  tag: K,
  attributes: Record<string, string>,
): SVGElementTagNameMap[K] {
  const element = doc.createElementNS(SVG, tag)
  for (const [key, value] of Object.entries(attributes)) {
    element.setAttribute(key, value)
  }
  return element
}
