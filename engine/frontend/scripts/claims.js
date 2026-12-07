/**
 * PLAN-V35 T2-3's browser check: Claims, on a phone and on a laptop, in light and in dark.
 *
 *   node scripts/claims.js                      # from engine/frontend
 *   SHOTS=/some/folder node scripts/claims.js   # and a screenshot of each step there
 *
 * It starts the website with Vite on a free port (no backend: every API call is answered here, by
 * a small stand-in for Finance that keeps its claims in memory), on Monday 7 December 2026, 10:00
 * am Melbourne time, opens Finance in Chromium, and checks:
 *
 * 1. on a phone (390 by 844, a finger), as Jo Sample, Staff with no ticks: My claims fits, with
 *    every control at least 44px each way; New claim opens a sheet from the bottom; a real photo
 *    (2,400 px on its long side) is taken through the camera input, shown, and sent as a JPEG of
 *    at most 1,600 px and well under 2 MB; the category, the amount and the client job are picked
 *    by touch; a double tap on Send claim sends once; the money goes as text ("84.50"); the sheet
 *    closes, the claim is first in the list, and Back leaves the page instead of opening the form
 *    again; a claim opens as a sheet with its receipt drawn from its own route, Back closes it,
 *    and a second Back doesn't open it again; a sent-back claim opens on the approver's note;
 * 2. on a laptop (1440 by 900), as Pat Sample, with the Approve claims tick, by keyboard only:
 *    the list fits; Pat's own claim says "Your claim" and has no tick box; Tab and Space pick
 *    every claim, Enter on "Approve 2 claims" approves the two that aren't Pat's; then "Mark 3
 *    claims paid" asks the pay date (today, in Melbourne) and Enter sends it; a claim opens in a
 *    576px panel with the list still beside it, and Esc gives the focus back to its row;
 * 3. the approver's page on a phone: it fits by touch, a claim opens as a sheet, and Send back
 *    with no note says what is missing and sends nothing;
 * 4. the same pages in dark: they fit, and the page is dark.
 *
 * It ends with "All checks passed." and code 0, or the failed checks and code 1. Nothing is sent
 * anywhere: an API call it doesn't know gets a 404 here, and the dev server's own `/api` proxy
 * points at a closed port while it runs. Made-up names only.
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
const PHONE = { width: 390, height: 844 }
/** The side panel's width from a tablet up (DESIGN.md "List and detail"). */
const PANEL_WIDTH = 576
/** A fingertip's room, each way (DESIGN.md "Touch"). */
const TAP = 44
const NOW = new Date('2026-12-07T10:00:00+11:00')
const TODAY = '2026-12-07'
const MELBOURNE = { timezoneId: 'Australia/Melbourne', locale: 'en-AU' }
/** The server's limit for a receipt, and the long side a photo is shrunk to. */
const FILE_MAX = 2 * 1024 * 1024
const LONG_SIDE_MAX = 1600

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
  server: { host: '127.0.0.1', port: 5335, strictPort: false },
})
await server.listen()
const base = server.resolvedUrls?.local[0] ?? 'http://127.0.0.1:5335/'

// --- A small stand-in for Finance ----------------------------------------------------------------

const JO = { id: '11111111-2222-3333-4444-555555555555', name: 'Jo Sample' }
const PAT = { id: '22222222-3333-4444-5555-666666666666', name: 'Pat Sample' }

function me(who, role, features) {
  return {
    auth_required: true,
    user: {
      id: who.id,
      email: 'sample@example.test',
      username: 'sample',
      name: who.name,
      position: null,
      role,
      apps: [...new Set(features.map((feature) => feature.split('.')[0]))],
      features,
    },
    session: null,
    platform_admin_name: 'Al Sample',
    first_sign_in: false,
    open_apps: ['finance'],
  }
}

const CATEGORIES = [
  { key: 'travel', name: 'Travel and parking', active: true },
  { key: 'meals', name: 'Meals and entertainment', active: true },
  { key: 'materials', name: 'Materials and samples', active: true },
]

const FORM = {
  categories: CATEGORIES,
  claim_limit: '500.00',
  file_max_bytes: FILE_MAX,
  file_types: ['image/jpeg', 'image/png', 'application/pdf'],
  amount_max: '100000.00',
  can_send: true,
  can_approve: false,
}

const JOBS = [
  {
    kind: 'ops_job',
    id: 'bbbbbbbb-0000-4000-8000-000000000001',
    label: 'Northwind fit-out',
    detail: null,
  },
  { kind: 'hubspot_company', id: '201', label: 'Sample Logistics Pty Ltd', detail: 'Melbourne' },
  { kind: 'none', id: null, label: 'No client (office cost)', detail: null },
]

const STATUS_WORDS = {
  sent: 'Sent',
  approved: 'Approved',
  paid: 'Paid',
  sent_back: 'Sent back',
  withdrawn: 'Withdrawn',
}

const FLAG_WORDS = {
  no_receipt: 'No receipt',
  over_limit: 'Over the limit',
  waiting: 'Waiting 8 days',
}

let made = 0
function newId() {
  made += 1
  return `aaaaaaaa-0000-4000-8000-${made.toString().padStart(12, '0')}`
}

/** A claim as the stand-in keeps it. `receipt` holds the file's bytes. */
function stored(person, over) {
  return {
    id: newId(),
    person,
    spent_on: '2026-12-04',
    what_for: 'Taxi to the Northwind site',
    category: CATEGORIES[0],
    job: { kind: 'none', id: null, label: 'No client (office cost)' },
    amount: '84.50',
    gst: '7.68',
    note: null,
    status: 'sent',
    sent_at: '2026-12-04T03:10:00Z',
    decided_by: null,
    decided_at: null,
    send_back_note: null,
    paid_on: null,
    paid_by: null,
    receipt: null,
    ...over,
  }
}

