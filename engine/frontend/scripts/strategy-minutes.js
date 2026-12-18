/**
 * PLAN-V38 T4-5 and T4-6's browser check: Minutes, at 390, 768, 1280 and 1440px wide, in light and
 * dark, with the keyboard and by touch.
 *
 *   node scripts/strategy-minutes.js                      # from engine/frontend
 *   SHOTS=/some/folder node scripts/strategy-minutes.js   # and a screenshot of each size and theme
 *
 * Like `strategy-kit.js`, it starts the website with Vite on a free port and nothing asks a
 * backend: every API call is answered here, by a small stand-in for the Strategy meeting that keeps
 * the minutes in memory, made up like the tests' (`src/apps/strategy-meeting/minutes/fixtures.ts`).
 * It is Tuesday 15 December 2026, 10:00 am in Melbourne, 8 minutes after the meeting ended, and
 * Sam Sample, with the Run tick, opens Minutes. It checks:
 *
 * 1. at each size, in light and dark: nothing scrolls sideways and nothing is cut off, with every
 *    group of "What goes out" open too, and the page is light or dark;
 * 2. the shape: on a phone the Summary first, then "What goes out" folded, then the transcript's
 *    card, and the main button pinned at the bottom of the screen, solid, with the page ending
 *    above it, and every control 44px or more each way; on a tablet one column; on a laptop two
 *    columns, "What goes out" on the left; the four tiles in one row on a laptop, and below that
 *    two across, with the first and the last the whole width (the tab's rule, `kit/tile-row.tsx`);
 * 3. after a transcript was read and a send left one part failed: it still fits at each size, its
 *    group is open by itself and its line counts it ("1 didn't go"), the
 *    failed part says why, with its Try again, the point added from the transcript shows apart from
 *    the summary's own, the task ticked done already says it was made and then ticked done, and a
 *    summary point found too late says so, with no Add;
 * 4. by keyboard, on a laptop: Tab reaches the main button; Enter starts the 5 second hold and puts
 *    the focus on Undo; Undo, and Esc, stop it with nothing sent and give the focus back; a double
 *    Enter sends once, after 5 seconds, with every part, says what went and takes the focus there;
 * 5. by keyboard, the upload: Tab reaches "Upload a transcript"; the arrows pick Zoom; "Choose a
 *    file" takes a .vtt file; "Read it with AI" shows AI at work, then "What AI found", where "Add
 *    to the minutes" adds and the focus moves to its Undo; Done gives the focus back to the page;
 * 6. on a phone, by touch: the pinned send holds and Undo stops it; the upload's steps, the
 *    summary's Edit and an email's Preview each fit, with every control 44px or more;
 * 7. an edit too late: Edit holds only the summary's own points, with the note that the added ones
 *    stay (it fits on a phone too); emailed meanwhile, Save says so in the server's words, the
 *    minutes are read again, Save goes and Cancel takes the focus; Esc gives it to the card's title,
 *    and Edit is gone.
 *
 * It ends with "All checks passed." and code 0, or the failed checks and code 1. Nothing is sent
 * anywhere: a call it doesn't know gets a 404 here, and the dev server's own `/api` proxy points at
 * a closed port while it runs. Made-up names only.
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
const PHONE = { width: 390, height: 844 }
const LAPTOP = { width: 1440, height: 900 }
const SIZES = [PHONE, { width: 768, height: 1024 }, { width: 1280, height: 800 }, LAPTOP]
const THEMES = ['light', 'dark']
/** A fingertip's room, each way (DESIGN.md "Touch"). */
const TAP = 44
const NOW = new Date('2026-12-15T10:00:00+11:00')
const MELBOURNE = { timezoneId: 'Australia/Melbourne', locale: 'en-AU' }
const PAGE = 'strategy-meeting/minutes'
/** How long the stand-in's AI takes to read a transcript: long enough to see it at work. */
const READ_MS = 1200
/** The hold before a send (`lib/hold.ts`). */
const HOLD_MS = 5000

// Any call that slips past the page's routes fails at once, and never reaches a backend.
process.env.API_PROXY_TARGET = 'http://127.0.0.1:9'

