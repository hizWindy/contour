/**
 * The few words, addresses and menu icons of the Strategy meeting (PLAN-V38 T1-1, choices 1 and
 * 35) that the first visit carries: its name and its pages in the menu, Ctrl+K and the
 * breadcrumbs. Every other word is in the pages' own files and the kit's `words.ts`, which load
 * with the pages, so the first visit stays small (`test/first-visit.test.ts`).
 *
 * Each page's line is the question it answers (the plan's "What it does"). The backend's Today
 * items link to these addresses (`apps/strategy_meeting/today.py`), so they stay as they are.
 */
import {
  ClipboardPen,
  Compass,
  NotebookText,
  SheetIcon,
  SquareCheckBig,
  type LucideIcon,
} from 'lucide-react'
import type { Feature } from '@/auth/can'

export const STRATEGY_MEETING = 'Strategy meeting'

/**
 * Either tick opens the tab and its four pages (choice 2): "See key projects and update your own"
 * or "Run the meeting and send the minutes", which is Join and more. The meeting screen is Run's.
 */
export const STRATEGY_TICKS: readonly Feature[] = ['strategy_meeting.join', 'strategy_meeting.run']
export const RUN_TICK: Feature = 'strategy_meeting.run'
export const STRATEGY_MEETING_DESCRIPTION =
  "The weekly strategy meeting: the key projects, each rep's status update before it, and the actions and minutes after it."

export const KEY_PROJECTS = 'Key projects'
export const STATUS_UPDATES = 'Status updates'
export const ACTIONS = 'Actions'
export const MINUTES = 'Minutes'

/**
 * Status updates' first tab, and the phone Home's quick action to it (choice 41). Home's card and
 * Ctrl+K open Key projects with the same words.
 */
export const YOUR_UPDATES = 'Your updates'
export const OPEN_KEY_PROJECTS = 'Open Key projects'

/** The question each page answers (the plan's "What it does"), under its title. */
export const KEY_PROJECTS_QUESTION = "What's on the list, and what needs talking about?"
export const STATUS_UPDATES_QUESTION = 'What must I do before the meeting, and is the team ready?'
export const ACTIONS_QUESTION = 'Who does what, and by when?'
export const MINUTES_QUESTION = 'What happened, and is it sent?'

/**
 * What Ctrl+K also finds each page by. None is another page's word: "pipeline" is Deals',
 * "handover" Ops', "due" and "tasks" the Assistant's, and "bd" Reporting's.
 */
const TAB_KEYWORDS = ['strategy meeting', 'strategy']
export const KEY_PROJECTS_KEYWORDS = [
  ...TAB_KEYWORDS,
  'key projects',
  'sales list',
  'quarter',
  'focus follow-up',
]
export const STATUS_UPDATES_KEYWORDS = [
  ...TAB_KEYWORDS,
  'status update',
  'my updates',
  'ready',
  'remind',
]
export const ACTIONS_KEYWORDS = [...TAB_KEYWORDS, 'agreed actions', 'who does what', 'late actions']
export const MINUTES_KEYWORDS = [...TAB_KEYWORDS, 'minutes', 'summary', 'transcript']

/** Key projects: the tab's own address, its first page. */
export const STRATEGY_MEETING_PATH = '/strategy-meeting'
export const UPDATES_PATH = '/strategy-meeting/updates'
export const ACTIONS_PATH = '/strategy-meeting/actions'
export const MINUTES_PATH = '/strategy-meeting/minutes'
/** The meeting screen (choice 23): outside the app frame, for the Run tick. */
export const MEETING_PATH = '/strategy-meeting/meeting'

/**
 * The tab's icon and its four pages' (choice 35), picked here because the menu draws them. The
 * kit's `ICONS` (`kit/icons.ts`) starts from these, so each is still picked once.
 */
export const TAB_ICONS = {
  /** The tab, in the menu and on its pages' titles, as the prototype draws it. */
  tab: Compass,
  /** `Sheet` is lucide's spreadsheet, as `SheetIcon`, so it never meets the app's side panel. */
  keyProjects: SheetIcon,
  statusUpdates: ClipboardPen,
  actions: SquareCheckBig,
  minutes: NotebookText,
} as const satisfies Record<string, LucideIcon>