function daysWaiting(claim) {
  if (claim.status !== 'sent' && claim.status !== 'approved') return null
  return Math.floor((NOW.getTime() - new Date(claim.sent_at).getTime()) / 86_400_000)
}

function flagsOf(claim) {
  if (claim.status !== 'sent' && claim.status !== 'approved') return []
  const flags = []
  if (!claim.receipt) flags.push('no_receipt')
  if (Number(claim.amount) > 500) flags.push('over_limit')
  if ((daysWaiting(claim) ?? 0) >= 8) flags.push('waiting')
  return flags
}

/** A claim as the server would send it to `asker`: its words, its flags and what they may do. */
function out(claim, asker, canDecide) {
  const mine = claim.person.id === asker.id
  const actions = []
  if (mine && (claim.status === 'sent' || claim.status === 'sent_back')) {
    actions.push('edit', 'withdraw')
  }
  if (!mine && canDecide && claim.status === 'sent') actions.push('approve', 'send_back')
  if (!mine && canDecide && claim.status === 'approved') actions.push('undo_approve', 'mark_paid')
  const flags = flagsOf(claim)
  return {
    id: claim.id,
    person: claim.person,
    mine,
    spent_on: claim.spent_on,
    what_for: claim.what_for,
    category: claim.category,
    job: claim.job,
    amount: claim.amount,
    gst: claim.gst,
    note: claim.note,
    status: claim.status,
    status_word: STATUS_WORDS[claim.status],
    sent_at: claim.sent_at,
    // The change mark: an approver's decision sends it back.
    updated_at: claim.updated_at ?? claim.sent_at,
    days_waiting: daysWaiting(claim),
    decided_by: claim.decided_by,
    decided_at: claim.decided_at,
    send_back_note: claim.send_back_note,
    paid_on: claim.paid_on,
    paid_by: claim.paid_by,
    receipt: claim.receipt
      ? {
          content_type: claim.receipt.type,
          size_bytes: claim.receipt.bytes.length,
          added_at: claim.sent_at,
          url: `/api/v1/finance/claims/${claim.id}/receipt`,
        }
      : null,
    flags,
    flag_words: flags.map((flag) => FLAG_WORDS[flag]),
    actions,
  }
}

/** The parts of a multipart body: its text fields, and its file (name, type and bytes). */
function readForm(request) {
  const body = request.postDataBuffer() ?? Buffer.alloc(0)
  const type = request.headers()['content-type'] ?? ''
  const boundary = /boundary=(.+)$/.exec(type)?.[1] ?? ''
  const fields = {}
  let file = null
  if (!boundary) return { fields, file, multipart: false }
  const mark = Buffer.from(`--${boundary}`)
  let at = body.indexOf(mark)
  while (at !== -1) {
    const next = body.indexOf(mark, at + mark.length)
    if (next === -1) break
    const part = body.subarray(at + mark.length + 2, next - 2)
    const split = part.indexOf('\r\n\r\n')
    if (split !== -1) {
      const head = part.subarray(0, split).toString('utf8')
      const value = part.subarray(split + 4)
      const name = /name="([^"]+)"/.exec(head)?.[1] ?? ''
      const filename = /filename="([^"]*)"/.exec(head)?.[1]
      if (filename !== undefined) {
        file = {
          name: filename,
          type: /content-type:\s*(\S+)/i.exec(head)?.[1] ?? '',
          bytes: Buffer.from(value),
        }
      } else {
        fields[name] = value.toString('utf8')
      }
    }
    at = next
  }
  return { fields, file, multipart: true }
}

/** What the file is, from its first bytes, as the server reads it. */
function kindOf(bytes) {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg'
  if (bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return 'image/png'
  }
  if (bytes.subarray(0, 5).toString('latin1') === '%PDF-') return 'application/pdf'
  return null
}

/**
 * Finance, for one person: its claims in memory, and every change it was asked for (`sent`).
 * `canDecide` is the Approve claims tick on someone who isn't a Viewer.
 */