const failures = []
/** The calls no route here knows: each gets a 404, and the list is shown at the end. */
const unknown = new Set()
function check(ok, words) {
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${words}`)
  if (!ok) failures.push(words)
}

const near = (a, b, by = 1.5) => Math.abs(a - b) <= by

const server = await createServer({
  root: ROOT,
  logLevel: 'error',
  server: { host: '127.0.0.1', port: 5345, strictPort: false },
})
await server.listen()
const base = server.resolvedUrls?.local[0] ?? 'http://127.0.0.1:5345/'

// --- A small stand-in for the Strategy meeting ---------------------------------------------------

const MEETING_ID = '7a1d2c3b-0000-4000-8000-000000000015'
const EARLIER_ID = '7a1d2c3b-0000-4000-8000-000000000008'
const NORTHWIND = '5e000000-0000-4000-8000-00000000000a'
const HARBOURLINE = '5e000000-0000-4000-8000-00000000000b'
const SAM = { id: '9a000000-0000-4000-8000-000000000001', name: 'Sam Sample' }
const JO = { id: '9a000000-0000-4000-8000-000000000002', name: 'Jo Sample' }
const CHRIS = { id: '9a000000-0000-4000-8000-000000000003', name: 'Chris Sample' }
const PEOPLE = [SAM, JO, CHRIS]

const TASK_ONE = 'task:1'
const TASK_TWO = 'task:2'
const CHANGE_ONE = 'change:1'
const NOTE_NORTHWIND = `note:${NORTHWIND}`
const NOTE_HARBOURLINE = `note:${HARBOURLINE}`
const EMAIL_KEYS = PEOPLE.map((person) => `email:${person.id}`)
const ALL_KEYS = [TASK_ONE, TASK_TWO, CHANGE_ONE, NOTE_NORTHWIND, NOTE_HARBOURLINE, ...EMAIL_KEYS]

const ME = {
  auth_required: true,
  user: {
    id: SAM.id,
    email: 'sam@example.test',
    username: 'sam',
    name: SAM.name,
    position: null,
    role: 'staff',
    apps: ['strategy_meeting'],
    features: ['strategy_meeting.join', 'strategy_meeting.run'],
  },
  session: null,
  platform_admin_name: 'Al Sample',
  first_sign_in: false,
  open_apps: [],
}

const SUMMARY_LINES = [
  'Northwind fit-out moves to the proposal stage, with the test fit going out on Friday.',
  'Harbourline wants a second layout option before Christmas, and their budget is firm.',
  'Meridian Institute and Saltbush Labs didn\u2019t come up: both go first next week.',
]

const waiting = { state: 'waiting', error: null, problem: null }
/** A point Add to the minutes added to the summary from the transcript. */
const ADDED_POINT =
  'Saltbush Labs is hiring 40 people by March, so its lease review may come early.'
/** The server's refusal once the summary was emailed (`minutes_summary_sent`). */
const SUMMARY_SENT = {
  title: 'The summary went out already',
  status: 409,
  detail: "It was emailed to the team, so it can't change now.",
  code: 'minutes_summary_sent',
}

function minutesOf(change = {}) {
  return {
    id: MEETING_ID,
    meeting_on: '2026-12-15',
    state: 'ended',
    chair: SAM,
    // 9:00 to 9:52 am in Melbourne (AEDT, UTC+11).
    started_at: '2026-12-14T22:00:00Z',
    ended_at: '2026-12-14T22:52:00Z',
    minutes_long: 52,
    came: PEOPLE,
    projects: 18,
    discussed: 14,
    not_discussed: ['Saltbush Labs', 'Meridian Institute', 'Tidewater Co', 'Lumen Studio'],
    actions: 2,
    changes: 1,
    last_words: '5 of 7 actions from 8 Dec done',
    bd_now_cents: 1_920_000_000,
    bd_now_start_cents: 1_820_000_000,
    summary: {
      lines: SUMMARY_LINES,
      by: 'ai',
      note: null,
      edited_by: null,
      edited_at: null,
      can_go_back: false,
      added: [],
    },
    outgoing: {
      tasks: [
        {
          key: TASK_ONE,
          action_id: 'ac000000-0000-4000-8000-000000000001',
          project_id: NORTHWIND,
          deal_name: 'Northwind fit-out',
          what: 'Send the revised test fit with the second floor\u2019s breakout space',
          owner: JO,
          due_on: '2026-12-18',
          tag: null,
          done: false,
          ...waiting,
        },
        {
          key: TASK_TWO,
          action_id: 'ac000000-0000-4000-8000-000000000002',
          project_id: HARBOURLINE,
          deal_name: 'Harbourline refit',
          what: 'Send the second layout option',
          owner: CHRIS,
          due_on: '2026-12-22',
          tag: 'From the transcript \u00b7 24:00',
          done: false,
          ...waiting,
        },
      ],
      changes: [
        {
          key: CHANGE_ONE,
          change_id: 'ch000000-0000-4000-8000-000000000001',
          kind: 'deal',
          project_id: NORTHWIND,
          deal_name: 'Northwind fit-out',
          // A change the tab writes (a deal's close date): its stage never changes from here.
          field_label: 'Close date',
          from_value: 'Fri 12 Mar 2027',
          to_value: 'Fri 9 Apr 2027',
          where: 'hubspot',
          ...waiting,
        },
      ],
      notes: [
        {
          key: NOTE_NORTHWIND,
          project_id: NORTHWIND,
          deal_name: 'Northwind fit-out',
          lines: [
            'Strategy meeting, Tue 15 Dec',
            '',
            'Agreed:',
            '- Send the revised test fit (Jo Sample, by Fri 18 Dec)',
            '',
            'Changed:',
            '- Close date: Fri 12 Mar 2027 to Fri 9 Apr 2027',
          ],
          ...waiting,
        },
        {
          key: NOTE_HARBOURLINE,
          project_id: HARBOURLINE,
          deal_name: 'Harbourline refit',
          lines: ['Strategy meeting, Tue 15 Dec', '', 'Said in the meeting:', '- Budget is firm.'],
          ...waiting,
        },
      ],
      emails: PEOPLE.map((person) => {
        const actions = person.id === SAM.id ? 0 : 1
        return {
          key: `email:${person.id}`,
          person,
          came: true,
          actions,
          words:
            actions > 0 ? '1 action, then the summary' : 'No actions this time, then the summary',
          ...waiting,
        }
      }),
      hubspot_words: null,
    },
    findings: [],
    transcript_source: null,
    transcript_read_at: null,
    source_words: 'From the live notes',
    minutes_sent_at: null,
    summary_sent_at: null,
    sent_words: null,
    goes_to: 3,
    can_send: true,
    version: 3,
    ...change,
  }
}

/** The minutes with the parts in `states` (key: state, or [state, why]) set so. */
function withStates(minutes, states) {
  const set = (part) => {
    const next = states[part.key]
    if (!next) return part
    const [state, error] = Array.isArray(next) ? next : [next, null]
    return { ...part, state, error }
  }
  const out = minutes.outgoing
  return {
    ...minutes,
    outgoing: {
      ...out,
      tasks: out.tasks.map(set),
      changes: out.changes.map(set),
      notes: out.notes.map(set),
      emails: out.emails.map(set),
    },
  }
}

/** What AI found: one action the live notes missed, and two recommendations that ask first. */
function findingsOf() {
  const blank = {
    action_id: null,
    owner: null,
    due_on: null,
    due_reason: null,
    field_label: null,
    to_value: null,
    ask_owner: false,
    state: 'new',
  }
  return [
    {
      ...blank,
      id: 'f1000000-0000-4000-8000-000000000001',
      kind: 'missed',
      recommend_kind: null,
      project_id: HARBOURLINE,
      deal_name: 'Harbourline refit',
      what: 'Send the second layout option',
      why: null,
      quote: 'The second layout is what matters now.',
      said_by: SAM.name,
      said_at_seconds: 1440,
      said_at_words: '24:00',
      owner: CHRIS,
      due_on: '2026-12-22',
      button: 'Add to the minutes',
      done_words: 'Added to the minutes',
    },
    {
      ...blank,
      id: 'f1000000-0000-4000-8000-000000000002',
      kind: 'recommend',
      recommend_kind: 'talk_first',
      project_id: null,
      deal_name: null,
      what: 'Talk about Meridian Institute first next week',
      why: "It didn't come up today, and their new CEO may change the 2027 budget.",
      quote: "We'll pick up the long-term ones next week.",
      said_by: SAM.name,
      said_at_seconds: 3000,
      said_at_words: '50:00',
      button: 'Put it first next week',
      done_words: "On next week's Talk about these first",
    },
    {
      ...blank,
      id: 'f1000000-0000-4000-8000-000000000003',
      kind: 'recommend',
      recommend_kind: 'action',
      project_id: NORTHWIND,
      deal_name: 'Northwind fit-out',
      what: 'Send the co-working to office case study',
      why: 'The team agreed to send it, but nobody took it.',
      quote: 'Someone should send them our case study.',
      said_by: CHRIS.name,
      said_at_seconds: 2280,
      said_at_words: '38:00',
      ask_owner: true,
      button: 'Add to the minutes',
      done_words: 'Added to the minutes',
    },
  ]
}

/** A point for the summary AI found (not an action, a change or Put it first next week). */
function summaryPoint(n, what, state) {
  return {
    ...findingsOf()[1],
    id: `f1000000-0000-4000-8000-00000000000${n}`,
    recommend_kind: 'other',
    state,
    what,
    why: 'It matters for the pipeline, and the summary is where the team reads it.',
    quote: 'They are hiring again.',
    said_by: JO.name,
    said_at_seconds: 2700,
    said_at_words: '45:00',
    button: 'Add to the minutes',
    done_words: 'Added to the summary',
  }
}
const LATE_POINT = summaryPoint(5, 'Tidewater Co may sublease a floor next year.', 'new')

/** The summary with the point added from the transcript after its own. */
function withAdded(summary) {
  return { ...summary, lines: [...summary.lines, ADDED_POINT], added: [ADDED_POINT] }
}

/**
 * After a Zoom transcript, an edited summary sent at 10:02 am with a point added from it, and a
 * send with one part failed. The first task's action was ticked done before the minutes went.
 */
function afterMinutes() {
  const start = minutesOf()
  const read = minutesOf({
    findings: [...findingsOf(), summaryPoint(4, ADDED_POINT, 'added'), LATE_POINT],
    transcript_source: 'zoom',
    transcript_read_at: '2026-12-14T23:10:00Z',
    source_words: 'Live notes and Zoom transcript',
    summary: withAdded({
      ...start.summary,
      by: 'you',
      edited_by: SAM,
      edited_at: '2026-12-14T22:58:00Z',
    }),
    outgoing: {
      ...start.outgoing,
      tasks: start.outgoing.tasks.map((task) =>
        task.key === TASK_ONE ? { ...task, done: true } : task,
      ),
    },
    summary_sent_at: '2026-12-14T23:02:00Z',
    sent_words: 'Sent to 3 people at 10:02 am',
  })
  const states = Object.fromEntries(ALL_KEYS.map((key) => [key, 'sent']))
  states[TASK_TWO] = ['failed', "HubSpot didn't answer in time, so this task isn't there yet."]
  return withStates(read, states)
}

/** After a transcript, with a point added to the summary, and nothing sent yet. */
function addedMinutes() {
  const start = minutesOf()
  return minutesOf({
    findings: [...findingsOf(), summaryPoint(4, ADDED_POINT, 'added')],
    transcript_source: 'zoom',
    transcript_read_at: '2026-12-14T23:10:00Z',
    source_words: 'Live notes and Zoom transcript',
    summary: withAdded(start.summary),
  })
}

const LIST = {
  meetings: [
    {
      id: MEETING_ID,
      meeting_on: '2026-12-15',
      state: 'ended',
      came: 3,
      projects: 18,
      discussed: 14,
      actions: 2,
      actions_done: 0,
      actions_on_time: 0,
      bd_now_cents: 1_920_000_000,
      points: ['Northwind fit-out moves to the proposal stage.'],
      minutes_sent_at: null,
    },
    {
      id: EARLIER_ID,
      meeting_on: '2026-12-08',
      state: 'ended',
      came: 4,
      projects: 17,
      discussed: 15,
      actions: 7,
      actions_done: 5,
      actions_on_time: 5,
      bd_now_cents: 1_820_000_000,
      points: ['Kestrel Health rose A$400K.', 'Coral Bay moved to next quarter.'],
      minutes_sent_at: '2026-12-07T23:04:00Z',
    },
  ],
  words: '1 since 8 Dec \u00b7 5 of 7 actions on time',
  can_run: true,
}

/** One meeting as its screen has it, with only what Minutes reads: AI on, its team and projects. */
function meetingOf(id) {
  const item = (projectId, deal, owner) => ({
    project_id: projectId,
    deal_name: deal,
    company_name: deal.split(' ')[0],
    owner,
    owner_name: owner.name,
  })
  return {
    id,
    meeting_on: id === EARLIER_ID ? '2026-12-08' : '2026-12-15',
    state: 'ended',
    chair: SAM,
    came: PEOPLE,
    team: PEOPLE,
    can_run: true,
    ai_on: true,
    items: [
      item(NORTHWIND, 'Northwind fit-out', JO),
      item(HARBOURLINE, 'Harbourline refit', CHRIS),
    ],
    actions:
      id === EARLIER_ID
        ? [
            {
              id: 'ac000000-0000-4000-8000-000000000101',
              meeting_id: EARLIER_ID,
              project_id: NORTHWIND,
              deal_name: 'Northwind fit-out',
              what: 'Book the site visit',
              owner: JO,
              due_on: '2026-12-11',
              status: 'done',
              late: false,
            },
            {
              id: 'ac000000-0000-4000-8000-000000000102',
              meeting_id: EARLIER_ID,
              project_id: HARBOURLINE,
              deal_name: 'Harbourline refit',
              what: 'Call the MD',
              owner: CHRIS,
              due_on: '2026-12-10',
              status: 'open',
              late: true,
            },
          ]
        : [],
    version: 3,
  }
}

function previewOf(person) {
  const first = person.name.split(' ')[0]
  return {
    person,
    subject: 'Strategy meeting, Tue 15 Dec: your 1 action',
    preview: 'Your 1 action from the strategy meeting, then its summary.',
    text: [
      'Strategy meeting, Tue 15 Dec',
      `Hi ${first},`,
      "Here's what you agreed to do at the strategy meeting on Tue 15 Dec.",
      '- Send the revised test fit \u00b7 Northwind fit-out \u00b7 by Fri 18 Dec',
      'Summary of the meeting',
      SUMMARY_LINES.map((line) => `- ${line}`).join('\n'),
      'See every action in Contour HQ:\nhttps://hq.example.test/strategy-meeting/actions',
    ].join('\n\n'),
    html: '<p>Not shown</p>',
    problem: null,
  }
}

const plural = (count, one, many = `${one}s`) => `${count} ${count === 1 ? one : many}`
const joinAnd = (items) =>
  items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`

/** The server's words for a send: "Sent: 2 tasks, 1 change and a note on 2 deals in HubSpot, ...". */
function sentWords(keys) {
  const count = (prefix) => keys.filter((key) => key.startsWith(prefix)).length
  const tasks = count('task:')
  const changes = count('change:')
  const notes = count('note:')
  const emails = count('email:')
  const hubspot = [
    tasks ? plural(tasks, 'task') : null,
    changes ? plural(changes, 'change') : null,
    notes ? `a note on ${plural(notes, 'deal')}` : null,
  ].filter(Boolean)
  const parts = []
  if (hubspot.length > 0) parts.push(`${joinAnd(hubspot)} in HubSpot`)
  if (emails > 0) parts.push(`${plural(emails, 'email')} to the team`)
  return `Sent: ${parts.join(', and ')}.`
}

/** The parts of a multipart body: its text fields, and its file (name and bytes). */
function readForm(request) {
  const body = request.postDataBuffer() ?? Buffer.alloc(0)
  const type = request.headers()['content-type'] ?? ''
  const boundary = /boundary=(.+)$/.exec(type)?.[1] ?? ''
  const fields = {}
  let file = null
  if (!boundary) return { fields, file }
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
      if (filename !== undefined) file = { name: filename, bytes: value.length }
      else fields[name] = value.toString('utf8')
    }
    at = next
  }
  return { fields, file }
}

