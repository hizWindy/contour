/**
 * What a meeting's row can open under itself (PLAN-V41 T3-3): what we promised this company. It is
 * a part of the row with its own buttons, so a click in it never presses the row's one button
 * (`meeting-row.tsx`). With nothing to open, the row looks as it did.
 */
import type { MeetingItem } from '@/api/types'
import { PromisesOnRow } from '../promises/on-a-row'

/** Marks this part, for the row's click. */
export const ROW_MORE = 'row-more'

export function RowMore({ item }: { item: MeetingItem }) {
  const companyKey = item.meeting.company_id
  const promises = companyKey ? (item.promises ?? 0) : 0
  if (!companyKey || promises === 0) return null
  return (
    <div
      data-slot={ROW_MORE}
      // Under the words and the button, not under the time. What opens takes a line of its own.
      className="flex cursor-auto flex-wrap items-center gap-x-4 sm:col-span-2 sm:col-start-2"
    >
      <PromisesOnRow companyKey={companyKey} companyName={item.company_name} count={promises} />
    </div>
  )
}