function finance(asker, account, claims, canDecide) {
  const sent = []
  let marks = 0
  const one = (id) => claims.find((claim) => claim.id === id)
  const problem = (route, status, title, detail, code) =>
    route.fulfill({ status, json: { title, status, detail, code, request_id: 'claims-check' } })
  // Each claim comes with the change mark the page read (`updated_at`), as the real server asks.
  const batch = (seen, change) => {
    const done = []
    const skipped = []
    for (const { id, updated_at: mark } of seen) {
      const claim = one(id)
      if (!claim) skipped.push({ id, reason: 'not_found', detail: 'No claim with that id.' })
      else if (claim.person.id === asker.id) {
        skipped.push({ id, reason: 'own_claim', detail: 'It is your own claim.' })
      } else if (mark !== (claim.updated_at ?? claim.sent_at)) {
        skipped.push({ id, reason: 'changed', detail: 'It changed since it was last read.' })
      } else {
        const why = change(claim)
        if (why) skipped.push({ id, reason: why, detail: 'It was left as it was.' })
        else {
          marks += 1
          claim.updated_at = new Date(NOW.getTime() + marks).toISOString()
          done.push(out(claim, asker, canDecide))
        }
      }
    }
    return { done, skipped }
  }

  const answer = async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    const path = url.pathname.replace(/^\/api\/v1/, '')
    const method = request.method()
    const json = (body, status = 200) => route.fulfill({ status, json: body })
    const query = url.searchParams
    const limit = Number(query.get('limit') ?? '25')
    const offset = Number(query.get('offset') ?? '0')

    if (path === '/auth/me') return json(account)
    if (path === '/finance/claims/form') return json({ ...FORM, can_approve: canDecide })
    if (path === '/finance/jobs') {
      const word = (query.get('q') ?? '').toLowerCase()
      return json({
        picks: JOBS.filter((job) => job.kind === 'none' || job.label.toLowerCase().includes(word)),
        more: false,
      })
    }

    if (path === '/finance/claims' && method === 'GET') {
      const status = query.get('status')
      const mine = claims
        .filter((claim) => claim.person.id === asker.id && (!status || claim.status === status))
        .sort((a, b) => b.sent_at.localeCompare(a.sent_at))
      return json({
        items: mine.slice(offset, offset + limit).map((claim) => out(claim, asker, canDecide)),
        total: mine.length,
        limit,
        offset,
      })
    }
    if (path === '/finance/claims' && method === 'POST') {
      const form = readForm(request)
      sent.push({ method, path, form })
      if (form.file && kindOf(form.file.bytes) === null) {
        return problem(
          route,
          415,
          "That file can't be a receipt",
          'A receipt is a JPEG, a PNG or a PDF.',
          'receipt_wrong_type',
        )
      }
      if (form.file && form.file.bytes.length > FILE_MAX) {
        return problem(
          route,
          413,
          'That file is too big',
          'A receipt can be 2 MB at most.',
          'receipt_too_big',
        )
      }
      const cents = Math.round(Number(form.fields.amount) * 100)
      const gst = form.fields.gst ?? (Math.round(cents / 11) / 100).toFixed(2)
      const job =
        JOBS.find(
          (pick) =>
            pick.kind === form.fields.job_kind && (pick.id ?? '') === (form.fields.job_id ?? ''),
        ) ?? JOBS[2]
      const claim = stored(asker, {
        spent_on: form.fields.spent_on,
        what_for: form.fields.what_for,
        category:
          CATEGORIES.find((category) => category.key === form.fields.category) ?? CATEGORIES[0],
        job: { kind: job.kind, id: job.id, label: job.label },
        amount: form.fields.amount,
        gst,
        note: form.fields.note ?? null,
        sent_at: NOW.toISOString(),
        receipt: form.file ? { type: kindOf(form.file.bytes), bytes: form.file.bytes } : null,
      })
      claims.push(claim)
      return json(out(claim, asker, canDecide), 201)
    }

    const receipt = /^\/finance\/claims\/([^/]+)\/receipt$/.exec(path)
    if (receipt && method === 'GET') {
      const claim = one(receipt[1])
      if (!claim?.receipt) return problem(route, 404, 'Not found', 'No receipt.', 'not_found')
      return route.fulfill({
        status: 200,
        contentType: claim.receipt.type,
        headers: { 'cache-control': 'no-store' },
        body: claim.receipt.bytes,
      })
    }
    const single = /^\/finance\/claims\/([^/]+)$/.exec(path)
    if (single && method === 'GET') {
      const claim = one(single[1])
      const may =
        claim && (claim.person.id === asker.id || account.user.features.includes('finance.approve'))
      return may
        ? json(out(claim, asker, canDecide))
        : problem(route, 404, 'Not found', 'No claim with that id.', 'not_found')
    }

    if (path === '/finance/approver/claims' && method === 'GET') {
      const statuses = query.getAll('status')
      const matching = claims
        .filter((claim) => statuses.length === 0 || statuses.includes(claim.status))
        .sort((a, b) => a.sent_at.localeCompare(b.sent_at))
      const cents = matching.reduce((sum, claim) => sum + Math.round(Number(claim.amount) * 100), 0)
      return json({
        items: matching.slice(offset, offset + limit).map((claim) => out(claim, asker, canDecide)),
        total: matching.length,
        amount_total: (cents / 100).toFixed(2),
        limit,
        offset,
        people: [JO, PAT],
        claim_limit: '500.00',
        // Every Sent claim but the asker's own, whatever the filters.
        to_approve: claims.filter(
          (claim) => claim.status === 'sent' && claim.person.id !== asker.id,
        ).length,
        can_decide: canDecide,
      })
    }
    if (method === 'POST' && path.startsWith('/finance/approver/claims/')) {
      const body = request.postDataJSON()
      sent.push({ method, path, body })
      if (path.endsWith('/approve')) {
        return json(
          batch(body.claims, (claim) => {
            if (claim.status !== 'sent') return 'already_approved'
            claim.status = 'approved'
            claim.decided_by = asker
            claim.decided_at = NOW.toISOString()
            return null
          }),
        )
      }
      if (path.endsWith('/undo-approve')) {
        return json(
          batch(body.claims, (claim) => {
            if (claim.status !== 'approved') return 'not_approved'
            claim.status = 'sent'
            claim.decided_by = null
            claim.decided_at = null
            return null
          }),
        )
      }
      if (path.endsWith('/pay')) {
        return json(
          batch(body.claims, (claim) => {
            if (claim.status !== 'approved') return 'not_approved'
            claim.status = 'paid'
            claim.paid_on = body.paid_on ?? TODAY
            claim.paid_by = asker
            return null
          }),
        )
      }
    }

    return problem(route, 404, 'Not found', 'Not in this check.', null)
  }
  return { answer, sent, claims }
}

// --- What the checks read off the page -----------------------------------------------------------

/**
 * What scrolls sideways or is cut off, inside `root`, and every control under 44px each way
 * (counted only where `taps` is asked for: a phone).
 */