/**
 * The Strategy meeting's routes for Minutes, with the minutes in memory and every write kept, and
 * how many times the minutes were read. `emailed()` sends the summary from another screen.
 */
function strategy(start) {
  let minutes = start
  const writes = []
  let reads = 0
  const emailed = () => {
    minutes = {
      ...minutes,
      summary: { ...minutes.summary, can_go_back: false },
      summary_sent_at: NOW.toISOString(),
      sent_words: 'Sent to 3 people at 10:00 am',
    }
  }

  const answer = async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    const path = url.pathname.replace(/^\/api\/v1/, '')
    const method = request.method()
    const json = (body, status = 200) => route.fulfill({ status, json: body })

    if (path === '/auth/me') return json(ME)
    if (path === '/strategy-meeting/meetings' && method === 'GET') return json(LIST)
    const one = /^\/strategy-meeting\/meetings\/([^/]+)(\/.*)?$/.exec(path)
    if (one) {
      const [, id, rest = ''] = one
      if (method === 'GET' && rest === '' && [MEETING_ID, EARLIER_ID].includes(id)) {
        return json(meetingOf(id))
      }
      if (id === MEETING_ID) {
        if (method === 'GET' && rest === '/minutes') {
          reads += 1
          return json(minutes)
        }
        const email = /^\/emails\/([^/]+)$/.exec(rest)
        const person = email ? PEOPLE.find((each) => each.id === email[1]) : undefined
        if (method === 'GET' && person) return json(previewOf(person))
        if (method === 'POST' && rest === '/send') {
          const { keys } = request.postDataJSON()
          writes.push({ path: rest, keys, at: Date.now() })
          minutes = withStates(minutes, Object.fromEntries(keys.map((key) => [key, 'sent'])))
          const emails = keys.filter((key) => key.startsWith('email:')).length
          if (emails > 0) {
            minutes = {
              ...minutes,
              summary: { ...minutes.summary, can_go_back: false },
              summary_sent_at: NOW.toISOString(),
              sent_words: `Sent to ${plural(emails, 'person', 'people')} at 10:00 am`,
            }
          }
          return json({ words: sentWords(keys), sent: keys.length, failed: [], minutes })
        }
        if (method === 'PUT' && rest === '/summary') {
          const { text } = request.postDataJSON()
          writes.push({ path: rest, text })
          if (minutes.summary_sent_at) return json(SUMMARY_SENT, 409)
          // As the server keeps it: the summary's own points, then the ones added from the transcript.
          const own = text === null ? SUMMARY_LINES : text.split('\n')
          const added = minutes.summary.added.filter((point) => !own.includes(point))
          minutes = {
            ...minutes,
            summary: {
              ...minutes.summary,
              lines: [...own, ...added],
              by: text === null ? 'ai' : 'you',
              can_go_back: text !== null,
            },
          }
          return json(minutes)
        }
        if (method === 'POST' && rest === '/transcript') {
          const form = readForm(request)
          writes.push({ path: rest, form })
          await new Promise((done) => setTimeout(done, READ_MS))
          minutes = {
            ...minutes,
            findings: findingsOf(),
            transcript_source: form.fields.source ?? 'other',
            transcript_read_at: NOW.toISOString(),
            source_words: 'Live notes and Zoom transcript',
          }
          return json(minutes)
        }
        const finding = /^\/findings\/([^/]+)\/(add|undo|not-now)$/.exec(rest)
        if (method === 'POST' && finding) {
          writes.push({ path: rest, body: request.postDataJSON() })
          const state = { add: 'added', undo: 'new', 'not-now': 'not_now' }[finding[2]]
          const found = minutes.findings.find((each) => each.id === finding[1])
          const point = found?.recommend_kind === 'other' && finding[2] !== 'not-now'
          if (point && minutes.summary_sent_at && found.state !== 'not_now') {
            return json(SUMMARY_SENT, 409)
          }
          if (point && found.state !== 'not_now') {
            const added =
              state === 'added'
                ? [...minutes.summary.added, found.what]
                : minutes.summary.added.filter((each) => each !== found.what)
            const own = minutes.summary.lines.filter(
              (line) => !minutes.summary.added.includes(line),
            )
            minutes = {
              ...minutes,
              summary: { ...minutes.summary, lines: [...own, ...added], added },
            }
          }
          minutes = {
            ...minutes,
            findings: minutes.findings.map((each) =>
              each.id === finding[1] ? { ...each, state } : each,
            ),
          }
          return json(minutes)
        }
      }
    }
    unknown.add(`${method} ${path}`)
    return route.fulfill({
      status: 404,
      json: {
        title: 'Not found',
        status: 404,
        detail: 'Not in this check.',
        code: 'not_found',
        request_id: 'minutes-check',
      },
    })
  }
  return { answer, writes, emailed, reads: () => reads }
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
        if (rect.right > width + 1 || rect.left < -1)
          cut.push(`${named(element)} runs past the edge`)
        else if (clips && !truncates && element.scrollWidth > element.clientWidth + 1)
          cut.push(`${named(element)} is cut off`)
        const control = element.matches(
          'button, input:not([type=file]), select, textarea, [role=radio], [role=checkbox], [role=combobox], [role=tab], a[data-slot=button]',
        )
        if (taps && control) {
          // A tick box is small to look at, with a 44px place to tap around it (its ::after).
          const room = element.getBoundingClientRect()
          const tick = element.matches('[role=checkbox]')
          const reach = tick
            ? parseFloat(getComputedStyle(element, '::after').height) || room.height
            : room.height
          if (reach < tap - 0.5 || (!tick && room.width < tap - 0.5)) {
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
      `${at}: every control is at least ${TAP}px to tap ${fit.small.slice(0, 5).join('; ')}`,
    )
  }
}

