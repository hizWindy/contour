/**
 * The bottom of a deal's page (PLAN-V32 choice 16): three parts side by side, closed, each opening
 * on a click, under the row of their names. On a phone each opens under its own name (choice 21).
 *
 * - **Suggested email:** the subject and text, with Copy and Make it a task (`email.tsx`). "Draft
 *   the email" opens it, scrolls to it and puts the focus in it (choice 18). Only once Claude's
 *   review has one.
 * - **All checks · 8:** every check, flagged, clear or waiting, with its mark. The three that
 *   never count toward the rating (PLAN-V40 T1-3) say so under their words.
 * - **All HubSpot fields · 14:** every field our copy of HubSpot has for the deal.
 *
 * The counts are the deal's own.
 */
import { ChevronDown, CircleCheck, CircleDashed, OctagonAlert } from 'lucide-react'
import { useState, type ReactNode, type Ref } from 'react'
import type { DealCheck, DealOut } from '@/api/types'
import { Money } from '@/components/money'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { formatDate, pluralise } from '@/lib/format'
import { EmailPart } from './email'
import type { ReviewView } from './review-view'
import { firstUpper } from './words'
import {
  allChecksTitle,
  allFieldsTitle,
  CHECK_CLEAR,
  NOT_IN_RATING,
  SUGGESTED_EMAIL,
} from './page-words'

/** One field, as our copy of HubSpot has it. */
interface FieldLine {
  label: string
  value: ReactNode
}

const notSet = <span className="text-muted-foreground">Not set</span>

/** Every field our copy of HubSpot has for the deal: its own first, then Contour's fields. */
function fieldLinesOf(deal: DealOut): FieldLine[] {
  const row = deal.deal
  return [
    { label: 'Stage', value: row.stage ?? 'Not known' },
    {
      label: 'Time in stage',
      value: row.days_in_stage === null ? 'Not known' : pluralise(row.days_in_stage, 'day'),
    },
    { label: 'Pipeline', value: row.pipeline ?? 'Not known' },
    {
      label: 'Amount',
      value: row.amount_aud ? <Money value={row.amount_aud} currency="AUD" decimals={0} /> : notSet,
    },
    { label: 'Close date', value: row.close_date ? formatDate(row.close_date) : notSet },
    {
      label: 'Last contact',
      value: row.last_contact ? formatDate(row.last_contact) : 'None on record',
    },
    { label: 'Next step', value: deal.next_step ?? notSet },
    { label: 'Next activity', value: deal.next_activity ? formatDate(deal.next_activity) : notSet },
    { label: 'Owner', value: row.owner ?? 'No owner' },
    {
      label: 'Contacts',
      value: deal.contacts_count === null ? 'Not known' : pluralise(deal.contacts_count, 'contact'),
    },
    ...deal.fields.map((field) => ({ label: firstUpper(field.label), value: field.value })),
  ]
}

/** A check's words, and under them, for one that never counts toward the rating, that it doesn't. */
function CheckWords({ check, words }: { check: DealCheck; words: string | null }) {
  return (
    <span className="flex min-w-0 flex-col">
      <span>{words}</span>
      {check.counts === false ? (
        <span className="text-caption text-muted-foreground">{NOT_IN_RATING}</span>
      ) : null}
    </span>
  )
}

function CheckLine({ check }: { check: DealCheck }) {
  if (check.state === 'flag') {
    return (
      <li data-check={check.id} className="flex items-start gap-2">
        <OctagonAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-destructive" />
        <CheckWords check={check} words={check.words} />
      </li>
    )
  }
  if (check.state === 'clear') {
    return (
      <li data-check={check.id} className="flex items-start gap-2">
        <CircleCheck aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-pass" />
        <CheckWords check={check} words={CHECK_CLEAR[check.id]} />
      </li>
    )
  }
  return (
    <li data-check={check.id} className="flex items-start gap-2 text-muted-foreground">
      <CircleDashed aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      <CheckWords check={check} words={check.words} />
    </li>
  )
}

interface PartProps {
  id: string
  title: string
  open?: boolean
  onOpenChange?: (open: boolean) => void
  contentRef?: Ref<HTMLDivElement>
  children: ReactNode
}

/**
 * One part: its name in the row, a button that opens and closes it; what it holds, under the row
 * on a laptop and under its name on a phone.
 */
function Part({ id, title, open, onOpenChange, contentRef, children }: PartProps) {
  const [own, setOwn] = useState(false)
  const shown = open ?? own
  return (
    <Collapsible
      open={shown}
      onOpenChange={(next) => {
        setOwn(next)
        onOpenChange?.(next)
      }}
      className="contents"
    >
      <h2 className="text-ui md:row-start-1">
        <CollapsibleTrigger
          id={`${id}-name`}
          className="group flex w-full items-center justify-between gap-2 rounded-lg border bg-card px-4 py-2.5 text-left font-semibold transition-colors duration-150 hover:bg-muted/60 touch:min-h-11"
        >
          {title}
          <ChevronDown
            aria-hidden="true"
            className="size-4 shrink-0 transition-transform duration-(--duration-fast) ease-(--ease) group-data-[state=open]:rotate-180"
          />
        </CollapsibleTrigger>
      </h2>
      <CollapsibleContent
        ref={contentRef}
        id={id}
        role="region"
        aria-labelledby={`${id}-name`}
        tabIndex={-1}
        className="rounded-lg border bg-card p-4 text-ui outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 md:col-span-3"
      >
        {children}
      </CollapsibleContent>
    </Collapsible>
  )
}

export function BottomParts({
  deal,
  view,
  canTask,
  emailOpen,
  onEmailOpenChange,
  emailRef,
  holdMs,
}: {
  deal: DealOut
  view: ReviewView
  /** Not a Viewer: the email's Make it a task shows. */
  canTask: boolean
  emailOpen: boolean
  onEmailOpenChange: (open: boolean) => void
  emailRef: Ref<HTMLDivElement>
  holdMs?: number
}) {
  const email = view.body?.email ?? null
  const fields = fieldLinesOf(deal)
  return (
    <div data-slot="deal-bottom" className="grid gap-3 md:grid-cols-3">
      {email ? (
        <Part
          id="deal-email"
          title={SUGGESTED_EMAIL}
          open={emailOpen}
          onOpenChange={onEmailOpenChange}
          contentRef={emailRef}
        >
          <EmailPart
            deal={deal.deal}
            email={email}
            sources={view.sources}
            canTask={canTask}
            holdMs={holdMs}
          />
        </Part>
      ) : null}
      <Part id="deal-checks" title={allChecksTitle(deal.checks.length)}>
        <ul className="flex flex-col gap-1.5">
          {deal.checks.map((check) => (
            <CheckLine key={check.id} check={check} />
          ))}
        </ul>
      </Part>
      <Part id="deal-fields" title={allFieldsTitle(fields.length)}>
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2">
          {fields.map((line) => (
            <div key={line.label} className="contents">
              <dt className="text-muted-foreground">{line.label}</dt>
              <dd className="min-w-0 break-words">{line.value}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-3 text-caption text-muted-foreground">
          From our copy of HubSpot, checked on {formatDate(deal.checked_on)}.
        </p>
      </Part>
    </div>
  )
}