function measure(page, root, taps) {
  return page.evaluate(
    ({ root, taps, tap }) => {
      const box = document.querySelector(root)
      const width = document.documentElement.clientWidth
      const cut = []
      const small = []
      const named = (element) =>
        `${element.tagName.toLowerCase()} "${(element.getAttribute('aria-label') ?? element.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 40)}"`
      for (const element of box ? box.querySelectorAll('*') : []) {
        if (element.closest('.sr-only, [inert], [aria-hidden=true], [hidden]')) continue
        const rect = element.getBoundingClientRect()
        if (rect.width === 0 || rect.height === 0) continue
        const style = getComputedStyle(element)
        const clips = ['hidden', 'clip'].includes(style.overflowX)
        const truncates = style.textOverflow === 'ellipsis' || element.closest('[title]')
        // A row that scrolls sideways on purpose (the steps on a phone) isn't cut off.
        let scrolls = false
        for (let up = element.parentElement; up && up !== box; up = up.parentElement) {
          if (['auto', 'scroll'].includes(getComputedStyle(up).overflowX)) scrolls = true
        }
        if (scrolls) {
          // Still counted for its tap size, below.
        } else if (rect.right > width + 1 || rect.left < -1)
          cut.push(`${named(element)} runs past the edge`)
        else if (clips && !truncates && element.scrollWidth > element.clientWidth + 1)
          cut.push(`${named(element)} is cut off`)
        const control = element.matches(
          'button, input:not([type=file]), select, textarea, [role=radio], [role=checkbox], [role=combobox], a[data-slot=button]',
        )
        if (taps && control) {
          // A tick box is small to look at, with a wider place to tap around it (its label).
          const place = element.matches('[role=checkbox]')
            ? (element.closest('label') ?? element)
            : element
          const room = place.getBoundingClientRect()
          const reach = Math.max(
            room.height,
            parseFloat(getComputedStyle(place, '::after').height) || 0,
          )
          if (
            reach < tap - 0.5 ||
            (room.width < tap - 0.5 && place === element && !element.matches('[role=checkbox]'))
          ) {
            small.push(`${named(element)} is ${Math.round(room.width)}x${Math.round(reach)}`)
          }
        }
      }
      return {
        found: Boolean(box),
        sideways: document.documentElement.scrollWidth > window.innerWidth,
        cut,
        small,
      }
    },
    { root, taps, tap: TAP },
  )
}

function report(at, fit, taps) {
  check(fit.found, `${at}: it is there`)
  check(!fit.sideways, `${at}: nothing scrolls sideways`)
  check(fit.cut.length === 0, `${at}: nothing is cut off ${fit.cut.slice(0, 3).join('; ')}`)
  if (taps) {
    check(
      fit.small.length === 0,
      `${at}: every control is at least ${TAP.toString()}px to tap ${fit.small.slice(0, 5).join('; ')}`,
    )
  }
}

/** True when the page's own background is dark. */
function isDark(page) {
  return page.evaluate(() => {
    const colour = getComputedStyle(document.body).backgroundColor
    const canvas = document.createElement('canvas')
    canvas.width = 1
    canvas.height = 1
    const context = canvas.getContext('2d')
    context.fillStyle = colour
    context.fillRect(0, 0, 1, 1)
    const [red, green, blue] = context.getImageData(0, 0, 1, 1).data
    return (red * 299 + green * 587 + blue * 114) / 1000 < 90
  })
}

async function shot(page, name) {
  if (!SHOTS) return
  mkdirSync(SHOTS, { recursive: true })
  await page.screenshot({ path: join(SHOTS, `${name}.png`) })
}

/** A page of the site at a size, for one person, in light or dark. */
async function openAs(browser, size, mobile, dark, service) {
  const page = await browser.newPage({
    ...MELBOURNE,
    viewport: size,
    colorScheme: dark ? 'dark' : 'light',
    isMobile: mobile,
    hasTouch: mobile,
    acceptDownloads: true,
  })
  if (dark) {
    await page.addInitScript(() => {
      window.localStorage.setItem('lead-finder-theme', 'dark')
    })
  }
  await page.clock.setFixedTime(NOW)
  await page.route('**/api/v1/**', service.answer)
  return page
}

/** A real photo, bigger than a receipt should be: 2,400 px on its long side, as a JPEG. */
async function bigPhoto(browser) {
  const page = await browser.newPage({
    viewport: { width: 1200, height: 800 },
    deviceScaleFactor: 2,
  })
  // Many small boxes of different greys, so the JPEG is a few hundred kilobytes, like a photo.
  await page.setContent(
    `<body style="margin:0;display:grid;grid-template-columns:repeat(120,10px);font:12px monospace">${Array.from(
      { length: 120 * 80 },
      (_, index) =>
        `<i style="height:10px;background:hsl(${(index * 37) % 360} ${20 + (index % 5) * 10}% ${35 + ((index * 7) % 50)}%)"></i>`,
    ).join('')}</body>`,
  )
  const bytes = await page.screenshot({ type: 'jpeg', quality: 95 })
  await page.close()
  return bytes
}

/** A picture's size, read by the browser. */
function sizeOf(page, bytes) {
  return page.evaluate(async (base64) => {
    const raw = Uint8Array.from(atob(base64), (letter) => letter.charCodeAt(0))
    const bitmap = await createImageBitmap(new Blob([raw]))
    return { width: bitmap.width, height: bitmap.height }
  }, bytes.toString('base64'))
}

