// @vitest-environment node
/**
 * The faint glass on header bands, Home's cards and the Strategy meeting's tile row, and the
 * tighter sidebar (PLAN-V26 Part 5, PLAN-V38 choices 30 to 32). The contrast is worked out on the
 * colour the see-through token makes over what is behind it.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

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

/** A token's colour and its alpha, in one mode. */
function token(name: string, mode: Mode): { colour: Colour; alpha: number } {
  const pair = /^light-dark\((.+)\)$/.exec(declared(name))?.[1]
  if (!pair) throw new Error(`--${name} isn't a light-dark() colour`)
  const value = pair.split(/,(?![^(]*\))/)[mode === 'light' ? 0 : 1]?.trim() ?? ''
  const hex = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(value)
  if (hex) {
    const at = (index: number) => parseInt(hex[index] ?? '0', 16)
    return { colour: [at(1), at(2), at(3)], alpha: 1 }
  }
  const rgb = /^rgb\((\d+) (\d+) (\d+) \/ (\d+)%\)$/.exec(value)
  if (!rgb) throw new Error(`--${name} is "${value}", which this test can't read`)
  const at = (index: number) => Number(rgb[index])
  return { colour: [at(1), at(2), at(3)], alpha: at(4) / 100 }
}

/** The colour a see-through token makes over a solid one: the page by default. */
function overPage(glass: string, mode: Mode, under = 'background'): Colour {
  const { colour, alpha } = token(glass, mode)
  const page = token(under, mode).colour
  const mixed = (index: 0 | 1 | 2) => colour[index] * alpha + page[index] * (1 - alpha)
  return [mixed(0), mixed(1), mixed(2)]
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

// `--glass-card` is the colour of Home's cards and of the Strategy meeting's tiles (PLAN-V38
// choice 30): the same token, so these pairs hold for both.
describe('text on the faint glass is at least 4.5:1', () => {
  for (const mode of ['light', 'dark'] as const) {
    for (const glass of ['glass-band', 'glass-card']) {
      for (const text of ['foreground', 'muted-foreground', 'accent-ink', 'accent-strong']) {
        it(`${mode}: --${text} on --${glass} over the page`, () => {
          const value = ratio(token(text, mode).colour, overPage(glass, mode))
          expect(value, `${value.toFixed(2)}:1`).toBeGreaterThanOrEqual(4.5)
        })
      }
    }
  }
})

/*
  The Strategy meeting's two floating bars (PLAN-V38 choice 31): Status updates' save bar and the
  meeting screen's top bar. They blur what scrolls under them, a draft card or the page, so their
  words are checked over both. (Over a card's words the blur leaves a soft tint of the same two.)
*/
describe("words on the bar's glass are at least 4.5:1, over the page and over a card", () => {
  for (const mode of ['light', 'dark'] as const) {
    for (const under of ['background', 'card']) {
      for (const text of ['foreground', 'muted-foreground', 'accent-strong', 'pass-ink']) {
        it(`${mode}: --${text} on --glass-bar over --${under}`, () => {
          const value = ratio(token(text, mode).colour, overPage('glass-bar', mode, under))
          expect(value, `${value.toFixed(2)}:1`).toBeGreaterThanOrEqual(4.5)
        })
      }
    }
  }
})

const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, selector, body]) => ({
  selectors: (selector ?? '').split(',').map((one) => one.trim()),
  body: body ?? '',
}))
const reducedCss = css.slice(css.indexOf('@media (prefers-reduced-transparency: reduce)'))
const reducedRules = [...reducedCss.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(
  ([, selector, body]) => ({
    selectors: (selector ?? '').split(',').map((one) => one.trim()),
    body: body ?? '',
  }),
)

/** The solid colour a selector gets with reduced transparency, or null. */
function solidWhenReduced(selector: string): string | null {
  const rule = reducedRules.find((one) => one.selectors.includes(selector))
  return /background-color: var\(--(background|card|popover)\)/.exec(rule?.body ?? '')?.[1] ?? null
}

describe('every glass is solid with reduced transparency', () => {
  // Each selector the stylesheet gives a see-through glass colour.
  const glassy = [
    ...new Set(
      rules
        .filter((rule) => /background-color: var\(--glass-/.test(rule.body))
        .flatMap((rule) => rule.selectors),
    ),
  ]

  it('finds the glass: the bars, the floating layers, the faint glass and the frosted cards', () => {
    expect(glassy).toEqual(
      expect.arrayContaining([
        '.glass-surface',
        '.glass-bar',
        '.glass-band',
        ".glass-cards [data-slot='card']",
        ".glass-cards [data-slot='tile']",
        '.glass-dash',
      ]),
    )
  })

  it.each(glassy)('%s', (selector) => {
    expect(solidWhenReduced(selector), selector).not.toBeNull()
  })
})

describe('the faint glass', () => {
  const faint = rules.filter((rule) =>
    rule.selectors.some((one) => /\.glass-(band|cards)/.test(one)),
  )

  it('never blurs', () => {
    expect(faint.length).toBeGreaterThan(0)
    for (const { selectors, body } of faint) {
      expect(body, selectors.join(', ')).not.toMatch(/filter|blur/)
    }
  })

  it('reaches no list, table, row or form: only cards and tiles', () => {
    for (const { selectors } of faint) {
      for (const selector of selectors) {
        expect(selector).not.toMatch(/\b(table|tr|td|ul|ol|li|form)\b/)
        expect(selector).toMatch(/^\.glass-band$|^\.glass-cards \[data-slot='(card|tile)'\]$/)
      }
    }
  })

  it('is solid with reduced transparency', () => {
    expect(solidWhenReduced('.glass-band')).toBe('background')
    expect(solidWhenReduced(".glass-cards [data-slot='card']")).toBe('card')
    expect(solidWhenReduced(".glass-cards [data-slot='tile']")).toBe('card')
  })

  it("is on the header band, Home and the Strategy meeting's tile row", () => {
    expect(read('components/page-header.tsx')).toContain('glass-band')
    expect(read('shell/home.tsx')).toContain('glass-band')
    expect(read('shell/home.tsx')).toContain('glass-cards')
    expect(read('apps/strategy-meeting/kit/tile-row.tsx')).toContain('glass-cards')
    // The shared tile is the "tile" the glass reaches; Today's say "today-tile" and stay solid.
    expect(read('components/tile/tile.tsx')).toContain("slot = 'tile'")
    expect(read('apps/assistant/today/tile.tsx')).toContain('slot="today-tile"')
  })
})

describe('the tighter sidebar', () => {
  const sidebar = read('components/ui/sidebar.tsx')

  it('has 32px rows with a mouse and 44px for a finger and under 640px', () => {
    expect(sidebar).toMatch(/default:\s*"h-8 text-ui touch:h-11 /)
    expect(read('shell/app-sidebar.tsx')).toContain('className="h-8 touch:h-11')
    // `touch:` is a finger's screen or a window under 640px, so 390px gets 44px.
    expect(css).toMatch(
      /@custom-variant touch\s*\{\s*@media \(pointer: coarse\), \(max-width: 639px\)/,
    )
  })

  it('keeps 44px tall when it is folded to icons on a touch screen, inside the 52px rail', () => {
    expect(sidebar).toContain('touch:group-data-[collapsible=icon]:h-11!')
    expect(sidebar).toContain('touch:group-data-[collapsible=icon]:w-9!')
  })

  it('has 2px between rows, and 4px for a finger', () => {
    expect(sidebar).toMatch(/flex-col gap-0\.5 touch:gap-1/)
    expect(sidebar).toMatch(/flex-col gap-0\.5 border-l[^"]*touch:gap-1/)
  })

  // PLAN-V33 T1-1 (choice 7): the projects with pages take the plain rows' rhythm.
  it('puts the projects in the plain rows column, with its gap and no padding of their own', () => {
    const menu = read('shell/app-sidebar.tsx')
    // One column: Home's list of plain rows, then each project's group, 2px apart (4px on touch).
    expect(menu).toContain('<SidebarGroupContent className="flex flex-col gap-0.5 touch:gap-1">')
    // A project's group has no padding, open and folded to icons alike.
    expect(menu.match(/role="group" aria-labelledby=\{labelId\} className="p-0"/g)).toHaveLength(2)
    // Its row and its pages are a column with the same gap, and its pages' list has no padding.
    expect(menu).toContain('className="group/collapsible flex flex-col gap-0.5 touch:gap-1"')
    expect(menu).toContain('<SidebarMenuSub className="py-0">')
    // The pages are the plain rows' height.
    expect(menu).toContain('className="h-8 touch:h-11 ')
  })

  it('gives "To be developed" the rows height on touch, their gap, and its words where theirs start', () => {
    const menu = read('shell/app-sidebar.tsx')
    expect(menu).toContain('<SidebarGroupLabel asChild className="pl-9 touch:h-11">')
    expect(menu).toContain('className="group/planned gap-0.5 touch:gap-1"')
  })

  it('names a folded group for a screen reader only, with no box over the row above it', () => {
    const menu = read('shell/app-sidebar.tsx')
    // The folded label is a 32px box pulled 32px up, over the row above: it would take its clicks.
    expect(
      menu.match(/<span id=\{(?:labelId|PLANNED_LABEL_ID)\} className="sr-only">/g),
    ).toHaveLength(2)
    expect(menu).not.toMatch(/<SidebarGroupLabel id=/)
  })
})
