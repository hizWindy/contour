import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { SPLASH_ID, WIDE, type SplashMap } from '.'
import { LAPTOP } from './laptop'
import { PHONE } from './phone'
import { FIRST_LAYER_MS, LAST_LAYER_MS, SHADE_ID, build } from './play'
import { TABLET } from './tablet'

/*
  The splash's look (option C, "Site model"): the hill and the name that play.ts builds, the first
  frame in index.html and index.css, and the three drawings. When it plays is in splash.test.ts.
*/

const root = join(import.meta.dirname, '..', '..', '..')
const read = (path: string): string => readFileSync(join(root, path), 'utf8')

/** The first frame, as index.html has it, with the hill built in it. */
function playedOn(map: SplashMap): HTMLElement {
  const box = document.createElement('div')
  box.id = SPLASH_ID
  box.innerHTML = '<svg class="splash-mark"></svg>'
  build(box, map)
  return box
}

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

  it('builds up from the foot, from 150ms to 920ms, and goes from dark to light on the way', () => {
    const layers = [...playedOn(PHONE).querySelectorAll<SVGSVGElement>('.splash-layer')]
    const delays = layers.map((layer) => layer.style.getPropertyValue('--splash-delay'))
    const rises = layers.map((layer) => layer.style.getPropertyValue('--splash-rise'))
    expect(delays[0]).toBe(`${String(FIRST_LAYER_MS)}ms`)
    expect(delays.at(-1)).toBe(`${String(LAST_LAYER_MS)}ms`)
    expect(rises[0]).toBe('0%')
    expect(rises.at(-1)).toBe('100%')
    const ms = delays.map((delay) => Number.parseInt(delay, 10))
    expect(ms).toEqual([...ms].sort((a, b) => a - b))
    // Even steps: 77ms apart on a phone's 11 layers.
    expect(ms[1]).toBe(227)
  })

  it('draws each layer 1px a unit, its middle in the screen’s middle', () => {
    const layer = playedOn(LAPTOP).querySelector<SVGSVGElement>('.splash-layer')
    expect(layer?.getAttribute('viewBox')).toBe('0 0 1440 900')
    expect(layer?.getAttribute('width')).toBe('1440')
    expect(layer?.getAttribute('height')).toBe('900')
    expect(layer?.style.marginLeft).toBe('-720px')
    expect(layer?.style.marginTop).toBe('-450px')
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