/** Tab until the focus is on what `matches` (run in the page) says, or give up. */
async function tabTo(page, matches, words, most = 120) {
  for (let presses = 0; presses < most; presses += 1) {
    await page.keyboard.press('Tab')
    const there = await page.evaluate(
      ({ source }) => {
        const test = new Function('element', `return (${source})(element)`)
        const element = document.activeElement
        return element !== null && Boolean(test(element))
      },
      { source: matches.toString() },
    )
    if (there) return true
  }
  check(false, `by keyboard: Tab reaches ${words}`)
  return false
}

// --- The checks ----------------------------------------------------------------------------------

function phoneClaims() {
  return [
    stored(JO, {
      what_for: 'Paint samples for the Northwind fit-out',
      category: CATEGORIES[2],
      amount: '62.00',
      gst: '5.64',
      status: 'sent_back',
      sent_at: '2026-12-02T01:00:00Z',
      decided_by: PAT,
      decided_at: '2026-12-03T01:00:00Z',
      send_back_note: 'The receipt is cut off. Please add the whole receipt.',
    }),
    stored(JO, {
      what_for: 'Parking at the site',
      amount: '18.00',
      gst: '1.64',
      status: 'paid',
      sent_at: '2026-11-20T01:00:00Z',
      decided_by: PAT,
      decided_at: '2026-11-21T01:00:00Z',
      paid_on: '2026-11-27',
      paid_by: PAT,
    }),
  ]
}

function approverClaims() {
  return [
    stored(JO, {
      what_for: 'Taxi to the Northwind site',
      sent_at: '2026-11-27T01:00:00Z',
      receipt: null,
    }),
    stored(JO, {
      what_for: 'Paint samples for the Northwind fit-out',
      category: CATEGORIES[2],
      amount: '620.00',
      gst: '56.36',
      sent_at: '2026-12-05T01:00:00Z',
    }),
    stored(PAT, {
      what_for: 'Parking at the site',
      amount: '18.00',
      gst: '1.64',
      sent_at: '2026-12-06T01:00:00Z',
    }),
    stored(JO, {
      what_for: 'Lunch with Sample Logistics Pty Ltd',
      category: CATEGORIES[1],
      amount: '96.40',
      gst: '8.76',
      status: 'approved',
      sent_at: '2026-12-01T01:00:00Z',
      decided_by: PAT,
      decided_at: '2026-12-02T01:00:00Z',
    }),
  ]
}

