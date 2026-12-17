/**
 * The Strategy meeting tab's icons (PLAN-V38 choice 35), each picked here and only here, so one
 * meaning has one icon across the tab. Lucide only, as the rest of the website.
 *
 * - **An icon always comes with a word.** Only Close and Meeting settings stand alone, each with
 *   a label for a screen reader.
 * - **Size and line come from the app's parts** (a button's 16px, the 1.5px line): pass neither.
 * - **A tile's icon** sits on the quiet Stone icon tile (`Tile`'s `icon`).
 * - **AI's work** is marked with `AiMadeMark`, never a decorative star (DESIGN.md "Banned").
 *
 * The kit loads with the tab's pages, never in the first visit (`test/first-visit.test.ts`).
 */
import {
  ArrowRightLeft,
  BellRing,
  CalendarX2,
  ChevronDown,
  ChevronLeft,
  CircleDot,
  CirclePlus,
  ClipboardPen,
  Compass,
  Download,
  FileUp,
  Flag,
  History,
  Mail,
  MailCheck,
  MailOpen,
  Mic,
  Newspaper,
  NotebookText,
  Pencil,
  Presentation,
  Scale,
  SendHorizontal,
  Settings2,
  SheetIcon,
  SquareCheckBig,
  TrendingUp,
  Trophy,
  Undo2,
  type LucideIcon,
} from 'lucide-react'

export const ICONS = {
  /** The tab, in the menu and on its pages' titles. */
  tab: Compass,
  /** Its four pages. `Sheet` is lucide's spreadsheet, imported as `SheetIcon` so it never meets
   * the app's side panel of the same name. */
  keyProjects: SheetIcon,
  statusUpdates: ClipboardPen,
  actions: SquareCheckBig,
  minutes: NotebookText,
  /** The meeting. */
  startMeeting: Presentation,
  talk: Mic,
  uploadTranscript: FileUp,
  /** The settings (alone, with its label) and the export. */
  meetingSettings: Settings2,
  exportExcel: Download,
  /** Sending the minutes. */
  sendAll: SendHorizontal,
  sendSummary: Mail,
  summarySent: MailCheck,
  preview: MailOpen,
  /** The list's marks and tiles. */
  talkFirst: Flag,
  changed: History,
  realisticTotal: TrendingUp,
  monthlyCheck: Scale,
  inTheNews: Newspaper,
  /** The later helpers and a row's own actions. */
  winPlan: Trophy,
  handover: ArrowRightLeft,
  remind: BellRing,
  edit: Pencil,
  undo: Undo2,
} as const satisfies Record<string, LucideIcon>

/**
 * The kit's own marks, with the meaning each already has in the app: New (HubSpot's "New"), a date
 * that passed (Deals' overdue), a section that folds, the way back, and the meeting that is on (a
 * still dot, as a live run's).
 */
export const MARK_ICONS = {
  newOnList: CirclePlus,
  datePassed: CalendarX2,
  fold: ChevronDown,
  back: ChevronLeft,
  live: CircleDot,
} as const satisfies Record<string, LucideIcon>
