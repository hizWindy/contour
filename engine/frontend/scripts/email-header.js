/**
 * Draws the invite email's header pictures (12 Dec 2026, Al-khair's ask for an invite email in
 * Contour HQ's own look): the sign-in page's Navy band, with its contour lines and the cream
 * "Contour | HQ" lockup, and the soft curve under it, as the band has on a phone.
 *
 *   node scripts/email-header.js        (from engine/frontend)
 *
 * It writes two files to public/email/, at twice the size the email shows them, for sharp screens:
 * - invite-band.png: the band, 558 by 144 (1116 by 288). The email puts it on a Navy cell, so with
 *   pictures off (Outlook's way for a new sender) the band is still Navy, with "Contour HQ" on it.
 * - invite-curve.png: the curve under it, 558 by 20 (1116 by 40). Around the curve it is
 *   see-through, so the card shows there, in light and dark.
 * The website serves them at /email/, and the email links to them there
 * (`core/auth/invite_email.py` in the backend).
 *
 * Why pictures: an email can't use the website's stylesheet or its drawing of the lines, and a mail
 * app that turns colours around for dark mode never changes a picture, so the cream wordmark always
 * sits on Navy. The lines are the sign-in page's own (src/auth/contour-lines.ts): the strip near
 * the top of its hill, where the rings curve round the lockup (the phone band's middle strip has
 * only a few). The colours are the tokens' (tokens.css), written here once because a picture can't
 * read a stylesheet.
 *
 * Each is saved as a 128-colour PNG (the band about 24 KB, against about 90 KB as Chromium draws
 * it), with sharp, which the website's packages already have (through @huggingface/transformers).
 *
 * Run it again only if the lines, the wordmark or Navy change, and give the email's pictures a new
 * number (`PICTURES` in invite_email.py), so no mail app shows an old copy. The files are kept in
 * git, and the build doesn't make them. It needs Chromium and the website's packages (`npm ci`).
 */
import { mkdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const { chromium } = require('playwright')
const sharp = require('sharp')

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const OUT = join(ROOT, 'public', 'email')

// The size the email shows them at, in CSS pixels: the card is 560 wide with a 1px border.
const WIDTH = 558
const BAND = 144 // the phone band's height on the sign-in page (h-36)
const CURVE = 20 // the soft curve under it (h-5)
const INSET = 40 // the email's text starts 40px in, and so does the lockup
const STRIP_TOP = 60 // where the band's strip of the map starts, in the map's own units

const NAVY = '#233A56' // --brand
const CREAM = '#E5E8DB' // --brand-foreground

/** The sign-in page's lines: its view box and each line's height step and path. */
function contourLines() {
  const source = readFileSync(join(ROOT, 'src', 'auth', 'contour-lines.ts'), 'utf8')
  const viewBox = /CONTOUR_VIEWBOX = '([^']+)'/.exec(source)?.[1]
  const lines = [...source.matchAll(/\[\s*(\d+),\s*'([^']+)'/g)].map(([, step, path]) => ({
    step: Number(step),
    path,
  }))
  if (!viewBox || lines.length === 0) throw new Error('No contour lines in contour-lines.ts')
  return { viewBox, lines }
}

/** A file as a data: address, so the page needs no server. */
function dataUrl(path, type) {
  return `data:${type};base64,${readFileSync(path).toString('base64')}`
}

function page() {
  const { viewBox, lines } = contourLines()
  const top = Math.max(...lines.map((line) => line.step))
  // A strip of the map as wide as the map, as tall as the band's shape allows.
  const mapWidth = Number(viewBox.split(/\s+/)[2])
  const strip = `0 ${String(STRIP_TOP)} ${String(mapWidth)} ${((mapWidth * BAND) / WIDTH).toFixed(2)}`
  // As brand-panel.tsx draws them: higher rings a little stronger.
  const paths = lines
    .map(
      ({ step, path }) =>
        `<path d="${path}" fill="none" stroke="${CREAM}" stroke-width="1" ` +
        `stroke-opacity="${(0.1 + 0.2 * (step / top)).toFixed(3)}" ` +
        'vector-effect="non-scaling-stroke"/>',
    )
    .join('')
  const font = dataUrl(
    require.resolve('@fontsource/titillium-web/files/titillium-web-latin-600-normal.woff2'),
    'font/woff2',
  )
  const wordmark = dataUrl(join(ROOT, 'src', 'auth', 'wordmark.png'), 'image/png')
  return `<!doctype html>
<html><head><style>
  @font-face { font-family: 'Titillium Web'; font-weight: 600; src: url(${font}) format('woff2'); }
  html, body { margin: 0; background: transparent; }
  .band { position: relative; width: ${String(WIDTH)}px; height: ${String(BAND)}px; overflow: hidden; background: ${NAVY}; }
  .lines { position: absolute; inset: 0; width: 100%; height: 100%; }
  .lockup {
    position: absolute; left: ${String(INSET)}px; top: 50%; transform: translateY(-50%); margin: 0;
    display: flex; align-items: center; gap: 16px; color: ${CREAM};
  }
  .lockup img { display: block; width: 160px; height: auto; }
  .lockup .rule { width: 1px; height: 32px; background: ${CREAM}; opacity: 0.4; }
  .lockup .hq { font: 600 20px/1 'Titillium Web', sans-serif; }
  .curve { display: block; width: ${String(WIDTH)}px; height: ${String(CURVE)}px; margin-top: 8px; }
</style></head><body>
  <div class="band">
    <svg class="lines" viewBox="${strip}" preserveAspectRatio="xMidYMid slice">${paths}</svg>
    <p class="lockup"><img src="${wordmark}" alt=""><span class="rule"></span><span class="hq">HQ</span></p>
  </div>
  <svg class="curve" viewBox="0 0 600 24" preserveAspectRatio="none">
    <path d="M0 0H600V4C440 26 160 26 0 4Z" fill="${NAVY}"/>
  </svg>
</body></html>`
}

/** Saves what Chromium drew as a 128-colour PNG. */
async function save(drawn, name) {
  const path = join(OUT, name)
  const saved = await sharp(drawn)
    .png({ palette: true, colours: 128, dither: 0, effort: 10, compressionLevel: 9 })
    .toFile(path)
  console.log(
    `Wrote ${path}: ${String(saved.width)} by ${String(saved.height)}, ${String(saved.size)} bytes`,
  )
}

const browser = await chromium.launch()
try {
  const context = await browser.newContext({
    viewport: { width: WIDTH + 40, height: BAND + CURVE + 40 },
    deviceScaleFactor: 2,
  })
  const tab = await context.newPage()
  await tab.setContent(page())
  await tab.evaluate(() => document.fonts.ready)
  mkdirSync(OUT, { recursive: true })
  await save(await tab.locator('.band').screenshot(), 'invite-band.png')
  await save(await tab.locator('.curve').screenshot({ omitBackground: true }), 'invite-curve.png')
} finally {
  await browser.close()
}
