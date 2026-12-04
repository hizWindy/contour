// @vitest-environment node
/**
 * The frosted glass of Dashboards (PLAN-V30 T3-3, Decided in chat 6): text keeps 4.5:1 and marks
 * 3:1 on the glass over the page and over the colour fields, in light and dark; the glass blurs
 * only where the browser can, never moves, and is solid with reduced transparency.
 *
 * The worst places are worked out, not guessed: a field's middle, where every ring's tint
 * overlaps (FIELD_OPACITY_MAX), all three fields on top of each other, and a contour line itself.
 * A blur only mixes these, so it can't make the contrast worse.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { FIELD_OPACITY_MAX } from '@/components/dashboards/surface-art'

const read = (path: string) => readFileSync(join(process.cwd(), 'src', path), 'utf8')
const tokens = read('styles/tokens.css')
const css = read('styles/index.css').replace(/\/\*[\s\S]*?\*\//g, '')

type Mode = 'light' | 'dark'
type Colour = readonly [number, number, number]

function declared(name: string): string {
  const found = new RegExp(`^\\s*--${name}:\\s*([^;]+);`, 'm').exec(tokens)
  if (!found?.[1]) throw new Error(`tokens.css has no --${name}`)
  return found[1].trim()
}

/** A token's colour and alpha in one mode, following var() to another token. */
function token(name: string, mode: Mode): { colour: Colour; alpha: number } {
  const value = declared(name)
  const alias = /^var\(--([\w-]+)\)$/.exec(value)?.[1]
  if (alias) return token(alias, mode)
  const pair = /^light-dark\((.+)\)$/.exec(value)?.[1]
  if (!pair) throw new Error(`--${name} isn't a light-dark() colour`)
  const side = pair.split(/,(?![^(]*\))/)[mode === 'light' ? 0 : 1]?.trim() ?? ''
  const hex = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(side)
  if (hex) {
    const at = (index: number) => parseInt(hex[index] ?? '0', 16)
    return { colour: [at(1), at(2), at(3)], alpha: 1 }
  }
  const rgb = /^rgb\((\d+) (\d+) (\d+) \/ (\d+)%\)$/.exec(side)
  if (!rgb) throw new Error(`--${name} is "${side}", which this test can't read`)
  const at = (index: number) => Number(rgb[index])
  return { colour: [at(1), at(2), at(3)], alpha: at(4) / 100 }
}

function over(top: Colour, alpha: number, under: Colour): Colour {
  const mix = (index: 0 | 1 | 2) => top[index] * alpha + under[index] * (1 - alpha)
  return [mix(0), mix(1), mix(2)]
}

