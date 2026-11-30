/**
 * A Results row's mark (PLAN-V29 T1-4): Would call, Wouldn't call with its reason under it, or
 * Not marked, each an icon and a word. For a person who may mark, the mark is a button that opens
 * one menu: Would call, then "Wouldn't call. Why not?" with the reasons, then "Clear the mark".
 * A pick is the mark, at once, with a toast and Undo (`use-mark.ts`). A Viewer sees the words only.
 *
 * The button stops its click, and the menu's, from reaching the row, whose click opens the lead.
 * Where the mark sits (its column, or under the name on a phone) comes from `RowMarksContext`.
 */
import { ChevronDown } from 'lucide-react'
import { useContext, useId } from 'react'
import { ChoiceItem } from '@/apps/companies/choice-item'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'
import { ClearMarkItem, MarkIcon, WhyNotChoices } from '../marks'
import {
  markOf,
  markWords,
  NO_MARK,
  usefulReasonLabel,
  WHY_NOT,
  WOULD,
  WOULD_CALL,
  WOULD_NOT_CALL,
  type Mark,
  type MarkedLead,
} from '../marks-data'
import { useMark } from '../use-mark'
import { RowMarksContext, type MarkPlace } from './row-marks'

/** Stops the row's own click (which opens the lead) when the mark or its menu is clicked. */
function stop(event: { stopPropagation: () => void }): void {
  event.stopPropagation()
}

/** In its column the reason goes under the mark; under the name, on a phone, beside it. */
function layout(beside: boolean): string {
  return cn('flex min-w-0', beside ? 'items-center gap-2' : 'flex-col items-start')
}

/**
 * Why not, in quieter words. Under the mark it sits on a 16px line, so the row is about as tall as
 * one with a best sign and its date.
 */
function Reason({ mark, beside }: { mark: Mark; beside: boolean }) {
  return mark.useful === false && mark.reason ? (
    <span
      className={cn('min-w-0 truncate text-caption text-muted-foreground', !beside && 'leading-4')}
    >
      {usefulReasonLabel(mark.reason)}
    </span>
  ) : null
}

/** The mark in words, for a person who may only look. */
function MarkShown({ lead, beside }: { lead: MarkedLead; beside: boolean }) {
  const current = markOf(lead)
  return (
    <span className={layout(beside)}>
      <span
        className={cn(
          'inline-flex items-center gap-1 text-caption whitespace-nowrap',
          current.useful === null && 'text-muted-foreground',
        )}
      >
        <MarkIcon useful={current.useful} className="size-3.5 shrink-0" />
        {markWords(current.useful)}
      </span>
      <Reason mark={current} beside={beside} />
    </span>
  )
}

function MarkMenu({ lead, beside }: { lead: MarkedLead; beside: boolean }) {
  const mark = useMark()
  const id = useId()
  const current = markOf(lead)
  const words = markWords(current.useful)
  return (
    <span className={layout(beside)}>
      <span className="contents" onClick={stop}>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              // The company's name tells the rows' buttons apart; the words are the mark now.
              aria-label={`${lead.company}: ${words}`}
              // 44 px on a touch screen (DESIGN.md), as call notes' small buttons do
              className={cn('-mx-2 touch:h-11', current.useful === null && 'text-muted-foreground')}
            >
              <MarkIcon useful={current.useful} />
              {words}
              <ChevronDown aria-hidden="true" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-auto min-w-56">
            <ChoiceItem
              checked={current.useful === true}
              onPick={() => {
                mark(lead, WOULD)
              }}
            >
              {WOULD_CALL}
            </ChoiceItem>
            <DropdownMenuSeparator />
            {/* A plain group, as on the card (`../marks.tsx`), to keep the first visit small. */}
            <div role="group" aria-labelledby={`${id}-ask`}>
              <DropdownMenuLabel inset id={`${id}-ask`}>
                {WOULD_NOT_CALL}. {WHY_NOT}
              </DropdownMenuLabel>
              <WhyNotChoices
                mark={current}
                onPick={(reason) => {
                  mark(lead, { useful: false, reason })
                }}
              />
            </div>
            {current.useful === null ? null : (
              <>
                <DropdownMenuSeparator />
                <ClearMarkItem
                  onClear={() => {
                    mark(lead, NO_MARK)
                  }}
                />
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </span>
      <Reason mark={current} beside={beside} />
    </span>
  )
}

/**
 * The row's mark, drawn only in the place the page picked (`place`), so a row has one. A person
 * who may mark gets the menu; anyone else, the words.
 */
export function MarkCell({ lead, place }: { lead: MarkedLead; place: MarkPlace }) {
  const marks = useContext(RowMarksContext)
  if (marks.place !== place) {
    return null
  }
  const beside = place === 'name'
  return marks.canMark ? (
    <MarkMenu lead={lead} beside={beside} />
  ) : (
    <MarkShown lead={lead} beside={beside} />
  )
}
