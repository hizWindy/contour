/**
 * Builds the splash's hill and the name, and starts them (index.ts says when; play.css says how
 * they move). Plain DOM and no React, as it runs while the app's own code starts.
 *
 * Each layer is an `<svg>` of its own, so the browser moves it on the graphics card (only its
 * opacity and scale change) and draws its shadow once, not again on every frame. That keeps it
 * smooth while the page loads under it. The layers share one shadow, defined once.
 */
import wordmark from '@/auth/wordmark.png'
import type { SplashMap } from '.'
import './play.css'

const SVG = 'http://www.w3.org/2000/svg'
export const SHADE_ID = 'splash-shade'

/** The first layer starts 150ms after the hill, and the last at 920ms, each taking 450ms. */
export const FIRST_LAYER_MS = 150
export const LAST_LAYER_MS = 920

/** Puts the hill under the mark and the name under it, and starts them. */
export function build(box: HTMLElement, map: SplashMap): void {
  const doc = box.ownerDocument
  const hill = doc.createDocumentFragment()
  hill.append(shade(doc, map))
  const last = Math.max(1, map.layers.length - 1)
  map.layers.forEach((outline, index) => {
    hill.append(layer(doc, map, outline, index / last))
  })
  box.prepend(hill)
  box.append(name(doc))
  box.classList.add('is-playing')
}

/** The drop shadow every layer shares. Its colour comes from play.css (--splash-shade). */
function shade(doc: Document, map: SplashMap): SVGSVGElement {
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
      'flood-opacity': '0.5',
    }),
  )
  defs.append(filter)
  return defs
}

/**
 * One layer, drawn 1px a unit with its middle in the screen's middle. `rise` is how far up the
 * hill it is, from 0 (its foot) to 1 (its top): it sets when it comes in and how light it is.
 */
function layer(doc: Document, map: SplashMap, outline: string, rise: number): SVGSVGElement {
  const box = svg(doc, 'svg', {
    class: 'splash-layer',
    viewBox: `0 0 ${String(map.width)} ${String(map.height)}`,
    width: String(map.width),
    height: String(map.height),
    focusable: 'false',
  })
  box.style.marginLeft = `${String(-map.width / 2)}px`
  box.style.marginTop = `${String(-map.height / 2)}px`
  const delay = Math.round(FIRST_LAYER_MS + rise * (LAST_LAYER_MS - FIRST_LAYER_MS))
  box.style.setProperty('--splash-delay', `${String(delay)}ms`)
  box.style.setProperty('--splash-rise', `${String(Math.round(rise * 1000) / 10)}%`)
  box.append(svg(doc, 'path', { d: outline, filter: `url(#${SHADE_ID})` }))
  return box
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