function luminance(colour: Colour): number {
  const linear = (channel: number) => {
    const value = channel / 255
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * linear(colour[0]) + 0.7152 * linear(colour[1]) + 0.0722 * linear(colour[2])
}

function ratio(one: Colour, other: Colour): number {
  const [a, b] = [luminance(one), luminance(other)]
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
}

const solid = (name: string, mode: Mode) => token(name, mode).colour

/** What can be behind a card: the page, each field's middle, all three fields, a contour line. */
function backdrops(mode: Mode): Array<[string, Colour]> {
  const page = solid('background', mode)
  const field = (tone: number, under: Colour) =>
    over(solid(`dash-field-${tone.toString()}`, mode), FIELD_OPACITY_MAX, under)
  return [
    ['the page', page],
    ['Mist', field(1, page)],
    ['Eucalyptus', field(2, page)],
    ['Sand', field(3, page)],
    ['all three fields', field(3, field(2, field(1, page)))],
    ['a contour line', solid('border', mode)],
  ]
}

function glassOver(backdrop: Colour, mode: Mode): Colour {
  const glass = token('glass-dash', mode)
  return over(glass.colour, glass.alpha, backdrop)
}

const MODES: Mode[] = ['light', 'dark']

describe('text on the frosted glass is at least 4.5:1', () => {
  for (const mode of MODES) {
    for (const [where, backdrop] of backdrops(mode)) {
      for (const text of ['foreground', 'muted-foreground', 'accent-ink', 'accent-strong']) {
        it(`${mode}: --${text} on the glass over ${where}`, () => {
          const value = ratio(solid(text, mode), glassOver(backdrop, mode))
          expect(value, `${value.toFixed(2)}:1`).toBeGreaterThanOrEqual(4.5)
        })
      }
    }
  }
})

describe('the ink and the quieter ink are 4.5:1 straight on a field, between the cards', () => {
  for (const mode of MODES) {
    for (const [where, backdrop] of backdrops(mode).filter(([name]) => name !== 'a contour line')) {
      for (const text of ['foreground', 'muted-foreground', 'accent-ink']) {
        it(`${mode}: --${text} on ${where}`, () => {
          const value = ratio(solid(text, mode), backdrop)
          expect(value, `${value.toFixed(2)}:1`).toBeGreaterThanOrEqual(4.5)
        })
      }
    }
  }
})

describe('marks on the frosted glass are at least 3:1', () => {
  // The lit bar and the pace, the series of a chart of kinds, the status icons in a tab, the
  // outline of a whole, and the tick of a target.
  const marks = [
    'chart-1',
    'series-1',
    'series-2',
    'series-3',
    'series-4',
    'pass',
    'review',
    'watch-ink',
    'input',
    'foreground',
  ]
  for (const mode of MODES) {
    // A contour line is left out here: a 1px line under a 16px blur mixes away to almost nothing,
    // so no card ever has it behind the whole of a mark. (Text above keeps it, as a bound.)
    for (const [where, backdrop] of backdrops(mode).filter(([name]) => name !== 'a contour line')) {
      it(`${mode}: every mark over ${where}`, () => {
        const glass = glassOver(backdrop, mode)
        for (const mark of marks) {
          const value = ratio(solid(mark, mode), glass)
          expect(value, `--${mark}: ${value.toFixed(2)}:1`).toBeGreaterThanOrEqual(3)
        }
        // A bar that isn't lit: the quieter ink at 70%.
        const muted = over(solid('muted-foreground', mode), 0.7, glass)
        expect(ratio(muted, glass), 'the muted bar').toBeGreaterThanOrEqual(3)
      })
    }
  }
})

describe('a number’s bar to its target is at least 3:1 (PLAN-V31 choice 31)', () => {
  for (const mode of MODES) {
    for (const [where, backdrop] of backdrops(mode).filter(([name]) => name !== 'a contour line')) {
      it(`${mode}: on a card over ${where}`, () => {
        const glass = glassOver(backdrop, mode)
        // The part done, the quieter ink at 70%, on its track (`--muted`, solid) and on the glass.
        const track = solid('muted', mode)
        const done = over(solid('muted-foreground', mode), 0.7, track)
        expect(ratio(done, track), 'the part done on its track').toBeGreaterThanOrEqual(3)
        expect(ratio(done, glass), 'the part done on the glass').toBeGreaterThanOrEqual(3)
        // Today's pace, the ink, with a ring of the card's colour where it crosses the bar.
        const tick = solid('foreground', mode)
        expect(ratio(tick, solid('card', mode)), 'the pace on its ring').toBeGreaterThanOrEqual(3)
        expect(ratio(tick, track), 'the pace on the track').toBeGreaterThanOrEqual(3)
      })
    }
  }
})

describe('the frosted glass', () => {
  const rules = (source: string) =>
    [...source.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(([, selector]) =>
      /\.glass-dash\b/.test(selector ?? ''),
    )
  /** Every block that starts with `start`, whole, with what is inside its braces. */
  const blocks = (start: string) => {
    const found: string[] = []
    for (let from = css.indexOf(start); from >= 0; from = css.indexOf(start, from + 1)) {
      let depth = 0
      for (let index = css.indexOf('{', from); index < css.length; index += 1) {
        if (css[index] === '{') depth += 1
        if (css[index] === '}') depth -= 1
        if (depth === 0) {
          found.push(css.slice(from, index + 1))
          break
        }
      }
    }
    return found
  }
  /** The one block that starts with `start` and holds the frosted glass. */
  const blockWithGlass = (start: string) => {
    const found = blocks(start).filter((text) => /\.glass-dash\b/.test(text))
    expect(found, start).toHaveLength(1)
    return found[0] ?? ''
  }
  const supports = blockWithGlass('@supports ((backdrop-filter: blur(1px))')
  const reduced = blockWithGlass('@media (prefers-reduced-transparency: reduce)')

  it('is the solid card where the browser can’t blur', () => {
    const outside = rules(css.replace(supports, '').replace(reduced, ''))
    expect(outside).toHaveLength(1)
    expect(outside[0]?.[2]).toMatch(/background-color: var\(--card\)/)
    expect(outside[0]?.[2]).not.toMatch(/filter|blur/)
  })

  it('blurs what is behind it where it can, with a still blur', () => {
    const inside = rules(supports)
    expect(inside.map(([, , body]) => body).join('')).toMatch(
      /background-color: var\(--glass-dash\);[\s\S]*backdrop-filter: blur\(16px\)/,
    )
    for (const [, , body] of rules(css)) {
      expect(body).not.toMatch(/transition|animation/)
    }
  })

  it('is solid, with no blur and no edge, with reduced transparency', () => {
    const body = rules(reduced)
      .map(([, , text]) => text)
      .join('')
    expect(body).toMatch(/background-color: var\(--card\)/)
    expect(body).toMatch(/backdrop-filter: none/)
    expect(body).toMatch(/box-shadow: none/)
  })

  it('is on the Dashboards’ card, and the fields are flat tints, never a gradient', () => {
    expect(read('components/dashboards/dash-card.tsx')).toContain("'glass-dash'")
    // The code only: its comments may say what it never does.
    const surface = read('components/dashboards/surface.tsx')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/.*$/gm, '')
    expect(surface).toContain('fillOpacity={RING_OPACITY}')
    expect(surface).not.toMatch(/gradient|blur|filter/i)
  })
})
