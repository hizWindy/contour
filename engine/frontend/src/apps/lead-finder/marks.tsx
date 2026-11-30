/**
 * Would call and Wouldn't call (PLAN-V29 T1-4): the parts the lead card and the Results rows share,
 * so a mark looks and reads the same in both places (DESIGN.md "Same thing, same look").
 *
 * - `MarkButtons`, on the card: "Would call" marks the lead at once, and a second press clears it.
 *   "Wouldn't call" asks "Why not?" for one reason from a menu, and the pick is the mark. Once the
 *   lead is Wouldn't call, the button says why ("Wouldn't call: A competitor"), and its menu also
 *   has "Clear the mark".
 * - `MarkNote`, on the card for a person who may only look (a Viewer): the mark in words.
 * - `WhyNotChoices` and `ClearMarkItem`, which the row's own menu uses too
 *   (`results/mark-cell.tsx`).
 *
 * The mark is not a result, so it has no colour: an icon and a word, and the pressed button in the
 * quieter Stone fill, as the old Useful and Not useful buttons had.
 */
import { ChevronDown, CircleDashed, Phone, PhoneOff } from 'lucide-react'
import { useId } from 'react'
import type { UsefulReason } from '@/api/types'
import { ChoiceItem } from '@/apps/companies/choice-item'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  ASK,
  CLEAR_MARK,
  markOf,
  markWords,
  NO_MARK,
  USEFUL_REASONS,
  WHY_NOT,
  whyNotWords,
  wouldNotWords,
  WOULD,
  WOULD_CALL,
  WOULD_NOT_CALL,
  type Mark,
  type MarkedLead,
} from './marks-data'
import { useMark } from './use-mark'

/** The mark's icon: a phone, a phone crossed out, or a dashed circle while it isn't marked. */
export function MarkIcon({ useful, className }: { useful: boolean | null; className?: string }) {
  const Icon = useful === true ? Phone : useful === false ? PhoneOff : CircleDashed
  return <Icon aria-hidden="true" className={className} />
}

/** The reasons, as choices of a menu: the one picked has a tick. */
export function WhyNotChoices({
  mark,
  onPick,
}: {
  mark: Mark
  onPick: (reason: UsefulReason) => void
}) {
  return USEFUL_REASONS.map((item) => (
    <ChoiceItem
      key={item.id}
      checked={mark.useful === false && mark.reason === item.id}
      onPick={() => {
        onPick(item.id)
      }}
    >
      {item.label}
    </ChoiceItem>
  ))
}

/** "Clear the mark", the last row of a menu for a lead that is marked. */
export function ClearMarkItem({ onClear }: { onClear: () => void }) {
  return (
    <DropdownMenuItem inset className="touch:min-h-11" onSelect={onClear}>
      {CLEAR_MARK}
    </DropdownMenuItem>
  )
}

export function MarkButtons({ lead }: { lead: MarkedLead }) {
  const mark = useMark()
  const id = useId()
  const current = markOf(lead)
  const would = current.useful === true
  const wouldNot = current.useful === false
  return (
    <div role="group" aria-label={ASK} className="flex flex-wrap items-center gap-1">
      <Button
        type="button"
        size="sm"
        variant={would ? 'secondary' : 'ghost'}
        aria-pressed={would}
        onClick={(event) => {
          // A double-click is one mark: its second click would clear it again (T1-6). A key
          // press has no click count (0), so it still marks.
          if (event.detail > 1) return
          mark(lead, would ? NO_MARK : WOULD)
        }}
      >
        <Phone aria-hidden="true" />
        {WOULD_CALL}
      </Button>
      {/* Once it is the mark, the button says why not, so the row of actions keeps its height,
          and a screen reader hears the mark and its reason in the button's name. */}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button type="button" size="sm" variant={wouldNot ? 'secondary' : 'ghost'}>
            <PhoneOff aria-hidden="true" />
            {wouldNot ? wouldNotWords(current.reason) : WOULD_NOT_CALL}
            <ChevronDown aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-auto min-w-56">
          {/* A plain group: the menu's own Group part would join the first visit, which shares
              the menu's code with the account menu (as `choice-item.tsx` says of radio items). */}
          <div role="group" aria-labelledby={`${id}-ask`}>
            <DropdownMenuLabel inset id={`${id}-ask`}>
              {WHY_NOT}
            </DropdownMenuLabel>
            <WhyNotChoices
              mark={current}
              onPick={(reason) => {
                mark(lead, { useful: false, reason })
              }}
            />
          </div>
          {wouldNot ? (
            <>
              <DropdownMenuSeparator />
              <ClearMarkItem
                onClear={() => {
                  mark(lead, NO_MARK)
                }}
              />
            </>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}

/** The mark in words, for a person who may only look. Nothing while the lead isn't marked. */
export function MarkNote({ lead }: { lead: MarkedLead }) {
  const current = markOf(lead)
  if (current.useful === null) {
    return null
  }
  return (
    <p className="flex items-start gap-2 text-ui text-muted-foreground">
      <MarkIcon useful={current.useful} className="mt-0.5 size-4 shrink-0" />
      <span>
        Marked: {markWords(current.useful)}.
        {current.useful === false ? ` ${whyNotWords(current.reason)}` : ''}
      </span>
    </p>
  )
}
