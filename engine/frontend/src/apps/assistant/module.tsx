/**
 * The Assistant as a module of the website (PLAN-V22 T2-1, from Levi's 18 Nov meeting and
 * Al-khair's answers of 19 Nov): the rep's daily work in one tab. Its pages are Today
 * (`/assistant`), Tasks (`/assistant/tasks`, PLAN-V33 T3-4), Meetings (`/assistant/meetings`, a
 * pre-read at `/assistant/meetings/{form_id}`), Call logs (`/assistant/call-logs`) and Weekly
 * report (`/assistant/weekly-report`, PLAN-V35 T5-2, behind the Call logs tick). The router,
 * the sidebar, the command menu and Home read it from src/modules.ts, where it comes after
 * Companies and before the Lead Finder (choice 1).
 *
 * - **Where the code lives:** Today here, and later the voice. Meetings and Call logs keep their
 *   code in `apps/companies/` (choice 3: they share parts with call prep and the company record),
 *   and the API keeps its `/api/v1/companies/...` paths. This file holds what sat in the Companies
 *   module until PLAN-V22: their menu entries and addresses, their late prefetches, the Ctrl+K
 *   entries, the account menu's row and the frame's part (`links.tsx`, through `parts.ts`).
 * - **Who sees it:** anyone with the Call logs or the Meetings tick (choice 4). Today and Tasks
 *   need either, Meetings its own tick and Call logs its own. The ticks keep their names
 *   (`companies.*`), so the backend's project is still `companies`. Call logs alone gives the
 *   Assistant with Today, Tasks and Call logs, and no Companies. Companies alone gives no
 *   Assistant.
 * - **The switches:** Meetings and Call logs stay in the menu while call notes or pre-meeting forms
 *   are off (each page says so), so the menu never changes shape once it has loaded. Ctrl+K's
 *   entries follow the switches (`links.tsx`).
 * - **The old addresses** under `/companies/...` send you on with their query (`old-addresses.ts`).
 *   Ctrl+K still finds the pages by their old words: "activity", "relationships" (the menu group
 *   Meetings and Call logs sat in), "call logs" and "meetings".
 * - **The first visit:** this file, the addresses, the old addresses' route and the V key's small
 *   listener (`voice/key.tsx`, PLAN-V22 T3-1) are in it. The pages, their prefetches, the parts
 *   around the app and the voice bar itself load late.
 */
import {
  CalendarCheck,
  ClipboardList,
  FilePenLine,
  Headset,
  ListTodo,
  PhoneLog,
} from 'lucide-react'
import type { PrefetchArgs, RouteHandle } from '@/shell/crumbs'
import { lateSummary } from '@/shell/late-summary'
import type { AppModule, NavItem } from '@/shell/nav'
import { page } from '@/shell/page-route'
import { AssistantFrame } from './frame'
import { todayItemsQueryOptions } from '@/api/hooks/today-items'
import { NeedsYouOpen, NeedsYouOpenPhone, NeedsYouPhone, NeedsYouToday } from './needs-you'
import { MovedAddress } from './old-route'
import { AssistantPages } from './tabs'
import {
  AssistantAccountItems,
  AssistantCommands,
  AssistantHomeCard,
  CallNotesOn,
  LogCallIcon,
  SpeakButton,
  SpeakIcon,
  ToConfirmCount,
} from './parts'
import {
  CALL_LOGS_PATH,
  LOG_A_CALL_HREF,
  MEETINGS_PATH,
  TASKS_PATH,
  TODAY_PATH,
  WEEKLY_REPORT_PATH,
} from './paths'
import { openVoiceBar } from './voice/store'
import {
  ASSISTANT_KEYWORDS,
  ASSISTANT_NAME,
  LOG_A_CALL,
  SPEAK,
  TASKS,
  TASKS_PURPOSE,
  TODAY,
  TODAY_PURPOSE,
  WEEKLY_REPORT,
  WEEKLY_REPORT_PURPOSE,
} from './words'

type Prefetch = (args: PrefetchArgs) => void

/**
 * A page's prefetch whose query options load with it, in a small file of its own: this module is
 * in the first visit, and the call notes and meetings hooks are not (PLAN-V17 T3-5's rule).
 */
function late(load: () => Promise<Prefetch>): Prefetch {
  return (args) => {
    void load()
      .then((start) => {
        start(args)
      })
      .catch(() => undefined)
  }
}

const prefetchMeetings = late(
  async () => (await import('@/apps/companies/meetings/prefetch')).prefetchMeetings,
)
const prefetchPreRead = late(
  async () => (await import('@/apps/companies/meetings/prefetch')).prefetchPreRead,
)
const prefetchCallLogs = late(
  async () => (await import('@/apps/companies/call-logs/prefetch')).prefetchCallLogs,
)
const prefetchWeeklyReport = late(
  async () => (await import('./weekly/prefetch')).prefetchWeeklyReport,
)

