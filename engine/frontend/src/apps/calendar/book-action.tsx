/**
 * "Book a meeting" among Home's quick actions (PLAN-V35 T6-9, choice 5): a link drawn as a button,
 * to the Calendar tab with the booking card open. It is in the first visit, so it is only a link:
 * the card's code comes with the tab.
 */
import { CalendarPlus } from 'lucide-react'
import { Link } from 'react-router'
import { Button } from '@/components/ui/button'
import { BOOK_A_MEETING, BOOK_HREF } from './words'

export function BookMeetingAction() {
  return (
    <Button asChild variant="outline" className="touch:h-11">
      <Link to={BOOK_HREF}>
        <CalendarPlus aria-hidden="true" />
        {BOOK_A_MEETING}
      </Link>
    </Button>
  )
}
