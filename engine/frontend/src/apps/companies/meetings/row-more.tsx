/**
 * What a meeting's row can open under itself (PLAN-V41): what we promised this company (T3-3), and
 * the thank-you email after it (T3-4). It is a part of the row with its own buttons, so a click in
 * it never presses the row's one button (`meeting-row.tsx`). With nothing to open, the row looks as
 * it did.
 */
import type { MeetingItem } from '@/api/types'
import { PromisesOnRow } from '../promises/on-a-row'
import { ThankYouOnRow } from './thank-you-fold'

/** Marks this part, for the row's click. */
export const ROW_MORE = 'row-more'

export interface RowMoreProps {
  item: MeetingItem
  /** A link asked for this meeting's thank-you email: it opens by itself (`params.ts`). */
  thankYouAsked?: string | null
}

export function RowMore({ item, thankYouAsked = null }: RowMoreProps) {
  const companyKey = item.meeting.company_id
  return (
    <div
      data-slot={ROW_MORE}
      // Under the words and the button, not under the time. What opens takes a line of its own.
      className="flex cursor-auto flex-wrap items-center gap-x-4 empty:hidden sm:col-span-2 sm:col-start-2"
    >
      {companyKey ? (
        // At 0 too: it shows nothing then, and remembers that it was open, for an Undo.
        <PromisesOnRow
          companyKey={companyKey}
          companyName={item.company_name}
          count={item.promises ?? 0}
        />
      ) : null}
      {item.thank_you ? <ThankYouOnRow item={item} asked={thankYouAsked} /> : null}
    </div>
  )
}
