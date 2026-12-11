import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { HAND_OVER_MS, SPLASH_ID, WIDE, type SplashMap } from '.'
import { LAPTOP } from './laptop'
import { PHONE } from './phone'
import {
  FIRST_LAYER_MS,
  LAST_LAYER_MS,
  SHADE_ID,
  SHADOW_PIXELS_A_POINT,
  build,
  frameOf,
  scaleOf,
} from './play'
import { TABLET } from './tablet'

/*
  The splash's look (option C, "Site model"): the hill and the name that play.ts builds, the first
  frame in index.html and index.css, and the three drawings. When it plays is in splash.test.ts.
*/

const root = join(import.meta.dirname, '..', '..', '..')
const read = (path: string): string => readFileSync(join(root, path), 'utf8')

/** The first frame, as index.html has it. */
function firstFrame(): HTMLElement {
  const box = document.createElement('div')
  box.id = SPLASH_ID
  box.innerHTML = '<svg class="splash-mark"></svg>'
  return box
}

/** The screen's size in px (the splash fills it). The drawing's own size, unless told otherwise. */
function screenIs(width: number, height: number): void {
  vi.stubGlobal('innerWidth', width)
  vi.stubGlobal('innerHeight', height)
}

/**
 * The first frame with the hill built in it, where there is no canvas to draw on (jsdom has none):
 * the shadow is then the SVG filter, and the hill is built at once. On a screen the drawing's
 * size, unless `screen` says another.
 */
function playedOn(map: SplashMap, screen?: { width: number; height: number }): HTMLElement {
  screenIs(screen?.width ?? map.width, screen?.height ?? map.height)
  const box = firstFrame()
  void build(box, map)
  return box
}