/** True when the page's own background is dark. */
function isDark(page) {
  return page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 1
    canvas.height = 1
    const context = canvas.getContext('2d')
    context.fillStyle = getComputedStyle(document.body).backgroundColor
    context.fillRect(0, 0, 1, 1)
    const [red, green, blue] = context.getImageData(0, 0, 1, 1).data
    return (red * 299 + green * 587 + blue * 114) / 1000 < 90
  })
}

/** The box of each part of the page that has a place: by its `data-slot`. */
function places(page) {
  return page.evaluate(() => {
    const box = (selector) => {
      const element = document.querySelector(selector)
      if (!element) return null
      const rect = element.getBoundingClientRect()
      return { x: rect.x, y: rect.y + window.scrollY, width: rect.width, height: rect.height }
    }
    return {
      goesOut: box('[data-slot="goes-out"]'),
      summary: box('[data-slot="minutes-summary"]'),
      found: box('[data-slot="minutes-invite"], [data-slot="minutes-found"]'),
      tiles: [...document.querySelectorAll('[data-tile]')].map((tile) => {
        const rect = tile.getBoundingClientRect()
        return { name: tile.getAttribute('data-tile'), top: rect.top, width: rect.width }
      }),
    }
  })
}

/**
 * A screenshot, of the whole page (`whole`) or of the screen. Playwright's full-page screenshot
 * shrinks the window to 1px for a moment, which turns the page into its phone layout and back (and
 * closes what was open): the window is made as tall as the page instead, from the top.
 */
