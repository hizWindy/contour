/**
 * Calendar's own entry in Ctrl+K (PLAN-V35 T6-9, "How each part touches the other tabs"): "Book a
 * meeting", which opens the Calendar tab with the booking card open. Only for someone who may
 * book: not without the tick, and not a Viewer. Loaded late, with the menu (`module.tsx`).
 */
import { CalendarPlus } from 'lucide-react'
import { useCanWrite } from '@/auth/can'
import { CommandItem } from '@/components/ui/command'
import type { CommandsProps } from '@/shell/nav'
import { BOOK_A_MEETING, BOOK_HREF } from './words'

export default function CalendarCommands({ go }: CommandsProps) {
  if (!useCanWrite('calendar.book')) return null
  return (
    <CommandItem
      value={BOOK_A_MEETING}
      keywords={['book', 'new meeting', 'invite', 'schedule a meeting', 'calendar']}
      onSelect={() => {
        go(BOOK_HREF)
      }}
    >
      <CalendarPlus aria-hidden="true" />
      {BOOK_A_MEETING}
    </CommandItem>
  )
}