/** A number of px, as a layer's style has it. */
const px = (value: string | undefined): number => Number.parseFloat(value ?? '')

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('the hill', () => {
  it('has a layer for each outline, the foot first, all under the mark', () => {
    const box = playedOn(PHONE)
    const layers = [...box.querySelectorAll<SVGSVGElement>('.splash-layer')]
    expect(layers.map((layer) => layer.querySelector('path')?.getAttribute('d'))).toEqual(
      PHONE.layers,
    )
    // Drawn before the mark, so the mark stays on top of the hill.
    const mark = box.querySelector('.splash-mark')
    expect(mark).not.toBeNull()
    for (const layer of layers) {
      expect(
        layer.compareDocumentPosition(mark as Element) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
    }
  })

  it('builds up from the foot, from 100ms to 700ms, and goes from dark to light on the way', () => {
    const layers = [...playedOn(PHONE).querySelectorAll<SVGSVGElement>('.splash-layer')]
    const delays = layers.map((layer) => layer.style.getPropertyValue('--splash-delay'))
    const rises = layers.map((layer) => layer.style.getPropertyValue('--splash-rise'))
    expect(delays[0]).toBe(`${String(FIRST_LAYER_MS)}ms`)
    expect(delays.at(-1)).toBe(`${String(LAST_LAYER_MS)}ms`)
    expect(rises[0]).toBe('0%')
    expect(rises.at(-1)).toBe('100%')
    const ms = delays.map((delay) => Number.parseInt(delay, 10))
    expect(ms).toEqual([...ms].sort((a, b) => a - b))
    // Even steps: 60ms apart on a phone's 11 layers.
    expect(ms[1]).toBe(160)
  })

  it('draws each layer 1px a unit on a screen the drawing’s size, its middle in the screen’s middle', () => {
    const layers = [...playedOn(LAPTOP).querySelectorAll<SVGSVGElement>('.splash-layer')]
    layers.forEach((layer, index) => {
      const frame = frameOf(LAPTOP, LAPTOP.layers[index] ?? '', LAPTOP)
      // Only as large as the part of the layer on the screen, and drawn where the drawing has it.
      expect(layer.getAttribute('viewBox')).toBe(
        [frame.left, frame.top, frame.width, frame.height].join(' '),
      )
      expect(layer.getAttribute('width')).toBe(`${String(frame.width)}px`)
      expect(layer.getAttribute('height')).toBe(`${String(frame.height)}px`)
      expect(px(layer.style.marginLeft)).toBe(frame.left - 720)
      expect(px(layer.style.marginTop)).toBe(frame.top - 450)
      // It settles from the screen's middle, not its own.
      const [x, y] = layer.style.transformOrigin.split(' ')
      expect(px(x)).toBe(720 - frame.left)
      expect(px(y)).toBe(450 - frame.top)
    })
    // The foot covers the whole screen, and the top layer is a small part of it.
    expect(layers[0]?.getAttribute('viewBox')).toBe('0 -4 1440 904')
    expect(px(layers.at(-1)?.getAttribute('width') ?? '')).toBeLessThan(1440 / 3)
  })

  it('draws the same hill larger on a larger screen, and smaller on a smaller one', () => {
    // A large tablet held upright: the tablet's drawing, 834 by 1194, covers 1024 by 1366.
    const scale = 1024 / 834
    const layers = [
      ...playedOn(TABLET, { width: 1024, height: 1366 }).querySelectorAll<SVGSVGElement>(
        '.splash-layer',
      ),
    ]
    layers.forEach((layer, index) => {
      const frame = frameOf(TABLET, TABLET.layers[index] ?? '', {
        width: 1024 / scale,
        height: 1366 / scale,
      })
      expect(layer.getAttribute('viewBox')).toBe(
        [frame.left, frame.top, frame.width, frame.height].join(' '),
      )
      expect(px(layer.getAttribute('width') ?? '')).toBeCloseTo(frame.width * scale, 1)
      expect(px(layer.style.marginLeft)).toBeCloseTo((frame.left - 417) * scale, 1)
      expect(px(layer.style.marginTop)).toBeCloseTo((frame.top - 597) * scale, 1)
      const [x, y] = layer.style.transformOrigin.split(' ')
      expect(px(x)).toBeCloseTo((417 - frame.left) * scale, 1)
      expect(px(y)).toBeCloseTo((597 - frame.top) * scale, 1)
    })
    // The foot reaches every edge of the screen.
    const foot = layers[0]
    expect(px(foot?.style.marginLeft)).toBeLessThanOrEqual(-512)
    expect(
      px(foot?.style.marginLeft) + px(foot?.getAttribute('width') ?? ''),
    ).toBeGreaterThanOrEqual(512)
    expect(px(foot?.style.marginTop)).toBeLessThanOrEqual(-683)
    expect(
      px(foot?.style.marginTop) + px(foot?.getAttribute('height') ?? ''),
    ).toBeGreaterThanOrEqual(683)
  })

  it('shares one shadow, as the drawing has it', () => {
    const box = playedOn(LAPTOP)
    expect(box.querySelectorAll('filter')).toHaveLength(1)
    const drop = box.querySelector(`#${SHADE_ID} feDropShadow`)
    expect(drop?.getAttribute('dy')).toBe('4')
    expect(drop?.getAttribute('stdDeviation')).toBe('5')
    expect(drop?.getAttribute('flood-opacity')).toBe('0.5')
    for (const path of box.querySelectorAll('.splash-layer path')) {
      expect(path.getAttribute('filter')).toBe(`url(#${SHADE_ID})`)
    }
  })

  it('says it is playing, for play.css to lift the mark', () => {
    expect(playedOn(PHONE)).toHaveClass('is-playing')
  })
})

describe('the shadows, where the browser can draw on a canvas', () => {
  /** What the hill's code drew on each canvas. */
  interface Drawn {
    width: number
    height: number
    shadowBlur: number
    shadowColor: string
    globalAlpha: number
    shadowOffsetX: number
    shadowOffsetY: number
    filled: number
  }

  /** A browser with a canvas: each shadow's picture is a made-up PNG, decoded at once or never. */
  function withCanvas(decodes = true): Drawn[] {
    const drawn: Drawn[] = []
    vi.stubGlobal(
      'Path2D',
      class {
        outline: string
        constructor(outline: string) {
          this.outline = outline
        }
      },
    )
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
      this: HTMLCanvasElement,
    ) {
      const record: Drawn = {
        width: this.width,
        height: this.height,
        shadowBlur: 0,
        shadowColor: '',
        globalAlpha: 1,
        shadowOffsetX: 0,
        shadowOffsetY: 0,
        filled: 0,
      }
      drawn.push(record)
      return Object.assign(record, {
        canvas: this,
        setTransform: () => undefined,
        fill: () => {
          record.filled += 1
        },
      }) as unknown as RenderingContext
    } as HTMLCanvasElement['getContext'])
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,AA')
    // jsdom's pictures have no decode().
    Object.defineProperty(HTMLImageElement.prototype, 'decode', {
      configurable: true,
      value: () => (decodes ? Promise.resolve() : new Promise<void>(() => undefined)),
    })
    return drawn
  }

  afterEach(() => {
    Reflect.deleteProperty(HTMLImageElement.prototype, 'decode')
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  it('blurs each layer once, on a small canvas, and no layer has an SVG filter', async () => {
    const drawn = withCanvas()
    screenIs(LAPTOP.width, LAPTOP.height)
    const box = firstFrame()
    await build(box, LAPTOP)
    expect(drawn).toHaveLength(LAPTOP.layers.length)
    for (const one of drawn) {
      // The design's blur (5px) at 50%, at half a pixel a point; drawn off the canvas, so
      // only the shadow falls on it.
      expect(one.shadowBlur).toBe(5 * 2 * SHADOW_PIXELS_A_POINT)
      expect(one.shadowColor).not.toBe('')
      expect(one.globalAlpha).toBe(0.5)
      expect(one.shadowOffsetX).toBeGreaterThan(one.width)
      expect(one.shadowOffsetY).toBe(0)
      expect(one.filled).toBe(1)
    }
    expect(box.querySelector('filter')).toBeNull()
    for (const path of box.querySelectorAll('.splash-layer > path')) {
      expect(path.hasAttribute('filter')).toBe(false)
    }
    expect(box).toHaveClass('is-playing')
  })

  it('puts the blur under each outline twice, cut by the outline moved down, as Chrome draws the design', async () => {
    withCanvas()
    screenIs(LAPTOP.width, LAPTOP.height)
    const box = firstFrame()
    await build(box, LAPTOP)
    const layers = [...box.querySelectorAll<SVGSVGElement>('.splash-layer')]
    const ids = new Set<string>()
    layers.forEach((layer, index) => {
      const outline = LAPTOP.layers[index] ?? ''
      const [below, inside] = [...layer.querySelectorAll('image.splash-shadow')]
      // Under the outline, so the outline stays on top.
      expect(layer.lastElementChild?.getAttribute('d')).toBe(outline)
      const frame = frameOf(LAPTOP, outline, LAPTOP)
      // Moved down by the drop (4px) outside the moved outline; where it was, inside it.
      expect(below?.getAttribute('y')).toBe(String(frame.top + 4))
      expect(inside?.getAttribute('y')).toBe(String(frame.top))
      for (const image of [below, inside]) {
        expect(image?.getAttribute('href')).toBe('data:image/png;base64,AA')
        expect(image?.getAttribute('width')).toBe(String(frame.width))
        expect(image?.getAttribute('preserveAspectRatio')).toBe('none')
        const cut = /^url\(#(.+)\)$/.exec(image?.getAttribute('clip-path') ?? '')?.[1] ?? ''
        ids.add(cut)
        const edge = layer.querySelector(`clipPath[id="${cut}"] path`)
        expect(edge?.getAttribute('transform')).toBe('translate(0 4)')
        expect(edge?.getAttribute('d')).toContain(outline)
      }
    })
    // Each layer cuts with its own outline.
    expect(ids.size).toBe(LAPTOP.layers.length * 2)
  })

  it('starts the hill without a shadow that is slow to decode, after 300ms at most', async () => {
    vi.useFakeTimers()
    withCanvas(false)
    const box = firstFrame()
    const building = build(box, PHONE)
    await vi.advanceTimersByTimeAsync(299)
    expect(box).not.toHaveClass('is-playing')
    await vi.advanceTimersByTimeAsync(1)
    await building
    expect(box).toHaveClass('is-playing')
  })
})

describe('where a shadow is drawn', () => {
  const square = 'M100 100C100 100 300 100 300 100C300 100 300 300 300 300C300 300 100 300 100 300Z'
  const map: SplashMap = { width: 400, height: 400, shadow: { dy: 4, deviation: 5 }, layers: [] }

  it('covers the outline and the blur round it (3 deviations), and the part moved down shows', () => {
    const frame = frameOf(map, square, { width: 400, height: 400 })
    expect(frame.left).toBe(100 - 15)
    expect(frame.top).toBe(100 - 15)
    expect(frame.left + frame.width).toBeGreaterThanOrEqual(300 + 15)
    expect(frame.top + frame.height).toBeGreaterThanOrEqual(300 + 15)
  })

  it('is cut to the screen, with the drawing’s middle in the screen’s middle', () => {
    // A phone-sized screen on a 400 by 400 drawing: 100 to 300 across, 50 to 350 down.
    const frame = frameOf(map, square, { width: 200, height: 300 })
    expect(frame.left).toBe(100)
    // A little above the screen too, for the blur moved down onto it.
    expect(frame.top).toBe(85)
    expect(frame.left + frame.width).toBeLessThanOrEqual(300 + 1 / SHADOW_PIXELS_A_POINT)
  })

  it('is a whole number of canvas pixels each way, so the picture stretches back exactly', () => {
    const frame = frameOf(map, 'M100.5 100.25C150 100 201 100 251 103Z', {
      width: 400,
      height: 400,
    })
    expect((frame.width * SHADOW_PIXELS_A_POINT) % 1).toBe(0)
    expect((frame.height * SHADOW_PIXELS_A_POINT) % 1).toBe(0)
  })
})

describe('how large the drawing shows', () => {
  it('is 1px a unit on a screen the drawing’s size', () => {
    expect(scaleOf(PHONE, { width: 390, height: 844 }, false)).toBe(1)
    expect(scaleOf(TABLET, { width: 834, height: 1194 }, false)).toBe(1)
    expect(scaleOf(LAPTOP, { width: 1440, height: 900 }, true)).toBe(1)
  })

  it.each([
    ['a tall phone', PHONE, 430, 932],
    ['a short phone', PHONE, 360, 640],
    ['a small tablet', TABLET, 768, 1024],
    ['a large tablet', TABLET, 1024, 1366],
    ['a tablet on its side', LAPTOP, 1366, 1024],
    ['a large phone on its side', LAPTOP, 932, 430],
    ['a large desktop', LAPTOP, 2560, 1440],
  ] as const)('covers %s, and no more than that', (_name, map, width, height) => {
    const scale = scaleOf(map, { width, height }, width >= 1024 && width > height)
    expect(map.width * scale).toBeGreaterThan(width - 0.001)
    expect(map.height * scale).toBeGreaterThan(height - 0.001)
    // One way it only just fits.
    expect(Math.min((map.width * scale) / width, (map.height * scale) / height)).toBeCloseTo(1, 6)
  })

  it('is never so small that the name is wider than the hill’s top layer', () => {
    const top = (map: SplashMap): number => {
      const frame = frameOf(map, map.layers.at(-1) ?? '', { width: 99999, height: 99999 })
      // The outline's own width: the frame, less the blur each side of it.
      return frame.width - 2 * Math.ceil(map.shadow.deviation * 3)
    }
    // Small phones, upright and on their side: the name is 204px wide, and keeps 8px each side.
    for (const [map, width, height] of [
      [PHONE, 320, 480],
      [LAPTOP, 480, 320],
      [LAPTOP, 844, 390],
    ] as const) {
      const scale = scaleOf(map, { width, height }, false)
      expect(top(map) * scale).toBeGreaterThanOrEqual(204 + 16 - 2)
    }
    // The larger name (292px) on a short, wide screen.
    expect(
      top(LAPTOP) * scaleOf(LAPTOP, { width: 1024, height: 500 }, true),
    ).toBeGreaterThanOrEqual(292 + 16 - 2)
  })
})

describe('the name', () => {
  it('is Contour’s wordmark, a thin rule and HQ, under the mark, and hidden from screen readers', () => {
    const box = playedOn(PHONE)
    const name = box.querySelector('.splash-name')
    expect(box.lastElementChild).toBe(name)
    const mark = name?.querySelector('img')
    expect(mark?.getAttribute('alt')).toBe('')
    expect(mark?.getAttribute('src')).toMatch(/wordmark/)
    expect(name?.querySelector('.splash-rule')).not.toBeNull()
    expect(name?.textContent).toBe('HQ')
  })
})

describe('the motion', () => {
  const play = read('src/pwa/splash/play.css')
  // Each animation in play.css: its curve, and when it ends. A layer starts at its own delay, and
  // the top layer's is the latest.
  const parts = [...play.matchAll(/(\d+)ms (var\(--[\w-]+\)) (\d+ms|var\(--splash-delay\))/g)].map(
    ([, length, curve, start]) => ({
      curve,
      end:
        Number(length) +
        (start === 'var(--splash-delay)' ? LAST_LAYER_MS : Number.parseInt(start, 10)),
    }),
  )

  it('glides on the splash’s own soft curves, not the quick springs of the pages', () => {
    expect(parts.length).toBeGreaterThanOrEqual(5)
    for (const { curve } of parts) {
      expect(['var(--splash-ease)', 'var(--splash-glide)']).toContain(curve)
    }
  })

  it('is still a beat before the Navy lifts, so nothing redraws as it starts', () => {
    expect(Math.max(...parts.map(({ end }) => end))).toBeLessThanOrEqual(HAND_OVER_MS - 200)
  })
})

describe('the drawings', () => {
  it.each([
    ['phone', PHONE, 390, 844, 11],
    ['tablet', TABLET, 834, 1194, 9],
    ['laptop', LAPTOP, 1440, 900, 10],
  ] as const)(
    'the %s’s is the design’s: its screen and its layers',
    (_name, map, width, height, count) => {
      expect([map.width, map.height]).toEqual([width, height])
      expect(map.layers).toHaveLength(count)
      // Each is one closed outline of curves: an SVG path and nothing else.
      for (const outline of map.layers) expect(outline).toMatch(/^M[-\d. C]+Z$/)
    },
  )
})

describe('the first frame', () => {
  const html = read('index.html')
  const css = read('src/styles/index.css')
  const play = read('src/pwa/splash/play.css')

  it('is in index.html, so it shows before any code loads, and hidden from screen readers', () => {
    expect(html).toContain(`<div id="${SPLASH_ID}" aria-hidden="true">`)
    expect(html).toContain('class="splash-mark"')
    // After the app's own box, so it paints on top of the page from the start.
    expect(html.indexOf(`id="${SPLASH_ID}"`)).toBeGreaterThan(html.indexOf('id="root"'))
  })

  it('shows each time the website opens, at every screen size, and steps aside by itself if no code comes', () => {
    const box = css.match(/#splash \{[^}]*\}/)?.[0] ?? ''
    expect(box).toContain('position: fixed;')
    expect(box).toContain('background-color: var(--splash-sea);')
    expect(box).toContain('animation: splash-aside 400ms var(--ease) 8s 1 both;')
    expect(box).not.toContain('display: none;')
    expect(css).not.toContain('display-mode')
  })

  it('holds the sign-in page lines until the Navy lifts', () => {
    expect(css).toMatch(
      /body:has\(#splash:not\(\.is-leaving\)\) \.contour-line \{\s*animation-play-state: paused;/,
    )
  })

  it('uses the same words for a wide screen as the code', () => {
    expect(css).toContain(`@media ${WIDE}`)
    expect(play).toContain(`@media ${WIDE}`)
  })

  it('keeps every colour in the tokens, the same in light and dark', () => {
    const tokens = read('src/styles/tokens.css')
    for (const name of ['sea', 'land-low', 'land-high', 'ink', 'shade']) {
      const line = tokens.match(new RegExp(`--splash-${name}: light-dark\\((#\\w+), (#\\w+)\\);`))
      expect(line, name).not.toBeNull()
      expect(line?.[1]).toBe(line?.[2])
    }
  })
})