async function shot(page, name, whole = true) {
  if (!SHOTS) return
  mkdirSync(SHOTS, { recursive: true })
  const size = page.viewportSize()
  if (whole && size) {
    await page.evaluate(() => {
      window.scrollTo(0, 0)
    })
    const height = await page.evaluate(() => document.documentElement.scrollHeight)
    await page.setViewportSize({ width: size.width, height: Math.max(size.height, height) })
    await page.waitForTimeout(300)
  }
  await page.screenshot({ path: join(SHOTS, `${name}.png`) })
  if (whole && size) {
    await page.setViewportSize(size)
    await page.waitForTimeout(200)
  }
}

/** Is the focus on what `selector` finds (with these words, when given)? */
function focusIs(page, selector, words) {
  return page.evaluate(
    ({ selector, words }) => {
      const element = document.activeElement
      if (!element?.matches(selector)) return false
      return !words || (element.textContent ?? '').includes(words)
    },
    { selector, words },
  )
}

/** Tab until the focus is on `selector` (with these words, when given), or give up. */
async function tabTo(page, selector, words, most = 160) {
  for (let presses = 0; presses < most; presses += 1) {
    await page.keyboard.press('Tab')
    if (await focusIs(page, selector, words)) return true
  }
  return false
}

/** Minutes at a size, for Sam, in light or dark, on this stand-in. */
async function openMinutes(browser, size, dark, service) {
  const mobile = size.width < 640
  const page = await browser.newPage({
    ...MELBOURNE,
    viewport: size,
    colorScheme: dark ? 'dark' : 'light',
    isMobile: mobile,
    hasTouch: mobile,
  })
  if (dark) {
    await page.addInitScript(() => {
      window.localStorage.setItem('lead-finder-theme', 'dark')
    })
  }
  await page.clock.setFixedTime(NOW)
  await page.route('**/api/v1/**', service.answer)
  await page.goto(`${base}${PAGE}`)
  await page.locator('[data-slot="goes-out"]').waitFor({ timeout: 60_000 })
  // The splash plays as the website opens (`src/pwa/splash/`), then lifts away, about 2.4s in.
  await page.locator('#splash').waitFor({ state: 'detached', timeout: 15_000 })
  await page.evaluate(() => document.fonts.ready)
  // The motion kit's first frames, then nothing moves.
  await page.waitForTimeout(500)
  return page
}

/** Opens "What goes out" on a phone, then every group's list. */
async function openEverything(page, mobile) {
  const press = (locator) => (mobile ? locator.tap() : locator.click())
  const fold = page.locator('[data-slot="goes-out"] h2 button[aria-expanded="false"]')
  if ((await fold.count()) > 0) await press(fold)
  for (let group = 0; group < 4; group += 1) {
    const show = page.getByRole('button', { name: /^Show the / }).first()
    if ((await show.count()) === 0) break
    await press(show)
  }
  await page.waitForTimeout(600)
}

// --- The checks ----------------------------------------------------------------------------------

/** The page's shape at this size. */
async function shapeChecks(page, at, size) {
  const where = await places(page)
  const { goesOut, summary, found, tiles } = where
  check(
    goesOut && summary && found,
    `${at}: what goes out, the summary and the transcript's card show`,
  )
  if (!goesOut || !summary || !found) return
  const tileRows = [...new Set(tiles.map((tile) => Math.round(tile.top)))].length
  // The tab's rule (`kit/tile-row.tsx`): two across under a 768px box, with the first tile, and a
  // last one on its own, the whole width.
  const [first, second, third, fourth] = tiles
  const twoAcross =
    tiles.length === 4 &&
    tileRows === 3 &&
    near(second.top, third.top) &&
    near(second.width, third.width) &&
    near(first.width, fourth.width) &&
    first.width > second.width * 1.8
  if (size.width < 640) {
    check(
      summary.y < goesOut.y && goesOut.y < found.y,
      `${at}: the Summary first, then what goes out, then the transcript's card`,
    )
    check(
      (await page.locator('[data-slot="goes-out"] h2 button[aria-expanded="false"]').count()) === 1,
      `${at}: what goes out is folded`,
    )
    check(twoAcross, `${at}: the tiles two across, the first and the last the whole width`)
    const bar = page.locator('[data-slot="minutes-send-bar"]')
    const barBox = await bar.boundingBox()
    check(
      barBox !== null && near(barBox.y + barBox.height, size.height, 1),
      `${at}: the main button is pinned at the bottom of the screen`,
    )
    check(
      ((await bar.locator('[data-send="all"]').textContent()) ?? '').includes(
        'Send to HubSpot and the team',
      ),
      `${at}: the pinned button says "Send to HubSpot and the team"`,
    )
    const solid = await bar.evaluate((element) => {
      const style = getComputedStyle(element)
      const alpha = /rgba?\(([^)]+)\)/.exec(style.backgroundColor)?.[1].split(/[ ,/]+/)[3]
      return (
        (style.backdropFilter === 'none' || style.backdropFilter === '') && (alpha ?? '1') === '1'
      )
    })
    check(solid, `${at}: the pinned bar is solid, not glass (choice 32)`)
    check(
      (await page.locator('[data-slot="page-header"] [data-send="all"]').count()) === 0,
      `${at}: the main button isn't in the header too`,
    )
    // The page ends above the bar: the last card clears it once scrolled to the end.
    await page.evaluate(() => {
      window.scrollTo(0, document.documentElement.scrollHeight)
    })
    await page.waitForTimeout(200)
    const last = await page
      .locator('[data-slot="minutes-invite"], [data-slot="minutes-found"]')
      .boundingBox()
    const barNow = await bar.boundingBox()
    check(
      last !== null && barNow !== null && last.y + last.height <= barNow.y + 1,
      `${at}: the page ends above the pinned bar`,
    )
    await page.evaluate(() => {
      window.scrollTo(0, 0)
    })
  } else if (size.width < 1024) {
    check(
      near(goesOut.x, summary.x) && near(goesOut.width, summary.width),
      `${at}: one column (what goes out and the summary share its width)`,
    )
    check(twoAcross, `${at}: the tiles two across, the first and the last the whole width`)
    check(
      (await page.locator('[data-slot="page-header"] [data-send="all"]').count()) === 1,
      `${at}: the main button is in the header`,
    )
  } else {
    check(
      summary.x > goesOut.x + goesOut.width && near(found.y, goesOut.y),
      `${at}: two columns, what goes out on the left`,
    )
    check(tileRows === 1, `${at}: the four tiles in one row`)
    check(
      (await page.locator('[data-slot="page-header"] [data-send="all"]').count()) === 1,
      `${at}: the main button is in the header`,
    )
  }
}

