/**
 * PLAN-V34 T4-6's browser check: the lead card, Option 3 (Part 4).
 *
 *   node scripts/lead-card.js                      # from engine/frontend
 *   SHOTS=/some/folder node scripts/lead-card.js   # and a screenshot of each tab and width there
 *
 * It starts the website with Vite on a free port (no backend: every API call is answered here,
 * with the made-up lead in `src/apps/lead-finder/lead/full-lead.ts` and two look-alike clients),
 * opens the card in Chromium, and:
 *
 * 1. at 1440 by 900, opens each tab and measures its height, and says whether it fits one screen:
 *    the panel, with the tab names above it, no taller than the window under the top bar;
 * 2. at 1440 by 900 and 1280 by 800, checks that nothing scrolls the page sideways or is cut off at
 *    the window's edge, and nothing in the card scrolls sideways inside it either, like a table too
 *    wide for its card (T6-3);
 * 3. on a phone (390 by 844, a finger), checks each tab the same way, and that every button, tab
 *    and link that stands on its own is at least 44px tall;
 * 4. in Results' side panel at 1440 by 900, checks each tab the same way;
 * 5. checks the address: `?tab=size` opens on Size and office, a tab change writes `?tab=`, and
 *    the strip's "2 people to call →" opens Who to call with the keyboard on its tab.
 *
 * It ends with "All checks passed." and code 0, or the failed checks and code 1. A tab taller than
 * a screen is reported, not failed: the plan's Log says which and why. Nothing is sent anywhere:
 * an API call it doesn't know gets a 404 here, and the dev server's own `/api` proxy points at a
 * closed port while it runs. Made-up names only.
 */
import { mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { createServer } from 'vite'

// Playwright is installed for the whole machine, not in this project: Node's own lookup finds it.
const require = createRequire(import.meta.url)
const { chromium } = require('playwright')

const ROOT = resolve(import.meta.dirname, '..')
const SHOTS = process.env.SHOTS ?? null
const LAPTOP = { width: 1440, height: 900 }
const SMALL_LAPTOP = { width: 1280, height: 800 }
const PHONE = { width: 390, height: 844 }
/** The smallest touch target (DESIGN.md "Touch"). */
const TOUCH = 44

// Any call that slips past the page's routes fails at once, and never reaches a backend.
process.env.API_PROXY_TARGET = 'http://127.0.0.1:9'

const failures = []
function check(ok, words) {
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${words}`)
  if (!ok) failures.push(words)
}

const server = await createServer({
  root: ROOT,
  logLevel: 'error',
  server: { host: '127.0.0.1', port: 5304, strictPort: false },
})
await server.listen()
const base = server.resolvedUrls?.local[0] ?? 'http://127.0.0.1:5304/'
const fx = await server.ssrLoadModule('/src/apps/lead-finder/lead/full-lead.ts')
const LEAD = fx.fullLead()
const LEAD_ID = LEAD.id

/** The lead as one row of Results' list. */
const ROW = {
  id: LEAD_ID,
  company: LEAD.company,
  city: LEAD.facts.city.value,
  suburb: null,
  industry: LEAD.facts.industry.value,
  industry_group: LEAD.facts.industry_group,
  result: LEAD.result,
  stage: LEAD.stage,
  score: LEAD.score,
  score_checked: LEAD.score_checked,
  tier: LEAD.tier,
  band: LEAD.band,
  confidence: LEAD.confidence,
  status: LEAD.status,
  origin: LEAD.origin,
  useful: LEAD.useful,
  useful_reason: LEAD.useful_reason,
  note: LEAD.note,
  reject_note: null,
  reason: LEAD.why_it_fits,
  contact_role: LEAD.contact_role,
  cost_usd: LEAD.research.cost_usd,
  web_searches: LEAD.research.web_searches,
  created_at: LEAD.created_at,
  updated_at: LEAD.updated_at,
  excluded: null,
  form_failed: false,
  has_property: true,
  hubspot_owner: LEAD.hubspot.owner,
  hubspot_status: LEAD.hubspot.status,
  is_test: LEAD.is_test,
  office_m2: LEAD.office_m2,
  office_m2_estimated: LEAD.office_m2_estimated,
  run_id: LEAD.run_id,
  staff_in_city: LEAD.facts.staff_in_city.value,
  trigger_date: null,
  trigger_id: null,
  trigger_ids: [],
  trigger_label: null,
  sign: '',
}

/** Two made-up clients with deals that read alike, so What to pitch names the most alike job. */
const SIMILAR = {
  basis: 'profile',
  note: null,
  deals: [
    {
      hubspot_id: '501',
      name: 'Northwind Partners',
      city: 'Perth',
      industry: 'Professional services',
      deal_names: ['Level 9 fitout'],
      deal_status: 'closedwon',
      similarity: 0.82,
    },
    {
      hubspot_id: '502',
      name: 'Harbour Group',
      city: 'Sydney',
      industry: null,
      deal_names: [],
      deal_status: null,
      similarity: 0.71,
    },
  ],
  leads: [],
}

/** Answers the website's API calls: the made-up lead and its look-alikes, and nothing else. */
async function answer(route) {
  const url = new URL(route.request().url())
  const path = url.pathname.replace(/^\/api\/v1/, '')
  const json = (body, status = 200) => route.fulfill({ status, json: body })
  if (path === '/auth/me') return json({ auth_required: false, user: null, session: null })
  if (path === `/lead-finder/leads/${LEAD_ID}`) return json(LEAD)
  if (path === `/lead-finder/leads/${LEAD_ID}/similar`) {
    return json(SIMILAR)
  }
  if (path === '/lead-finder/leads') {
    return json({ items: [ROW], total: 1 })
  }
  return json(
    { title: 'Not found', status: 404, detail: 'Not in this check.', code: null, request_id: 'T4' },
    404,
  )
}

async function openCard(page) {
  await page.goto(`${base}leads/${LEAD_ID}`)
  await page.getByRole('heading', { level: 1, name: LEAD.company }).waitFor({ timeout: 30_000 })
  await page.getByRole('region', { name: 'Key numbers' }).waitFor()
  await page.waitForTimeout(400)
}

/** The tab names, in order. */
function tabNames(page, scope) {
  return scope.getByRole('tablist').getByRole('tab').allInnerTexts()
}

/** What scrolls sideways, and what stands out past the window's edge. */
function sideways(page) {
  return page.evaluate(() => {
    const width = document.documentElement.clientWidth
    const past = []
    for (const element of document.querySelectorAll('main *, [role=dialog] *')) {
      if (element.closest('.sr-only, [role=tablist]')) continue
      const rect = element.getBoundingClientRect()
      if (rect.width === 0 || rect.height === 0) continue
      if (rect.right > width + 1 || rect.left < -1) {
        past.push(
          `${element.tagName.toLowerCase()} "${(element.textContent ?? '').trim().slice(0, 30)}"`,
        )
      }
    }
    return {
      scrolls: document.documentElement.scrollWidth > document.documentElement.clientWidth,
      past: past.slice(0, 3),
    }
  })
}

/**
 * Boxes in the card (inside `root`) that scroll sideways inside it, like a table too wide for its
 * card: their words sit past the card's edge until someone scrolls. The tab names may scroll, by
 * design.
 */
function scrollsInside(page, root) {
  return page.evaluate((selector) => {
    const found = []
    for (const element of document.querySelectorAll(`${selector} *`)) {
      if (element.closest('[role=tablist]')) continue
      if (!/(auto|scroll)/.test(getComputedStyle(element).overflowX)) continue
      if (element.scrollWidth > element.clientWidth + 1) {
        const slot = element.getAttribute('data-slot')
        found.push(
          `${element.tagName.toLowerCase()}${slot ? `[${slot}]` : ''} "${(element.textContent ?? '').trim().slice(0, 30)}"`,
        )
      }
    }
    return found.slice(0, 3)
  }, root)
}

/** Buttons, tabs and links that stand on their own, under 44px tall. */
function smallTargets(page) {
  return page.evaluate((least) => {
    const small = []
    const card = document.querySelector('main') ?? document.body
    for (const element of card.querySelectorAll('button, [role=tab], a')) {
      if (element.closest('.sr-only')) continue
      const rect = element.getBoundingClientRect()
      if (rect.width === 0 || rect.height === 0) continue
      // A link inside running text keeps the text's height (DESIGN.md "Touch", as WCAG allows).
      const line = element.tagName === 'A' ? element.closest('p') : null
      if (line && (line.textContent ?? '').trim() !== (element.textContent ?? '').trim()) continue
      if (rect.height < least - 0.5) {
        small.push(
          `${(element.textContent ?? '').trim().slice(0, 30) || element.getAttribute('aria-label')} (${Math.round(rect.height).toString()}px)`,
        )
      }
    }
    return small
  }, TOUCH)
}

/** Opens one tab and measures its panel. */
async function measureTab(page, scope, name) {
  await scope.getByRole('tab', { name, exact: true }).click()
  await page.waitForTimeout(300)
  return page.evaluate((tabName) => {
    const tab = [...document.querySelectorAll('[role=tab]')].find(
      (element) => element.textContent?.trim() === tabName,
    )
    const panel = tab ? document.getElementById(tab.getAttribute('aria-controls') ?? '') : null
    const list = tab?.closest('[role=tablist]')
    // The top bar stays at the top while the page scrolls under it.
    const bar = [...document.querySelectorAll('header')].find(
      (element) => getComputedStyle(element).position === 'sticky',
    )
    return {
      panel: panel ? Math.round(panel.getBoundingClientRect().height) : 0,
      list: list ? Math.round(list.getBoundingClientRect().height) : 0,
      bar: bar ? Math.round(bar.getBoundingClientRect().height) : 0,
      window: window.innerHeight,
    }
  }, name)
}

async function shot(page, name) {
  if (!SHOTS) return
  mkdirSync(SHOTS, { recursive: true })
  await page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: true })
}

/**
 * Each tab's height, its fit, and nothing sideways, on the page or inside the card (`root`); and
 * on a phone, the touch targets.
 */
async function eachTab(page, scope, at, { touch = false, report = false, root = 'main' } = {}) {
  const names = await tabNames(page, scope)
  check(names.length === 6, `${at}: six tabs (${names.join(', ')})`)
  for (const name of names) {
    const size = await measureTab(page, scope, name)
    const room = size.window - size.bar - size.list
    const fits = size.panel <= room
    const words = `${at}, ${name}: ${size.panel.toString()}px tall, ${fits ? 'fits' : 'taller than'} one screen (${room.toString()}px under the tab names)`
    if (report) console.log(`      ${words}`)
    // A part past the window's edge fails too: the page may not scroll, but its words are cut off,
    // like Signal Hire's record on a phone before T4-6's review.
    const wide = await sideways(page)
    check(
      !wide.scrolls && wide.past.length === 0,
      `${at}, ${name}: nothing scrolls the page sideways or is cut off ${wide.past.join('; ')}`,
    )
    const inside = await scrollsInside(page, root)
    check(
      inside.length === 0,
      `${at}, ${name}: nothing scrolls sideways inside the card ${inside.join('; ')}`,
    )
    if (touch) {
      const small = await smallTargets(page)
      check(
        small.length === 0,
        `${at}, ${name}: touch targets are 44px ${small.slice(0, 4).join('; ')}`,
      )
    }
    await shot(
      page,
      `${at.replace(/[^a-z0-9]+/gi, '-')}-${name.replace(/[^a-z0-9]+/gi, '-')}`.toLowerCase(),
    )
  }
}

const browser = await chromium.launch()
try {
  // 1 and 2: the laptop, each tab measured.
  const laptop = await browser.newPage({ viewport: LAPTOP })
  await laptop.route('**/api/v1/**', answer)
  await openCard(laptop)
  await eachTab(laptop, laptop, 'at 1440x900', { report: true })
  await laptop.close()

  const small = await browser.newPage({ viewport: SMALL_LAPTOP })
  await small.route('**/api/v1/**', answer)
  await openCard(small)
  await eachTab(small, small, 'at 1280x800')
  await small.close()

  // 3: a phone, with a finger.
  const phone = await browser.newPage({ viewport: PHONE, isMobile: true, hasTouch: true })
  await phone.route('**/api/v1/**', answer)
  await openCard(phone)
  await eachTab(phone, phone, 'on a phone', { touch: true })
  await phone.close()

  // 5: the address and the strip's link to Who to call.
  const address = await browser.newPage({ viewport: LAPTOP })
  await address.route('**/api/v1/**', answer)
  await address.goto(`${base}leads/${LEAD_ID}?tab=size`)
  await address.getByRole('region', { name: 'Key numbers' }).waitFor({ timeout: 30_000 })
  const opened = await address.getByRole('tab', { selected: true }).innerText()
  check(opened === 'Size and office', `?tab=size opens on Size and office (${opened})`)
  await address.getByRole('tab', { name: 'Facts', exact: true }).click()
  await address.waitForURL(/[?&]tab=facts\b/)
  check(true, 'a tab change writes ?tab=facts into the address')
  await address.getByRole('button', { name: /people to call →$/ }).click()
  await address.waitForURL(/[?&]tab=who\b/)
  const focused = await address.evaluate(() => document.activeElement?.textContent ?? '')
  check(
    focused === 'Who to call',
    `"people to call →" opens Who to call, with the keyboard on its tab (${focused})`,
  )
  await address.close()

  // 4: Results' side panel.
  const panel = await browser.newPage({ viewport: LAPTOP })
  await panel.route('**/api/v1/**', answer)
  await panel.goto(`${base}results?lead=${LEAD_ID}`)
  const sheet = panel.getByRole('dialog')
  await sheet.getByRole('region', { name: 'Key numbers' }).waitFor({ timeout: 30_000 })
  await panel.waitForTimeout(400)
  await eachTab(panel, sheet, 'in the side panel', { root: '[role=dialog]' })
  await panel.close()

  // Dark, for the look: the card's first tab, saved only.
  if (SHOTS) {
    const dark = await browser.newPage({ viewport: LAPTOP, colorScheme: 'dark' })
    await dark.addInitScript(() => {
      window.localStorage.setItem('lead-finder-theme', 'dark')
    })
    await dark.route('**/api/v1/**', answer)
    await openCard(dark)
    await shot(dark, 'dark-1440x900')
    await dark.close()
  }
} finally {
  await browser.close()
  await server.close()
}

if (failures.length > 0) {
  console.log(`\n${failures.length.toString()} check(s) failed.`)
  process.exitCode = 1
} else {
  console.log('\nAll checks passed.')
}