async function phoneChecks(browser, dark) {
  const mode = dark ? 'dark' : 'light'
  const at = `on a phone, ${mode}`
  const service = finance(JO, me(JO, 'staff', []), phoneClaims(), false)
  const page = await openAs(browser, PHONE, true, dark, service)
  await page.goto(`${base}finance/claims`)
  await page.locator('[data-slot=claim-row]').first().waitFor({ timeout: 30_000 })
  await page.waitForTimeout(400)

  check((await isDark(page)) === dark, `${at}: the page is ${mode}`)
  report(`${at}, My claims`, await measure(page, '#page', true), true)
  await shot(page, `claims-phone-${mode}`)

  // --- New claim, by touch ---
  await page.getByRole('button', { name: 'New claim' }).first().tap()
  const sheet = page.locator('[data-slot=bottom-sheet]')
  await sheet.waitFor()
  await sheet.locator('[data-slot=claim-form]').waitFor()
  await page.waitForTimeout(500)
  const sheetBox = await sheet.boundingBox()
  check(
    sheetBox !== null && Math.abs(sheetBox.y + sheetBox.height - PHONE.height) < 2,
    `${at}: New claim opens as a sheet from the bottom`,
  )
  check(
    await sheet.getByRole('button', { name: 'Take a photo' }).isVisible(),
    `${at}: "Take a photo" shows on a touch screen`,
  )
  check(
    (await sheet.locator('[data-slot=receipt-camera]').getAttribute('capture')) === 'environment',
    `${at}: it opens the camera at the back of the phone`,
  )
  report(`${at}, the New claim sheet`, await measure(page, '[data-slot=bottom-sheet]', true), true)
  await shot(page, `claims-phone-form-${mode}`)

  if (dark) {
    await page.close()
    return
  }

  const photo = await bigPhoto(browser)
  const before = await sizeOf(page, photo)
  await sheet
    .locator('[data-slot=receipt-camera]')
    .setInputFiles({ name: 'IMG_0412.jpg', mimeType: 'image/jpeg', buffer: photo })
  const preview = sheet.locator('[data-slot=receipt-preview]')
  await preview.waitFor({ timeout: 15_000 })
  await preview.locator('img').waitFor()
  check(
    await preview.locator('img').evaluate((img) => img.complete && img.naturalWidth > 0),
    `${at}: the photo shows before it is sent`,
  )

  await sheet.getByLabel('What was it for?').fill('Taxi to the Northwind site')
  await sheet.getByRole('combobox', { name: 'Category' }).tap()
  await page.getByRole('option', { name: 'Travel and parking' }).tap()
  await sheet.getByLabel('Amount, GST included').fill('84.5')
  await sheet.getByRole('button', { name: 'Change the client job' }).tap()
  await sheet.getByPlaceholder('Find a job or a company').fill('north')
  const job = page.getByRole('option', { name: /Northwind fit-out/ })
  await job.waitFor()
  await job.tap()
  check(
    (await sheet.locator('[data-slot=job-picker]').textContent())?.includes('Northwind fit-out') ??
      false,
    `${at}: the client job is picked from the list`,
  )
  report(`${at}, the filled form`, await measure(page, '[data-slot=bottom-sheet]', true), true)
  await shot(page, 'claims-phone-form-filled')

  // A double tap: two taps as fast as a thumb can.
  const send = sheet.getByRole('button', { name: 'Send claim' })
  await send.scrollIntoViewIfNeeded()
  const sendBox = await send.boundingBox()
  if (sendBox) {
    const x = sendBox.x + sendBox.width / 2
    const y = sendBox.y + sendBox.height / 2
    await page.touchscreen.tap(x, y)
    await page.touchscreen.tap(x, y)
  }
  await page.getByText('Claim sent.').waitFor({ timeout: 15_000 })
  await page.waitForTimeout(700)
  const posts = service.sent.filter((call) => call.path === '/finance/claims')
  check(
    posts.length === 1,
    `${at}: a double tap on Send claim sends once (${posts.length.toString()})`,
  )
  const form = posts[0]?.form
  check(form?.multipart === true, `${at}: the claim goes as a form with its file`)
  check(
    form?.fields.amount === '84.50' && form?.fields.gst === undefined,
    `${at}: the money goes as text, and GST is left to the server (amount "${form?.fields.amount ?? ''}")`,
  )
  check(
    form?.fields.spent_on === TODAY && form?.fields.category === 'travel',
    `${at}: the day is today in Melbourne (${form?.fields.spent_on ?? ''}), with the category`,
  )
  check(
    form?.fields.job_kind === 'ops_job' && form?.fields.job_id === JOBS[0].id,
    `${at}: the client job goes with it`,
  )
  const file = form?.file ?? null
  check(file !== null && kindOf(file.bytes) === 'image/jpeg', `${at}: the receipt goes as a JPEG`)
  if (file) {
    const after = await sizeOf(page, file.bytes)
    check(
      Math.max(before.width, before.height) > LONG_SIDE_MAX &&
        Math.max(after.width, after.height) <= LONG_SIDE_MAX,
      `${at}: the photo is made smaller, from ${before.width.toString()}x${before.height.toString()} to ${after.width.toString()}x${after.height.toString()}`,
    )
    check(
      file.bytes.length < photo.length && file.bytes.length < FILE_MAX,
      `${at}: it is smaller in bytes too, ${Math.round(photo.length / 1024).toString()} KB to ${Math.round(file.bytes.length / 1024).toString()} KB`,
    )
  }

  await sheet.waitFor({ state: 'detached', timeout: 5000 }).catch(() => undefined)
  check(
    !(await sheet.isVisible().catch(() => false)),
    `${at}: the sheet closes once the claim is sent`,
  )
  const first = page.locator('[data-slot=claim-row]').first()
  check(
    ((await first.textContent()) ?? '').includes('Taxi to the Northwind site') &&
      ((await first.textContent()) ?? '').includes('A$84.50'),
    `${at}: the new claim is first in the list`,
  )
  check(
    new URL(page.url()).search === '',
    `${at}: the form is out of the address (${new URL(page.url()).search || 'nothing'})`,
  )
  await shot(page, 'claims-phone-sent')

  // The form opens empty again.
  await page.getByRole('button', { name: 'New claim' }).first().tap()
  await sheet.locator('[data-slot=claim-form]').waitFor()
  check(
    (await sheet.getByLabel('What was it for?').inputValue()) === '' &&
      (await sheet.locator('[data-slot=receipt-preview]').count()) === 0,
    `${at}: the form is clear when it opens again`,
  )
  // The phone's Back closes the sheet, and stays on My claims.
  await page.goBack()
  await sheet.waitFor({ state: 'detached', timeout: 5000 }).catch(() => undefined)
  await page.waitForTimeout(300)
  check(
    !(await sheet.isVisible().catch(() => false)) &&
      new URL(page.url()).pathname === '/finance/claims' &&
      new URL(page.url()).search === '',
    `${at}: Back closes the form and stays on My claims`,
  )

  // --- One claim, as a sheet ---
  await first.locator('a').tap()
  await sheet.waitFor()
  const picture = sheet.locator('[data-slot=claim-receipt] img')
  await picture.waitFor()
  await picture.scrollIntoViewIfNeeded()
  await page.waitForFunction(
    () => {
      const img = document.querySelector('[data-slot=claim-receipt] img')
      return img instanceof HTMLImageElement && img.complete && img.naturalWidth > 0
    },
    undefined,
    { timeout: 10_000 },
  )
  const src = await picture.getAttribute('src')
  check(
    /^\/api\/v1\/finance\/claims\/[0-9a-f-]{36}\/receipt$/.test(src ?? ''),
    `${at}: the receipt is drawn from its own route (${src ?? 'none'})`,
  )
  check(new URL(page.url()).searchParams.has('claim'), `${at}: the open claim is in the address`)
  await page.waitForTimeout(400)
  report(`${at}, one claim's sheet`, await measure(page, '[data-slot=bottom-sheet]', true), true)
  await shot(page, 'claims-phone-claim')
  await page.goBack()
  await sheet.waitFor({ state: 'detached', timeout: 5000 }).catch(() => undefined)
  await page.waitForTimeout(700)
  check(
    !(await sheet.isVisible().catch(() => false)) && new URL(page.url()).search === '',
    `${at}: Back closes the claim and takes it out of the address`,
  )
  await page.goBack()
  await page.waitForTimeout(500)
  check(
    !(await sheet.isVisible().catch(() => false)) && !page.url().includes('claim='),
    `${at}: a second Back doesn't open the claim again (${page.url().replace(base, '/')})`,
  )

  // --- A sent-back claim opens on the approver's note ---
  await page.goto(`${base}finance/claims?status=sent_back`)
  await page.locator('[data-slot=claim-row] a').first().waitFor({ timeout: 30_000 })
  await page.locator('[data-slot=claim-row] a').first().tap()
  await sheet.waitFor()
  const note = sheet.locator('[data-slot=sent-back-note]')
  await note.waitFor()
  const noteFirst = await sheet
    .locator('[data-slot=claim]')
    .evaluate((claim) => claim.firstElementChild?.getAttribute('data-slot') === 'sent-back-note')
  const noteWords = (await note.textContent()) ?? ''
  check(
    noteFirst &&
      noteWords.includes('Sent back by Pat Sample') &&
      noteWords.includes('Saving sends the claim again.'),
    `${at}: a sent-back claim opens on the approver's note, and says saving sends it again`,
  )
  await page.waitForTimeout(400)
  report(`${at}, a sent-back claim`, await measure(page, '[data-slot=bottom-sheet]', true), true)
  await shot(page, 'claims-phone-sent-back')
  await sheet.getByRole('button', { name: 'Change the claim' }).tap()
  await sheet.locator('[data-slot=claim-form]').waitFor()
  await page.waitForTimeout(300)
  report(`${at}, changing a claim`, await measure(page, '[data-slot=bottom-sheet]', true), true)
  await page.close()
}