/** Each size and theme, as the meeting just ended, then with everything open. */
async function sizeChecks(browser) {
  for (const theme of THEMES) {
    for (const size of SIZES) {
      const dark = theme === 'dark'
      const mobile = size.width < 640
      const at = `${size.width}px, ${theme}`
      const service = strategy(minutesOf())
      const page = await openMinutes(browser, size, dark, service)
      check((await isDark(page)) === dark, `${at}: the page is ${theme}`)
      report(at, await measure(page, '#page', mobile), mobile)
      await shapeChecks(page, at, size)
      await shot(page, `minutes-${size.width}-${theme}`)
      await openEverything(page, mobile)
      report(`${at}, every group open`, await measure(page, '#page', mobile), mobile)
      await shot(page, `minutes-${size.width}-${theme}-open`)
      check(service.writes.length === 0, `${at}: looking sends nothing`)
      await page.close()
    }
  }
}

/** After a transcript, an edited summary sent, and a send with one part failed. */
async function afterChecks(browser) {
  for (const theme of THEMES) {
    for (const size of SIZES) {
      const dark = theme === 'dark'
      const mobile = size.width < 640
      const at = `${size.width}px, ${theme}, after a send with a failed part`
      const page = await openMinutes(browser, size, dark, strategy(afterMinutes()))
      await page.locator('[data-slot="minutes-found"]').waitFor()
      // Before any click on a group: the one with the part that didn't go is open, and says so.
      const fold = page.locator('[data-slot="goes-out"] h2 button[aria-expanded="false"]')
      if ((await fold.count()) > 0) await (mobile ? fold.tap() : fold.click())
      const tasks = page.locator('[data-group="tasks"]')
      const tasksLine = (await tasks.locator('p').first().textContent()) ?? ''
      check(
        (await tasks
          .getByRole('button', { name: 'Hide the 2 tasks' })
          .getAttribute('aria-expanded')) === 'true' && tasksLine.includes("1 didn't go"),
        `${at}: the group with the part that didn't go is open with no click, and its line counts it ("${tasksLine}")`,
      )
      await openEverything(page, mobile)
      report(at, await measure(page, '#page', mobile), mobile)
      const failed = page.locator(`[data-part="${TASK_TWO}"]`)
      check(
        ((await failed.textContent()) ?? '').includes("Didn't go.") &&
          (await failed
            .getByRole('button', { name: 'Try again: Send the second layout option' })
            .isVisible()),
        `${at}: the failed part says why, with its Try again`,
      )
      check(
        ((await page.locator('[data-slot="summary-goes-to"]').textContent()) ?? '').includes(
          'Sent to 3 people at 10:02 am',
        ),
        `${at}: the summary says who it went to, and when`,
      )
      const summary = page.locator('[data-slot="minutes-summary"]')
      const added = summary.locator('[data-slot="summary-added"]')
      check(
        (await added.getByRole('heading', { name: 'Added from the transcript' }).isVisible()) &&
          (await added.getByText(ADDED_POINT).isVisible()) &&
          (await summary.getByText(ADDED_POINT).count()) === 1,
        `${at}: the point added from the transcript shows apart, once`,
      )
      check(
        ((await page.locator(`[data-part="${TASK_ONE}"]`).textContent()) ?? '').includes(
          'Already done: its HubSpot task was made, then ticked done.',
        ),
        `${at}: the task ticked done already says it was made, then ticked done`,
      )
      const late = page.locator(`[data-finding="${LATE_POINT.id}"]`)
      check(
        ((await late.textContent()) ?? '').includes("so this can't join it now.") &&
          (await late.getByRole('button', { name: 'Add to the minutes' }).count()) === 0,
        `${at}: a summary point found too late says so, with no Add`,
      )
      await shot(page, `minutes-${size.width}-${theme}-after`)
      await page.close()
    }
  }
}

