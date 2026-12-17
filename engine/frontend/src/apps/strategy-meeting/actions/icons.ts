/**
 * Actions' own icons (PLAN-V38 choice 35), each picked here and only here. The tab's shared ones
 * (the page's `SquareCheckBig`, Undo's `Undo2`, a date that passed) are the kit's (`kit/icons.ts`).
 * Each comes with its words: a mark's icon is in its badge, beside the words.
 */
import {
  Calendar,
  CalendarCheck,
  CalendarClock,
  CalendarPlus,
  CircleAlert,
  CircleCheck,
  CloudOff,
  Eye,
  Hourglass,
  Mail,
  PhoneCall,
  Replace,
  SearchCheck,
  Unlink,
  type LucideIcon,
} from 'lucide-react'

export const ACTION_ICONS = {
  /** A date mark: due on a day this week or later (an outline). Every badge has an icon. */
  due: Calendar,
  /** A date mark: due today or tomorrow (Ochre). A late one is the kit's `datePassed`. */
  soon: CalendarClock,
  /** A date mark: done (Olive). */
  done: CircleCheck,
  /** A date mark: closed, because a newer action replaces it; and the row's line that says so. */
  replaced: Replace,
  /** AI found proof it was done (the line on a row, with AI's mark). */
  looksDone: SearchCheck,
  /** Its HubSpot task isn't made yet: the minutes make it. */
  noTask: Hourglass,
  /** Its HubSpot task was deleted in HubSpot. */
  taskGone: Unlink,
  /** HubSpot wasn't read now, so a task done there shows here later. */
  notChecked: CloudOff,
  /** View only, as Finance's. */
  viewOnly: Eye,
  /**
   * A head start (AI task 9, T6-5), each with the meaning it already has in the app: an email (as
   * Send the summary's), a call to prep (Companies' "Prep a call") and a meeting to book
   * (Calendar's "Book a meeting"). AI's part is said with `AiMadeMark` in its pop-up.
   */
  email: Mail,
  call: PhoneCall,
  times: CalendarPlus,
  /** The invite went from here and the action isn't ticked yet (Calendar's "Booked here"). */
  booked: CalendarCheck,
  /** Why an invite didn't go, in its box (Calendar's booking card's). */
  refused: CircleAlert,
} as const satisfies Record<string, LucideIcon>
