/**
 * The lead card in a side panel (a Sheet from the right), so the list stays in view behind it. Esc
 * or the close button closes it, and focus goes back to the list: to the lead's own row
 * (`rowOf`), as the panel opens in code, with Enter or a click on the row, and has no trigger for
 * Radix to give it back to (PLAN-V34 T6-4's check found it on the page's body). The card also has
 * its own page, linked at the top, open on the same tab (PLAN-V34 T4-4). The panel keeps the open
 * tab while it moves from lead to lead, so a person can compare the same tab across leads.
 *
 * After a Delete it closes, and the list reads again without the lead (PLAN-V34 choice 9). The
 * list says where the keyboard goes then (`onDeleted`): the next row's name, as the lead's own row
 * leaves.
 *
 * It never opens empty (PLAN-V7 C4): the row the person opened is already in the list, so the name,
 * the place, the result and the tier line ("B · 51 · Medium", PLAN-V16) show at once, and the
 * rest of the card fills in when it arrives.
 */
import { ExternalLink } from 'lucide-react'
import { useRef, useState } from 'react'
import { Link } from 'react-router'
import { useLead } from '@/api/hooks'
import type { LeadRow } from '@/api/types'
import { PendingDetail } from '@/components/skeletons'
import { ErrorState } from '@/components/error-state'
import { ResultBadge } from '@/components/result-badge'
import { TierLine } from '@/components/tier-mark'
import { focusIfThere } from '@/lib/focus'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { LeadBadges } from '../lead/card/header'
import { FIRST_TAB, leadHref, type CardTabId } from '../lead/card/tabs'
import { identityLine } from '../lead/card/top-words'
import { LeadCardView } from '../lead/lead-card-view'

/** What the list row already says, shown while the card loads. */
function RowSummary({ row }: { row: LeadRow }) {
  return (
    <p className="mb-6 flex flex-wrap items-center gap-x-3 gap-y-2 text-ui">
      <ResultBadge result={row.result} />
      <TierLine tier={row.tier} score={row.score} confidence={row.confidence} />
    </p>
  )
}

export interface LeadPanelProps {
  /** The lead to show, or nothing to close the panel. */
  leadId: string | null
  onClose: () => void
  /**
   * A plain click on "Open the full page" calls this with the page's address (the lead's, open on
   * the panel's tab), so the list can drop the panel from its address before the page opens, and
   * Back then lands on the list, not on the list with the panel open. A click with Ctrl, Shift or
   * the middle button keeps the link's own way.
   */
  onOpenFullPage?: (href: string) => void
  /** The rows of the list on screen. The lead's own row, if it is there, shows while the card loads. */
  rows?: readonly LeadRow[]
  /**
   * After a Delete in the panel, before it closes: the list moves its active row on, and gives the
   * element the keyboard goes to once the panel has closed, or nothing for the usual place.
   */
  onDeleted?: (leadId: string) => HTMLElement | null | undefined
  /** The lead's own row in the list, where the keyboard goes back to when the panel closes. */
  rowOf?: (leadId: string) => HTMLElement | null | undefined
}

export function LeadPanel({
  leadId,
  onClose,
  onOpenFullPage,
  rows,
  onDeleted,
  rowOf,
}: LeadPanelProps) {
  // While the panel slides shut, it keeps showing the lead it had.
  const [shown, setShown] = useState(leadId)
  if (leadId !== null && leadId !== shown) {
    setShown(leadId)
  }
  const [tab, setTab] = useState<CardTabId>(FIRST_TAB)
  // Where the keyboard goes once the panel has closed after a Delete.
  const focusAfter = useRef<HTMLElement | null>(null)
  const lead = useLead(shown ?? undefined)
  const row = rows?.find((item) => item.id === shown)
  const place = lead.data
    ? [lead.data.facts.industry.value, lead.data.facts.city.value].filter(Boolean).join(', ')
    : [row?.industry, row?.city].filter(Boolean).join(', ')
  return (
    <Sheet
      open={leadId !== null}
      onOpenChange={(open) => {
        if (!open) {
          onClose()
        }
      }}
    >
      <SheetContent
        side="right"
        // Full screen on a phone; wider on a laptop, where the card's strip needs the room.
        className="w-full gap-0 overflow-y-auto data-[side=right]:w-full data-[side=right]:sm:max-w-2xl data-[side=right]:xl:max-w-3xl"
        onCloseAutoFocus={(event) => {
          // After a Delete, where the list says; else back to the lead's own row.
          const next = focusAfter.current ?? (shown ? rowOf?.(shown) : null)
          focusAfter.current = null
          if (focusIfThere(next)) event.preventDefault()
        }}
      >
        <SheetHeader className="pr-12">
          <SheetTitle>{lead.data?.company ?? row?.company ?? 'Lead'}</SheetTitle>
          <SheetDescription>
            {lead.data ? identityLine(lead.data) : place || 'The lead card, rule by rule.'}
          </SheetDescription>
          {lead.data ? (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <LeadBadges lead={lead.data} />
            </div>
          ) : null}
          {shown ? (
            <Link
              to={leadHref(shown, tab)}
              onClick={(event) => {
                const plain =
                  event.button === 0 &&
                  !event.ctrlKey &&
                  !event.metaKey &&
                  !event.shiftKey &&
                  !event.altKey
                if (onOpenFullPage && plain) {
                  event.preventDefault()
                  onOpenFullPage(leadHref(shown, tab))
                }
              }}
              className="inline-flex w-fit items-center gap-1 text-ui underline underline-offset-4 touch:min-h-11"
            >
              <ExternalLink aria-hidden="true" className="size-4" />
              Open the full page
            </Link>
          ) : null}
        </SheetHeader>
        <div className="px-4 pb-6">
          {lead.error ? (
            <ErrorState
              error={lead.error}
              context="This lead couldn't be loaded."
              onRetry={() => void lead.refetch()}
            />
          ) : lead.data ? (
            <LeadCardView
              lead={lead.data}
              tab={tab}
              onTabChange={setTab}
              onDeleted={() => {
                focusAfter.current = (shown ? onDeleted?.(shown) : null) ?? null
                onClose()
              }}
            />
          ) : (
            <>
              {row ? <RowSummary row={row} /> : null}
              <PendingDetail label="Loading the lead." titled={row === undefined} />
            </>
          )}
        </div>
      </SheetContent>
    </Sheet>
  )
}