/**
 * Its pages, in the menu's order: the menu, Home, Ctrl+K and, on a phone, the tabs over the pages
 * (PLAN-V33 T4-5) read them.
 */
const PAGES: readonly NavItem[] = [
  {
    to: TODAY_PATH,
    label: TODAY,
    icon: ListTodo,
    features: ['companies.call_logs', 'companies.meetings'],
    // Not "deals": Today shows deal steps, and "deals" is the Deals tab's (PLAN-V33 T4-5).
    keywords: ['tasks', 'to do', 'daily', ...ASSISTANT_KEYWORDS],
    purpose: TODAY_PURPOSE,
    // Its address holds the others: on Tasks, Meetings, Call logs or Weekly report, Today isn't
    // the page you are on.
    notActiveOn: [TASKS_PATH, MEETINGS_PATH, CALL_LOGS_PATH, WEEKLY_REPORT_PATH],
  },
  {
    // All my open tasks of any date (PLAN-V33 T3-4, choice 15), between Today and Meetings,
    // with Today's ticks. A clipboard with its list: tasks to work through (TBC at the look).
    to: TASKS_PATH,
    label: TASKS,
    icon: ClipboardList,
    features: ['companies.call_logs', 'companies.meetings'],
    keywords: [
      'tasks',
      'to do',
      'to-do',
      'overdue',
      'due',
      'done',
      'hubspot',
      ...ASSISTANT_KEYWORDS,
    ],
    purpose: TASKS_PURPOSE,
  },
  {
    to: MEETINGS_PATH,
    label: 'Meetings',
    icon: CalendarCheck,
    features: ['companies.meetings'],
    keywords: [
      'pre-read',
      'pre-meeting form',
      'client meeting',
      'teams',
      'in person',
      ...ASSISTANT_KEYWORDS,
    ],
    purpose: 'Draft the pre-read for each client meeting, then send it to the team.',
  },
  {
    to: CALL_LOGS_PATH,
    label: 'Call logs',
    icon: PhoneLog,
    features: ['companies.call_logs'],
    // "activity" is its old name (PLAN-V18 T3-2), so old habits still find it.
    keywords: [
      'activity',
      'call notes',
      'log a call',
      'confirm',
      'history',
      'send',
      'hubspot',
      ...ASSISTANT_KEYWORDS,
    ],
    purpose: 'Check the calls you logged, send them to HubSpot, and look back at old ones.',
    count: ToConfirmCount,
  },
  {
    // The weekly report (PLAN-V35 T5-2, choice 33), last: once a week, not every day. It follows
    // the Call logs tick, as its routes do. A page with a pen: a report you write (TBC).
    to: WEEKLY_REPORT_PATH,
    label: WEEKLY_REPORT,
    icon: FilePenLine,
    features: ['companies.call_logs'],
    keywords: ['weekly report', 'my week', 'wins', 'friday', 'draft', ...ASSISTANT_KEYWORDS],
    purpose: WEEKLY_REPORT_PURPOSE,
  },
]

/** The ticks are still Companies' (choice 4), so the backend's project is too. */
const APP = 'companies'