/** The send and the upload, by keyboard only, on a laptop. */
async function keyboardChecks(browser) {
  const at = 'by keyboard, at 1440px'
  const service = strategy(minutesOf())
  const page = await openMinutes(browser, LAPTOP, false, service)
  // The file chooser is caught from the start: turned on only at the key press, it can lose the
  // race to the chooser on a busy laptop, and the chooser then closes unseen.
  const choosers = []
  page.on('filechooser', (chooser) => {
    choosers.push(chooser)
  })
  const sends = () => service.writes.filter((write) => write.path === '/send')
  const holding = page.locator('[data-slot="hold-undo"]')
  const tilesTop = () =>
    page.locator('[data-slot="tile-row"]').evaluate((row) => row.getBoundingClientRect().top)
  // The picked tab's sliding line, against its tab, at once: no lag after the page above moves.
  const lineUnderTab = () =>
    page.evaluate(() => {
      const line = document.querySelector('[data-slot="tab-indicator"]')
      const tab = line?.closest('[role="tab"]')
      if (!line || !tab) return false
      return (
        Math.abs(line.getBoundingClientRect().bottom - tab.getBoundingClientRect().bottom) <= 1.5
      )
    })

  check(
    await tabTo(page, 'button', 'Upload a transcript'),
    `${at}: Tab reaches "Upload a transcript"`,
  )
  check(await tabTo(page, '[data-send="all"]', null, 5), `${at}: then the main button`)

  // Enter holds, and Undo stops it.
  const tilesBefore = await tilesTop()
  await page.keyboard.press('Enter')
  await holding.waitFor({ timeout: 3000 })
  check(
    await focusIs(page, '[data-slot="hold-undo"]'),
    `${at}: Enter holds, and the focus is on Undo`,
  )
  check(near(await tilesTop(), tilesBefore), `${at}: the hold moves nothing under the header`)
  check(await lineUnderTab(), `${at}: the tab's line stays under its tab during the hold`)
  check(
    ((await page.locator('[data-slot="minutes-hold"]').textContent()) ?? '').includes(
      'Sending in 5 s.',
    ),
    `${at}: the hold counts down beside Undo`,
  )
  await shot(page, 'minutes-keyboard-hold', false)
  await page.waitForTimeout(600)
  await page.keyboard.press('Enter')
  await holding.waitFor({ state: 'detached', timeout: 3000 })
  check(
    await focusIs(page, '[data-send="all"]'),
    `${at}: Undo stops it, and the focus is back on the main button`,
  )

  // Esc stops it too.
  await page.keyboard.press('Enter')
  await holding.waitFor({ timeout: 3000 })
  await page.keyboard.press('Escape')
  await holding.waitFor({ state: 'detached', timeout: 3000 })
  check(
    await focusIs(page, '[data-send="all"]'),
    `${at}: Esc stops it too, and gives the focus back`,
  )
  await page.waitForTimeout(HOLD_MS + 600)
  check(sends().length === 0, `${at}: after Undo and Esc, nothing was sent, even 5 seconds on`)

  // A double Enter sends once, after the hold, with every part.
  const started = Date.now()
  await page.keyboard.press('Enter')
  await page.waitForTimeout(100)
  await page.keyboard.press('Enter')
  check(await holding.isVisible(), `${at}: a second Enter at once doesn't undo it`)
  await page
    .locator('[data-slot="minutes-sent"]', { hasText: 'Sent:' })
    .waitFor({ timeout: HOLD_MS + 10_000 })
  check(
    await lineUnderTab(),
    `${at}: as the send's words push the page down, the tab's line moves with its tab`,
  )
  await page.waitForTimeout(300)
  const sent = sends()
  check(sent.length === 1, `${at}: a double Enter sends once (${sent.length})`)
  check(
    (sent[0]?.at ?? 0) - started >= HOLD_MS - 200,
    `${at}: it went after the hold (${(sent[0]?.at ?? 0) - started} ms)`,
  )
  check(
    JSON.stringify([...(sent[0]?.keys ?? [])].sort()) === JSON.stringify([...ALL_KEYS].sort()),
    `${at}: every part went`,
  )
  check(
    await focusIs(page, '[data-slot="minutes-sent"]', sentWords(ALL_KEYS)),
    `${at}: what went is said, and the focus is there`,
  )
  check(
    ((await page.locator('[data-tile="ready"]').textContent()) ?? '').includes('All sent'),
    `${at}: the tile says all sent`,
  )
  const goesOutText = (await page.locator('[data-slot="goes-out"]').textContent()) ?? ''
  check(
    !goesOutText.includes('Untick anything') && !goesOutText.includes('Nothing is ticked'),
    `${at}: once all went, What goes out no longer reads as if nothing went`,
  )
  await shot(page, 'minutes-keyboard-sent')

  // The upload, from the invite beside the summary.
  check(
    await tabTo(page, '[data-slot="minutes-invite"] button', 'Upload a transcript'),
    `${at}: Tab reaches the invite's "Upload a transcript"`,
  )
  await page.keyboard.press('Enter')
  // Its name follows its step, so it is found by its role alone.
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('heading', { name: 'Upload a transcript' }).waitFor()
  await page.waitForTimeout(300)
  check(
    await tabTo(page, '[role=radio][aria-checked="true"]', 'Microsoft Teams', 10),
    `${at}: Tab reaches where it is from, on Microsoft Teams`,
  )
  await page.keyboard.press('ArrowRight')
  check(
    await focusIs(page, '[role=radio][aria-checked="true"]', 'Zoom'),
    `${at}: the arrow picks Zoom`,
  )
  check(
    ((await dialog.textContent()) ?? '').includes('In Zoom, open Recordings'),
    `${at}: and says how to get Zoom's file`,
  )
  check(await tabTo(page, 'button', 'Choose a file', 10), `${at}: Tab reaches "Choose a file"`)
  await page.keyboard.press('Enter')
  for (let waited = 0; choosers.length === 0 && waited < 15_000; waited += 100) {
    await page.waitForTimeout(100)
  }
  const chooser = choosers.shift()
  check(chooser !== undefined, `${at}: Enter on "Choose a file" opens the file chooser`)
  if (!chooser) throw new Error('No file chooser: the upload by keyboard stops here.')
  await chooser.setFiles({
    name: 'strategy-meeting.vtt',
    mimeType: 'text/vtt',
    buffer: Buffer.from(
      'WEBVTT\n\n00:24:00.000 --> 00:24:06.000\n<v Sam Sample>The second layout is what matters now.\n',
    ),
  })
  await dialog.locator('[data-slot="transcript-file"]').waitFor()
  check(await tabTo(page, 'button', 'Read it with AI', 12), `${at}: Tab reaches "Read it with AI"`)
  await shot(page, 'minutes-keyboard-upload', false)
  await page.keyboard.press('Enter')
  await dialog.locator('[data-slot="ai-working"]').waitFor({ timeout: 3000 })
  check(
    ((await dialog.textContent()) ?? '').includes('About a minute for an hour of talk.'),
    `${at}: AI is at work, and says how long it takes`,
  )
  await dialog.getByRole('heading', { name: 'What AI found' }).waitFor({ timeout: 10_000 })
  const read = service.writes.find((write) => write.path === '/transcript')
  check(
    read?.form.fields.source === 'zoom' && read.form.file?.name === 'strategy-meeting.vtt',
    `${at}: the file went, from Zoom`,
  )
  check(
    await tabTo(page, '[role=dialog] button', 'Add to the minutes', 12),
    `${at}: Tab reaches "Add to the minutes"`,
  )
  await page.keyboard.press('Enter')
  await dialog.getByText('Added to the minutes').first().waitFor({ timeout: 5000 })
  await page.waitForTimeout(200)
  check(
    await focusIs(page, '[role=dialog] button', 'Undo'),
    `${at}: once added, the focus is on its Undo`,
  )
  await shot(page, 'minutes-keyboard-found', false)
  check(await tabTo(page, '[role=dialog] button', 'Done', 30), `${at}: Tab reaches Done`)
  await page.keyboard.press('Enter')
  await dialog.waitFor({ state: 'detached', timeout: 5000 })
  await page.waitForTimeout(300)
  check(
    await focusIs(page, '[data-slot="page-header"] button', 'Upload a transcript'),
    `${at}: Done gives the focus to the header's "Upload a transcript" (the invite is gone)`,
  )
  check(
    (await page.getByRole('heading', { name: 'AI recommends' }).count()) === 1,
    `${at}: the page shows what AI found`,
  )
  await page.close()
}

