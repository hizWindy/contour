/**
 * "Needs you today" on Home (PLAN-V31 T3-2, choice 25): Home is "my day", and this comes first,
 * right under the greeting. The top 3 of Today, each a link to where its work is, then "See all
 * in Today", where the whole list stays (`needs-you-rows.tsx` says how the 3 are picked).
 *
 * - **In the first visit:** only this frame, its title and its link, so Home draws them at once.
 *   The rows load late (`parts.ts`), with Today's hooks and words.
 * - **The rows' room is kept** while their code or Today's answer comes: 3 rows, still, and grey
 *   only after 200ms (DESIGN.md "Loading"), so nothing under them jumps when they come. The frame
 *   hands this room to the rows (`pending`), for while Today's answer comes.
 * - **Who sees it:** anyone who sees the Assistant (the Call logs or the Meetings tick). Home draws
 *   it only for them (`AppModule.homeToday`).
 * - **On a phone** (PLAN-V33 T5-2, choices 31 and 32) it is one card with a big number instead of
 *   rows: "4 things", a line that names them, and "See all in Today". Tapping the number opens a
 *   sheet with the top 3, each with its one button (`needs-you-phone.tsx`, loaded late like the
 *   rows). Its frame is here, with the same title and link, and the number's room is kept the same
 *   way (`AppModule.phoneToday`).
 * - **Someone who can't open Today** (PLAN-V35 T1-4, choice 7: no Call logs or Meetings tick, like
 *   a Finance approver) still has what their projects add to Today. `NeedsYouOpen` and
 *   `NeedsYouOpenPhone` ask for those items alone (`GET /today/items`, open to anyone signed in,
 *   never Today's own answer) and draw nothing until there is one: no title, no box and no room,
 *   so with none Home is as it was. Home draws them late, after its other cards, so their coming
 *   moves nothing (`AppModule.homeTodayOpen`). The card's code (`needs-you-open.tsx`) downloads
 *   only once there is an item.
 */
import { ArrowRight } from 'lucide-react'
import { Suspense } from 'react'
import { Link } from 'react-router'
import { useTodayItems } from '@/api/hooks/today-items'
import { Card } from '@/components/ui/card'
import { useAfter } from '@/lib/use-after'
import { cn } from '@/lib/utils'
import { NEEDS_YOU_COUNT, ROW, SEE_ALL_SLOT } from './needs-you-shape'
import { NeedsYouOpenCard, NeedsYouOpenPhoneCard, NeedsYouPhoneBody, NeedsYouRows } from './parts'
import { TODAY_PATH } from './paths'
import { LOADING_NEEDS_YOU, NEEDS_YOU_TODAY, SEE_ALL_IN_TODAY } from './words'

const TITLE_ID = 'home-needs-you'

/** The rows' room while they come: still, and grey only after 200ms. */
function NeedsYouPending() {
  const shown = useAfter()
  const bar = (width: string) =>
    cn('inline-block h-3.5 rounded-sm align-middle', width, shown ? 'bg-muted' : 'invisible')
  return (
    <div role="status" className="flex flex-col divide-y border-y">
      <span className="sr-only">{LOADING_NEEDS_YOU}</span>
      {Array.from({ length: NEEDS_YOU_COUNT }, (_, index) => (
        <span key={index} aria-hidden="true" className={ROW}>
          <span className="size-4 shrink-0" />
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="text-ui">
              <span className={bar('w-2/3')} />
            </span>
            <span className="text-caption">
              <span className={bar('w-1/3')} />
            </span>
          </span>
        </span>
      ))}
    </div>
  )
}

/** "See all in Today": the whole list, on the Assistant's Today. */
function SeeAllInToday({ className }: { className?: string }) {
  return (
    <Link
      to={TODAY_PATH}
      data-slot={SEE_ALL_SLOT}
      className={cn(
        'inline-flex items-center gap-1 rounded-sm text-ui text-link underline-offset-4 hover:underline',
        className,
      )}
    >
      {SEE_ALL_IN_TODAY}
      <ArrowRight aria-hidden="true" className="size-4" />
    </Link>
  )
}

export function NeedsYouToday() {
  const pending = <NeedsYouPending />
  return (
    <Card role="region" aria-labelledby={TITLE_ID} className="h-full gap-4">
      <h2 id={TITLE_ID} className="px-6 text-section font-semibold text-foreground">
        {NEEDS_YOU_TODAY}
      </h2>
      <Suspense fallback={pending}>
        <NeedsYouRows pending={pending} />
      </Suspense>
      <div className="mt-auto px-6">
        <SeeAllInToday />
      </div>
    </Card>
  )
}

/**
 * The big number's room while it comes (the phone Home): still, and grey only after 200ms. It has
 * the number's own boxes (`needs-you-phone.tsx`): the 64px figure, the noun's line and two lines
 * for what they are, so nothing moves when the number comes.
 */
function PhonePending() {
  const shown = useAfter()
  const bar = (size: string) => cn('block rounded-sm', size, shown ? 'bg-muted' : 'invisible')
  return (
    <div role="status" className="mx-3 flex items-end gap-3 px-3 py-1">
      <span className="sr-only">{LOADING_NEEDS_YOU}</span>
      <span aria-hidden="true" className="flex h-16 items-end">
        <span className={bar('h-12 w-10')} />
      </span>
      <span aria-hidden="true" className="flex min-w-0 flex-1 flex-col gap-0.5 pb-1.5">
        <span className="flex h-lh items-center text-section">
          <span className={bar('h-4 w-16')} />
        </span>
        <span className="flex min-h-10 items-center text-ui">
          <span className={bar('h-3.5 w-48 max-w-full')} />
        </span>
      </span>
    </div>
  )
}

/**
 * "Needs you today" on the phone Home (PLAN-V33 T5-2, choices 31 and 32): the big number of
 * things, the line that names them and the sheet with the top 3 load late; the title and "See all
 * in Today" are here.
 */
export function NeedsYouPhone() {
  const pending = <PhonePending />
  return (
    <Card role="region" aria-labelledby={TITLE_ID} className="gap-3">
      <h2 id={TITLE_ID} className="px-6 text-section font-semibold text-foreground">
        {NEEDS_YOU_TODAY}
      </h2>
      <Suspense fallback={pending}>
        <NeedsYouPhoneBody pending={pending} />
      </Suspense>
      <div className="px-6">
        {/* 44px tall on a phone, like every other thing you tap there. */}
        <SeeAllInToday className="touch:min-h-11" />
      </div>
    </Card>
  )
}

/**
 * "Needs you today" for someone who can't open Today (PLAN-V35 T1-4): their projects' items, on a
 * laptop. Nothing while the answer comes, when it fails, or with no item.
 */
export function NeedsYouOpen() {
  const items = useTodayItems().data?.items ?? []
  if (items.length === 0) return null
  return (
    <Suspense fallback={null}>
      <NeedsYouOpenCard items={items} />
    </Suspense>
  )
}

/** The same on the phone Home: the big number of things, with its sheet. */
export function NeedsYouOpenPhone() {
  const items = useTodayItems().data?.items ?? []
  if (items.length === 0) return null
  return (
    <Suspense fallback={null}>
      <NeedsYouOpenPhoneCard items={items} />
    </Suspense>
  )
}
