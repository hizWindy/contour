/**
 * The meeting screen's own marks (PLAN-V38 choice 35: one meaning, one icon, and an icon always
 * comes with a word). The kit's `ICONS` and `MARK_ICONS` come first; these are the few this
 * screen adds. TBC: they may join the kit's `icons.ts` once Part 4's two lanes meet.
 */
import {
  ArrowLeft,
  ArrowRight,
  Circle,
  CircleCheck,
  CircleMinus,
  CircleSlash,
  type LucideIcon,
} from 'lucide-react'

export const MEETING_MARKS = {
  /** A project discussed; an action done. */
  done: CircleCheck,
  /** A project still to talk about; an action still open. */
  notYet: Circle,
  /** A project with nothing to discuss. */
  nothingToDiscuss: CircleMinus,
  /** An action closed without being done. */
  closed: CircleSlash,
  /** The foot's way through the list (the frame's chevron is the way back to Key projects). */
  previous: ArrowLeft,
  next: ArrowRight,
} as const satisfies Record<string, LucideIcon>