/** On a phone, by touch: the pinned send, and each pop-up fits. */
async function touchChecks(browser) {
  const at = 'on a phone, by touch'
  const service = strategy(minutesOf())
  const page = await openMinutes(browser, PHONE, false, service)
  const bar = page.locator('[data-slot="minutes-send-bar"]')

  await bar.locator('[data-send="all"]').tap()
  const undo = bar.locator('[data-slot="hold-undo"]')
  await undo.waitFor({ timeout: 3000 })
  check(
    ((await bar.textContent()) ?? '').includes('Nothing has been sent yet.'),
    `${at}: the pinned bar's hold says nothing has been sent yet`,
  )
  report(`${at}, the hold in the pinned bar`, await measure(page, '#page', true), true)
  await shot(page, 'minutes-phone-hold', false)
  await page.waitForTimeout(600)
  await undo.tap()
  await bar.locator('[data-send="all"]').waitFor({ timeout: 3000 })
  check(
    service.writes.every((write) => write.path !== '/send'),
    `${at}: Undo in the pinned bar stops the send`,
  )

  // The summary's Edit.
  await page.locator('[data-slot="minutes-summary"]').getByRole('button', { name: 'Edit' }).tap()
  const edit = page.getByRole('dialog', { name: 'Edit the summary' })
  await edit.waitFor()
  await page.waitForTimeout(400)
  report(`${at}, Edit the summary`, await measure(page, '[role=dialog]', true), true)
  await shot(page, 'minutes-phone-edit', false)
  await edit.getByRole('button', { name: 'Cancel' }).tap()
  await edit.waitFor({ state: 'detached' })

  // An email's Preview.
  await page.locator('[data-slot="summary-goes-to"]').getByRole('button', { name: 'Preview' }).tap()
  const preview = page.getByRole('dialog', { name: /^Strategy meeting, Tue 15 Dec/ })
  await preview.waitFor()
  await preview.getByText('Summary of the meeting').waitFor()
  await page.waitForTimeout(400)
  report(`${at}, an email's Preview`, await measure(page, '[role=dialog]', true), true)
  await shot(page, 'minutes-phone-preview', false)
  await preview.getByRole('button', { name: 'Close' }).tap()
  await preview.waitFor({ state: 'detached' })

  // The upload's steps.
  await page
    .locator('[data-slot="page-header"]')
    .getByRole('button', { name: 'Upload a transcript' })
    .tap()
  const upload = page.getByRole('dialog')
  await upload.getByRole('heading', { name: 'Upload a transcript' }).waitFor()
  await page.waitForTimeout(400)
  report(`${at}, the upload's first step`, await measure(page, '[role=dialog]', true), true)
  await shot(page, 'minutes-phone-upload', false)
  await upload.getByRole('radio', { name: 'Zoom' }).tap()
  // The hidden input behind "Choose a file" (a screen reader hears only the button).
  await upload.locator('input[type=file]').setInputFiles({
    name: 'strategy-meeting.vtt',
    mimeType: 'text/vtt',
    buffer: Buffer.from('WEBVTT\n\n00:24:00.000 --> 00:24:06.000\n<v Sam Sample>Hello.\n'),
  })
  await upload.locator('[data-slot="transcript-file"]').waitFor()
  report(`${at}, the upload with its file`, await measure(page, '[role=dialog]', true), true)
  await upload.getByRole('button', { name: 'Read it with AI' }).tap()
  await upload.locator('[data-slot="ai-working"]').waitFor({ timeout: 3000 })
  report(`${at}, while AI reads`, await measure(page, '[role=dialog]', true), true)
  await upload.getByRole('heading', { name: 'What AI found' }).waitFor({ timeout: 10_000 })
  await page.waitForTimeout(400)
  report(`${at}, what AI found`, await measure(page, '[role=dialog]', true), true)
  await shot(page, 'minutes-phone-found', false)
  await upload.getByRole('button', { name: 'Done' }).tap()
  await upload.waitFor({ state: 'detached' })
  await page.close()
}

/** Edit holds only the summary's own points; emailed meanwhile, Save says so and goes. */
async function lateChecks(browser) {
  // On a phone: Edit, with its note on the points added from the transcript, fits.
  {
    const at = 'on a phone, Edit with points added from the transcript'
    const page = await openMinutes(browser, PHONE, false, strategy(addedMinutes()))
    await page.locator('[data-slot="minutes-summary"]').getByRole('button', { name: 'Edit' }).tap()
    const edit = page.getByRole('dialog', { name: 'Edit the summary' })
    await edit.waitFor()
    await page.waitForTimeout(400)
    report(at, await measure(page, '[role=dialog]', true), true)
    check(
      (await edit.getByLabel('One point per line').inputValue()) === SUMMARY_LINES.join('\n'),
      `${at}: the box holds only the summary's own points`,
    )
    check(
      ((await edit.textContent()) ?? '').includes(
        'Points added from the transcript stay in the summary',
      ),
      `${at}: a note says the added points stay`,
    )
    await shot(page, 'minutes-phone-edit-added', false)
    await edit.getByRole('button', { name: 'Cancel' }).tap()
    await edit.waitFor({ state: 'detached' })
    await page.close()
  }

  const at = 'an edit too late, by keyboard, at 1440px'
  const service = strategy(addedMinutes())
  const page = await openMinutes(browser, LAPTOP, false, service)
  const card = page.locator('[data-slot="minutes-summary"]')
  check(
    await tabTo(page, '[data-slot="minutes-summary"] button', 'Edit'),
    `${at}: Tab reaches Edit`,
  )
  await page.keyboard.press('Enter')
  const edit = page.getByRole('dialog', { name: 'Edit the summary' })
  await edit.waitFor()
  // Emailed from another screen while Edit is open.
  service.emailed()
  const before = service.reads()
  await edit.getByLabel('One point per line').focus()
  await page.keyboard.press('Control+End')
  await page.keyboard.type(' Before Christmas.')
  check(
    await tabTo(page, '[role=dialog] button[type=submit]', 'Save changes', 6),
    `${at}: Tab reaches Save`,
  )
  await page.keyboard.press('Enter')
  await edit.getByRole('alert').waitFor({ timeout: 5000 })
  check(
    ((await edit.getByRole('alert').textContent()) ?? '').includes(SUMMARY_SENT.detail),
    `${at}: Save says why, in the server's words`,
  )
  await edit
    .getByRole('button', { name: 'Save changes' })
    .waitFor({ state: 'detached', timeout: 5000 })
  check(service.reads() > before, `${at}: the minutes are read again`)
  check(
    await focusIs(page, '[role=dialog] button', 'Cancel'),
    `${at}: Save went, and Cancel has the focus`,
  )
  check(
    (await edit.getByLabel('One point per line').inputValue()).endsWith(' Before Christmas.'),
    `${at}: what was typed stays`,
  )
  report(at, await measure(page, '[role=dialog]', false), false)
  await shot(page, 'minutes-edit-too-late', false)
  await page.keyboard.press('Escape')
  await edit.waitFor({ state: 'detached' })
  await page.waitForTimeout(300)
  check(
    await focusIs(page, '[data-slot="minutes-summary"] h2', 'Summary'),
    `${at}: Esc gives the focus to the card's title`,
  )
  check(
    (await card.getByRole('button', { name: 'Edit' }).count()) === 0 &&
      ((await card.textContent()) ?? '').includes('Sent to 3 people at 10:00 am'),
    `${at}: Edit is gone, and the card says it went`,
  )
  await page.close()
}

const browser = await chromium.launch()
try {
  await sizeChecks(browser)
  await afterChecks(browser)
  await keyboardChecks(browser)
  await touchChecks(browser)
  await lateChecks(browser)
} finally {
  await browser.close()
  await server.close()
}

if (unknown.size > 0) console.log(`\nAnswered "Not found": ${[...unknown].join(', ')}`)
if (failures.length > 0) {
  console.log(`\n${failures.length} check(s) failed.`)
  process.exitCode = 1
} else {
  console.log('\nAll checks passed.')
}