async function laptopChecks(browser, dark) {
  const mode = dark ? 'dark' : 'light'
  const at = `at 1440px, ${mode}`
  const service = finance(PAT, me(PAT, 'staff', ['finance.approve']), approverClaims(), true)
  const page = await openAs(browser, LAPTOP, false, dark, service)
  await page.goto(`${base}finance/approve`)
  await page.locator('[data-slot=claim-row]').first().waitFor({ timeout: 30_000 })
  await page.waitForTimeout(400)

  check((await isDark(page)) === dark, `${at}: the page is ${mode}`)
  report(`${at}, Claims to approve`, await measure(page, '#page', false), false)
  const totals = (await page.locator('[data-slot=claims-totals]').textContent()) ?? ''
  check(
    totals.includes('4 claims match') && totals.includes('A$818.90'),
    `${at}: the totals are the server's (${totals.trim()})`,
  )
  const own = page.locator('[data-slot=claim-row]', { hasText: 'Parking at the site' })
  check(
    ((await own.textContent()) ?? '').includes('Your claim') &&
      (await own.getByRole('checkbox').count()) === 0,
    `${at}: my own claim says "Your claim" and has no tick box`,
  )
  const flagged = page.locator('[data-slot=claim-row]', { hasText: 'Taxi to the Northwind site' })
  const flagWords = (await flagged.locator('[data-slot=claim-flags]').textContent()) ?? ''
  check(
    flagWords.includes('No receipt') && flagWords.includes('Waiting 8 days'),
    `${at}: the flags are words (${flagWords.trim()})`,
  )
  await shot(page, `approve-1440-${mode}`)

  if (dark) {
    await page.locator('[data-slot=claim-row] a').first().click()
    await page.locator('[data-slot=claim-panel]').waitFor()
    await page.waitForTimeout(500)
    report(`${at}, one claim's panel`, await measure(page, '[data-slot=claim-panel]', false), false)
    await shot(page, 'approve-1440-panel-dark')
    await page.close()
    return
  }

  // --- By keyboard only: pick every claim, approve, then mark paid ---
  await page.locator('body').click({ position: { x: 2, y: 2 } })
  const pickAll = (element) =>
    (element.getAttribute('aria-label') ?? '').startsWith('Pick every claim')
  if (await tabTo(page, pickAll, '"Pick every claim"')) {
    await page.keyboard.press('Space')
    const approve = page.getByRole('button', { name: 'Approve 2 claims' })
    await approve.waitFor({ timeout: 5000 }).catch(() => undefined)
    check(
      await approve.isVisible(),
      `${at}: Space on "Pick every claim" offers "Approve 2 claims", not my own`,
    )
    await shot(page, 'approve-1440-picked')
    if (
      await tabTo(
        page,
        (element) => element.textContent === 'Approve 2 claims',
        '"Approve 2 claims"',
        30,
      )
    ) {
      const ring = await page.evaluate(() => {
        const style = getComputedStyle(document.activeElement)
        return style.boxShadow !== 'none' || style.outlineStyle !== 'none'
      })
      check(ring, `${at}: the focused button shows a focus ring`)
      await page.keyboard.press('Enter')
      await page.getByText('2 claims approved.').waitFor({ timeout: 10_000 })
      const approved = service.sent.filter((call) => call.path.endsWith('/approve'))
      const jos = service.claims
        .filter((claim) => claim.person.id === JO.id)
        .slice(0, 2)
        .map((claim) => claim.id)
      check(
        approved.length === 1 &&
          approved[0].body.claims
            .map((claim) => claim.id)
            .sort()
            .join() === [...jos].sort().join(),
        `${at}: Enter approves the two claims that aren't mine, in one request`,
      )
    }
  }
  await page.waitForTimeout(600)
  await page.locator('body').click({ position: { x: 2, y: 2 } })
  if (await tabTo(page, pickAll, '"Pick every claim" again')) {
    await page.keyboard.press('Space')
    const pay = page.getByRole('button', { name: 'Mark 3 claims paid' })
    await pay.waitFor({ timeout: 5000 }).catch(() => undefined)
    check(await pay.isVisible(), `${at}: the approved claims offer "Mark 3 claims paid"`)
    if (
      await tabTo(
        page,
        (element) => element.textContent === 'Mark 3 claims paid',
        '"Mark 3 claims paid"',
        30,
      )
    ) {
      await page.keyboard.press('Enter')
      const dialog = page.locator('[data-slot=pay-dialog]')
      await dialog.waitFor()
      await page.waitForTimeout(300)
      const date = dialog.getByLabel('Pay date')
      check(
        (await date.inputValue()) === TODAY,
        `${at}: the pay date starts as today in Melbourne (${await date.inputValue()})`,
      )
      check(
        await page.evaluate(
          () =>
            document.querySelector('[data-slot=pay-dialog]')?.contains(document.activeElement) ??
            false,
        ),
        `${at}: the focus is inside the pay dialog`,
      )
      await shot(page, 'approve-1440-pay')
      await date.focus()
      await page.keyboard.press('Enter')
      await page.getByText('3 claims marked paid.').waitFor({ timeout: 10_000 })
      const paid = service.sent.filter((call) => call.path.endsWith('/pay'))
      check(
        paid.length === 1 && paid[0].body.paid_on === TODAY && paid[0].body.claims.length === 3,
        `${at}: Enter marks the three paid on the pay date, in one request`,
      )
      await dialog.waitFor({ state: 'detached', timeout: 5000 }).catch(() => undefined)
      check(!(await dialog.isVisible().catch(() => false)), `${at}: the pay dialog closes`)
    }
  }
  await page.waitForTimeout(500)
  const steps = await page
    .locator('[data-slot=claim-row] [data-slot=claim-status]')
    .allTextContents()
  check(
    steps.filter((word) => word.trim() === 'Paid').length === 3 &&
      steps.filter((word) => word.trim() === 'Sent').length === 1,
    `${at}: the list shows three Paid and my own still Sent (${steps.map((word) => word.trim()).join(', ')})`,
  )

  // --- One claim's panel, by keyboard ---
  await page.locator('body').click({ position: { x: 2, y: 2 } })
  const firstRow = (element) => element.matches('[data-slot=claim-row] a')
  if (await tabTo(page, firstRow, "a claim's row")) {
    await page.keyboard.press('Enter')
    const panel = page.locator('[data-slot=claim-panel]')
    await panel.waitFor()
    await page.waitForTimeout(600)
    const box = await panel.boundingBox()
    check(
      box !== null &&
        Math.abs(box.width - PANEL_WIDTH) <= 1 &&
        Math.abs(box.x + box.width - LAPTOP.width) <= 1,
      `${at}: a claim opens in a ${PANEL_WIDTH.toString()}px panel at the right (${box ? Math.round(box.width).toString() : 'none'}px)`,
    )
    const listBox = await page.locator('[data-slot=claims]').boundingBox()
    check(listBox !== null && listBox.x < (box?.x ?? 0), `${at}: the list stays beside the panel`)
    report(`${at}, one claim's panel`, await measure(page, '[data-slot=claim-panel]', false), false)
    await shot(page, 'approve-1440-panel')
    await page.keyboard.press('Escape')
    await panel.waitFor({ state: 'detached', timeout: 5000 }).catch(() => undefined)
    await page.waitForTimeout(300)
    check(
      await page.evaluate(
        () => document.activeElement?.matches('[data-slot=claim-row] a') ?? false,
      ),
      `${at}: Esc closes the panel and gives the focus back to its row`,
    )
    check(!page.url().includes('claim='), `${at}: the claim is out of the address`)
  }
  await page.close()
}

