/**
 * Status updates' icons (PLAN-V38 choice 35). The kit's own where the meaning is the same (Remind,
 * Edit, a section's fold, the way back), and the few this page adds, each picked once, here. Each
 * always comes with its word.
 */
import {
  Check,
  ChevronRight,
  Circle,
  CircleAlert,
  CircleCheck,
  CircleDashed,
  Clock3,
  Equal,
  MailCheck,
  Save,
  type LucideIcon,
} from 'lucide-react'
import { ICONS, MARK_ICONS } from '../kit'

export const UPDATE_ICONS = {
  /** A card's state. */
  willBeSaved: Save,
  edited: ICONS.edit,
  keepingOld: Equal,
  saved: Check,
  notSaved: CircleAlert,
  saving: Clock3,
  /** A person's mark on the team. */
  ready: CircleCheck,
  inProgress: CircleDashed,
  notStarted: Circle,
  /** Remind, and once reminded (an email went). */
  remind: ICONS.remind,
  reminded: MailCheck,
  /** A person's projects fold under their row; a phone steps between drafts. */
  fold: MARK_ICONS.fold,
  previous: MARK_ICONS.back,
  next: ChevronRight,
  /** The page's own. */
  page: ICONS.statusUpdates,
} as const satisfies Record<string, LucideIcon>