export const ASSISTANT: AppModule = {
  id: 'assistant',
  app: APP,
  name: ASSISTANT_NAME,
  // A headset: the rep's own kit for calls and, from Part 3, the voice (TBC at Al-khair's look).
  icon: Headset,
  // Its pages have carried Heath since PLAN-V17. A colour of its own would be a new rule (TBC).
  tone: 'companies',
  // Its pages' first reads are cheap, so while someone is on one, the code and first reads of the
  // others are fetched quietly (Improvements 1, #10): a switch between them finds both.
  warm: true,
  description:
    'Your work for the day: tasks and meetings, the pre-read for each client meeting, and the calls you logged.',
  // Today's counts and "Press V to speak" (PLAN-V22 T2-3, choice 5). It comes late, after the other
  // cards, where "Upcoming meetings" was, and its code loads late too.
  homeCards: [{ id: 'assistant', component: AssistantHomeCard, late: true }],
  // The top 3 of Today, first on Home (PLAN-V31 T3-2, choice 25): its frame is here, its rows load
  // late. Today's answer starts while Home's code downloads, from a small file of its own.
  homeToday: NeedsYouToday,
  // On the phone Home, the same list as a big number with a sheet (PLAN-V33 T5-2, choices 31 and
  // 32): its frame is here, its number and sheet load late.
  phoneToday: NeedsYouPhone,
  // For someone who can't open Today (PLAN-V35 T1-4, choice 7): what their other projects add to
  // it, from a route open to anyone signed in. Nothing shows, and no room is taken, with no item.
  homeTodayOpen: NeedsYouOpen,
  phoneTodayOpen: NeedsYouOpenPhone,
  prefetchTodayOpen: (client) => {
    void client.prefetchQuery(todayItemsQueryOptions())
  },
  // The phone Home's quick actions (PLAN-V33 choice 34): Speak first, Navy, as V does (not for a
  // Viewer, choice 18); Log a call takes Start a run's place when that is hidden (TBC, A3), while
  // call notes are on.
  phoneActions: [
    {
      id: 'speak',
      label: SPEAK,
      icon: SpeakIcon,
      features: ['companies.call_logs', 'companies.meetings'],
      write: true,
      primary: true,
      run: openVoiceBar,
    },
    {
      id: 'log-call',
      label: LOG_A_CALL,
      icon: LogCallIcon,
      features: ['companies.call_logs'],
      write: true,
      inPlaceOf: 'start-run',
      // Only while call notes are on, as Ctrl+K's entry (PLAN-V33 T5-5).
      onlyWhile: CallNotesOn,
      to: LOG_A_CALL_HREF,
    },
  ],
  prefetchSummary: (client) => {
    void import('./home-prefetch')
      .then(({ prefetchToday }) => {
        prefetchToday(client)
      })
      .catch(() => undefined)
  },
  // Its status line on the phone Home's "Your work" (PLAN-V33 T5-1, choice 33), loaded late.
  summary: lateSummary(() => import('./summary')),
  pages: PAGES,
  commands: AssistantCommands,
  // "Use V to speak" (PLAN-V23 T4-1) and "Check my mic" (PLAN-V18 T3-4): rows in the account
  // menu. The mic check's card is drawn by the frame.
  accountItems: AssistantAccountItems,
  // The mic check's card, and the V key with its voice bar (PLAN-V22 T3-1), on every page.
  frame: AssistantFrame,
  // "Speak (V)" in the top bar (choice 13): it opens the voice bar, as V does.
  topBar: SpeakButton,
  routes: [
    {
      path: TODAY_PATH.slice(1),
      // The tab's name, so Meetings reads "Assistant > Meetings", and the tab title the page's own.
      handle: { crumb: ASSISTANT_NAME } satisfies RouteHandle,
      // On a phone, the pages as tabs over them (PLAN-V33 T4-5, choice 26).
      element: <AssistantPages pages={PAGES} app={APP} />,
      children: [
        {
          index: true,
          handle: { crumb: TODAY } satisfies RouteHandle,
          ...page(() => import('./today')),
        },
        {
          // No prefetch (TBC): its first read can ask HubSpot for up to 500 tasks, so it waits for
          // the page to open, and the Assistant's warming fetches its code only.
          path: 'tasks',
          handle: { crumb: TASKS } satisfies RouteHandle,
          ...page(() => import('./tasks')),
        },
        {
          path: 'meetings',
          handle: { crumb: 'Meetings' } satisfies RouteHandle,
          children: [
            {
              index: true,
              handle: { prefetch: prefetchMeetings } satisfies RouteHandle,
              ...page(() => import('@/apps/companies/meetings')),
            },
            {
              // A pre-read's own page (PLAN-V17 T3-10), where the morning email links.
              path: ':formId',
              handle: { crumb: 'Pre-read', prefetch: prefetchPreRead } satisfies RouteHandle,
              ...page(() => import('@/apps/companies/meetings/pre-read')),
            },
          ],
        },
        {
          path: 'call-logs',
          handle: { crumb: 'Call logs', prefetch: prefetchCallLogs } satisfies RouteHandle,
          ...page(() => import('@/apps/companies/call-logs')),
        },
        {
          // The weekly report (PLAN-V35 T5-2). Its first read is of saved rows, so it is free.
          path: 'weekly-report',
          handle: { crumb: WEEKLY_REPORT, prefetch: prefetchWeeklyReport } satisfies RouteHandle,
          ...page(() => import('./weekly')),
        },
      ],
    },
    // The old addresses (under Companies until PLAN-V22), sent on with their query. Each is more
    // exact than a company's own address (`/companies/:key`), so none is ever read as a company.
    { path: 'companies/meetings', element: <MovedAddress /> },
    { path: 'companies/meetings/:formId', element: <MovedAddress /> },
    { path: 'companies/call-logs', element: <MovedAddress /> },
    { path: 'companies/activity', element: <MovedAddress /> },
  ],
}