/** The approver's page on a phone: it fits, by touch, with a claim as a sheet. */
async function approverPhoneChecks(browser) {
  const at = 'on a phone, the approver'
  const service = finance(PAT, me(PAT, 'staff', ['finance.approve']), approverClaims(), true)
  const page = await openAs(browser, PHONE, true, false, service)
  await page.goto(`${base}finance/approve`)
  await page.locator('[data-slot=claim-row]').first().waitFor({ timeout: 30_000 })
  await page.waitForTimeout(400)
  report(`${at}, Claims to approve`, await measure(page, '#page', true), true)
  await shot(page, 'approve-phone')

  await page.getByRole('checkbox', { name: /^Pick every claim/ }).tap()
  const approve = page.getByRole('button', { name: 'Approve 2 claims' })
  await approve.waitFor({ timeout: 5000 }).catch(() => undefined)
  check(await approve.isVisible(), `${at}: a tap on "Pick every claim" offers "Approve 2 claims"`)
  report(`${at}, with claims picked`, await measure(page, '#page', true), true)
  await approve.scrollIntoViewIfNeeded()
  await shot(page, 'approve-phone-picked')
  await page.getByRole('checkbox', { name: /^Pick every claim/ }).tap()

  await page.locator('[data-slot=claim-row] a').first().tap()
  const sheet = page.locator('[data-slot=bottom-sheet]')
  await sheet.waitFor()
  await sheet.getByRole('button', { name: 'Send back' }).waitFor()
  await page.waitForTimeout(500)
  report(`${at}, one claim's sheet`, await measure(page, '[data-slot=bottom-sheet]', true), true)
  await shot(page, 'approve-phone-claim')
  await sheet.getByRole('button', { name: 'Send back' }).tap()
  const dialog = page.locator('[data-slot=send-back-dialog]')
  await dialog.waitFor()
  await page.waitForTimeout(400)
  report(`${at}, Send back`, await measure(page, '[data-slot=send-back-dialog]', true), true)
  await dialog.getByRole('button', { name: 'Send it back' }).tap()
  check(
    ((await dialog.textContent()) ?? '').includes('Say what needs fixing.'),
    `${at}: Send back with no note says what is missing`,
  )
  check(
    service.sent.every((call) => !call.path.endsWith('/send-back')),
    `${at}: and nothing is sent`,
  )
  await shot(page, 'approve-phone-send-back')
  await page.close()
}

const browser = await chromium.launch()
try {
  await phoneChecks(browser, false)
  await approverPhoneChecks(browser)
  await laptopChecks(browser, false)
  await phoneChecks(browser, true)
  await laptopChecks(browser, true)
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
