/**
 * "Needs you today" for someone who can't open Today (PLAN-V35 T1-4, choice 7): no Call logs or
 * Meetings tick, like a Finance approver or an Ops project manager. Their projects' items alone,
 * from `GET /today/items` (`needs-you.tsx` reads it, and draws this only when there is an item).
 *
 * - **Every item shows** (PLAN-V35 T1-5). This card is the only place these people have for them,
 *   so it never stops at 3 and never says "and more": a count with no way to the rest is a dead
 *   end. The server sends 10 at most, 5 to do first and 5 that wait.
 * - **A laptop's card** has the same title and rows as the Assistant's: the items in the server's
 *   order (Next up's first, then Waiting on you's), each one link to its own page. There is no
 *   "See all in Today": they can't open it.
 * - **A phone's card** has the same big number, line and sheet as the Assistant's: "4 things",
 *   what they are, and in the sheet every item with one button (the item's own word, else Open).
 *   The sheet scrolls when they don't all fit.
 * - **A link that isn't a page of this app** goes nowhere: the row is words only, with no button.
 * - **It comes late,** after Home's other cards, and takes no place until it has an item, so its
 *   coming moves nothing (DESIGN.md "Layout", Home's late cards). It fades in once.
 * - **No clock of its own:** an item's due words are worked out when its answer comes.
 *
 * It loads late, like the Assistant's rows, so the first visit keeps its size. As the Assistant's
 * Home card does (`home-card.tsx`), it draws the Card part's own classes: importing the part from
 * a late file splits small parts of the first visit into files of their own.
 */
import { useId, useState } from 'react'
import type { TodayItem } from '@/api/types'
import { Reveal } from '@/components/motion'
import { melbourneDate } from '@/lib/format'
import { cn } from '@/lib/utils'
import { lineOf, thingsLine } from './needs-you-lines'
import { BigNumber, NeedsYouSheet } from './needs-you-phone'
import { NeedsYouRow } from './needs-you-rows'
import { itemHref, itemsAsNextUp, needsYouCount } from './today/rows'
import { NEEDS_YOU_TODAY } from './words'

/** The Card part's own classes (`components/ui/card.tsx`): see the note above. */
const CARD =
  'flex flex-col overflow-hidden rounded-lg border bg-card py-6 text-ui text-card-foreground'

export interface NeedsYouOpenProps {
  /** My items from every project, in the server's order. Never empty. */
  items: readonly TodayItem[]
}

/** A laptop's card: every item as a row, in the server's order. */
export function NeedsYouOpenCard({ items }: NeedsYouOpenProps) {
  const titleId = useId()
  const day = melbourneDate()
  const now = new Date()
  return (
    <Reveal className="h-full">
      <section data-slot="card" aria-labelledby={titleId} className={cn(CARD, 'h-full gap-4')}>
        <h2 id={titleId} className="px-6 text-section font-semibold text-foreground">
          {NEEDS_YOU_TODAY}
        </h2>
        <ul className="flex flex-col divide-y border-y">
          {itemsAsNextUp(items).map((item) => {
            // Never a company's page: an item's link is its own project's.
            const line = lineOf(item.row, day, false, now)
            if (!line || item.row.kind !== 'item') return null
            return (
              <NeedsYouRow key={item.id} line={line} plain={itemHref(item.row.item) === null} />
            )
          })}
        </ul>
      </section>
    </Reveal>
  )
}

/** A phone's card: the big number of things, the line that names them, and the sheet. */
export function NeedsYouOpenPhoneCard({ items }: NeedsYouOpenProps) {
  const titleId = useId()
  const [open, setOpen] = useState(false)
  const things = itemsAsNextUp(items)
  return (
    <Reveal>
      <section data-slot="card" aria-labelledby={titleId} className={cn(CARD, 'gap-3')}>
        <h2 id={titleId} className="px-6 text-section font-semibold text-foreground">
          {NEEDS_YOU_TODAY}
        </h2>
        <BigNumber
          count={needsYouCount(things)}
          line={thingsLine(things)}
          open={open}
          onOpen={() => {
            setOpen(true)
          }}
        />
        <NeedsYouSheet
          open={open}
          onOpenChange={setOpen}
          items={things}
          canCompanies={false}
          seeAll={false}
        />
      </section>
    </Reveal>
  )
}
