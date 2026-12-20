/**
 * Set up Key projects' list (20 Dec 2026, Al-khair's ask: "I don't want a long list", waiting for
 * his look). Nothing is left out; there is just less to take in at once:
 *
 * - **Each deal in two lines:** the company and the deal, then its stage, owner and contract date
 *   (or when it was taken off). Its value and its group stay beside it.
 * - **A long list in value bands** (`set-up-bands.ts`): A$10M or more, A$5M to A$10M, then the
 *   rest. Each band says how many deals it has, their value and how many are ticked, and has its own
 *   tick for every deal in it (a dash when only some are). The first band starts open and the rest
 *   folded. A short list, or one in a single band, stays one plain list.
 *
 * The ticks, the groups and the Navy button are `set-up.tsx`'s.
 */
import { ChevronDown } from 'lucide-react'
import { useState } from 'react'
import type { StrategyDeal, StrategyGroupKey } from '@/api/hooks/strategy-projects'
import { Checkbox } from '@/components/ui/checkbox'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { DealValue, GroupPick } from './deal-parts'
import {
  bandFacts,
  dealLine,
  everyDealOf,
  SUGGESTED_LABEL,
  takenOffOn,
  tickedOf,
} from './pop-up-words'
import { bandsOf, dealWithoutCompany, FLAT_UP_TO, type DealBand } from './set-up-bands'

const BOX = 'flex flex-col divide-y rounded-lg border'

export interface SetUpListProps {
  deals: readonly StrategyDeal[]
  /** The list's lower limit, in cents: the last band starts there. */
  minCents: number
  today: string
  /** For each tick box's id. */
  idPrefix: string
  isTicked: (deal: StrategyDeal) => boolean
  /** Ticks or unticks some deals: one, or a whole band. */
  onTick: (deals: readonly StrategyDeal[], on: boolean) => void
  groupOf: (deal: StrategyDeal) => StrategyGroupKey
  onGroup: (deal: StrategyDeal, group: StrategyGroupKey) => void
}

type RowProps = Omit<SetUpListProps, 'deals' | 'minCents'> & { deal: StrategyDeal }

/**
 * One deal: its tick, its two lines, its value and its group. On a phone the two lines have the
 * row's width, and the value and the group go under them, so no line breaks into short pieces.
 */
function DealRow({ deal, today, idPrefix, isTicked, onTick, groupOf, onGroup }: RowProps) {
  const id = `${idPrefix}-${deal.hubspot_deal_id}`
  const company = deal.company_name
  return (
    <li
      data-deal-id={deal.hubspot_deal_id}
      className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-3 py-2"
    >
      <Checkbox
        id={id}
        checked={isTicked(deal)}
        onCheckedChange={(on) => {
          onTick([deal], on === true)
        }}
        aria-describedby={`${id}-line`}
      />
      <label
        htmlFor={id}
        className="flex min-w-0 flex-1 flex-col max-sm:basis-[calc(100%-1.75rem)]"
      >
        <span className="text-ui break-words">
          <span className="font-semibold">{company ?? deal.deal_name}</span>
          {company ? (
            <>
              {' '}
              <span className="text-muted-foreground">
                · {dealWithoutCompany(deal.deal_name, company)}
              </span>
            </>
          ) : null}
        </span>
        {/* The space keeps the two lines apart in the tick's name; the layout drops it. */}{' '}
        <span id={`${id}-line`} className="text-caption text-muted-foreground">
          {deal.taken_off_on
            ? takenOffOn(deal.taken_off_on, today)
            : dealLine(deal.stage, deal.owner, deal.close_on, today)}
        </span>
      </label>
      {/* Under the two lines on a phone: 1.75rem is the tick and its gap. */}
      <DealValue deal={deal} className="max-sm:ml-7" />
      <GroupPick
        deal={deal}
        value={groupOf(deal)}
        onChange={(group) => {
          onGroup(deal, group)
        }}
        className="max-sm:ml-auto"
      />
    </li>
  )
}

/** A band's head: its tick for every deal in it, then what opens and folds it. */
function BandHead({
  band,
  ticked,
  onTick,
}: {
  band: DealBand
  ticked: number
  onTick: (on: boolean) => void
}) {
  const count = band.deals.length
  return (
    <div className="flex items-center gap-3 bg-muted/50 py-1 pr-2 pl-3">
      <Checkbox
        aria-label={everyDealOf(band.label)}
        checked={ticked === count ? true : ticked === 0 ? false : 'indeterminate'}
        onCheckedChange={(on) => {
          onTick(on === true)
        }}
      />
      <h3 className="min-w-0 flex-1 text-ui">
        <CollapsibleTrigger className="group flex w-full flex-wrap items-center gap-x-2 rounded-md px-1.5 py-1.5 text-left transition-colors hover:bg-muted touch:min-h-11">
          <ChevronDown
            aria-hidden="true"
            className="size-4 shrink-0 transition-transform duration-(--duration-fast) ease-(--ease) group-data-[state=closed]:-rotate-90"
          />
          <span className="font-semibold">{band.label}</span>
          {/* The colon and the comma keep the parts apart in the button's name. */}
          <span className="sr-only">:</span>{' '}
          <span className="text-muted-foreground tabular-nums">{bandFacts(count, band.cents)}</span>
          <span className="sr-only">,</span>{' '}
          <span className="ml-auto text-caption text-muted-foreground tabular-nums">
            {tickedOf(ticked, count)}
          </span>
        </CollapsibleTrigger>
      </h3>
    </div>
  )
}

export function SetUpList({ deals, minCents, ...rows }: SetUpListProps) {
  const { idPrefix, isTicked, onTick } = rows
  const bands = bandsOf(deals, minCents)
  const banded = bands.length > 1 && deals.length > FLAT_UP_TO
  // The first band starts open. It forgets as the pop-up closes, since closing takes the list away.
  const [open, setOpen] = useState<ReadonlySet<DealBand['key']>>(
    () => new Set(bands.slice(0, 1).map((band) => band.key)),
  )
  const rowOf = (deal: StrategyDeal) => <DealRow key={deal.hubspot_deal_id} deal={deal} {...rows} />

  if (!banded) {
    return (
      <ul id={idPrefix} aria-label={SUGGESTED_LABEL} className={BOX}>
        {deals.map(rowOf)}
      </ul>
    )
  }
  return (
    <ul id={idPrefix} aria-label={SUGGESTED_LABEL} className="flex flex-col gap-2">
      {bands.map((band) => (
        <li key={band.key} data-band={band.key}>
          <Collapsible
            open={open.has(band.key)}
            onOpenChange={(next) => {
              setOpen((was) => {
                const now = new Set(was)
                if (next) now.add(band.key)
                else now.delete(band.key)
                return now
              })
            }}
            className="overflow-hidden rounded-lg border"
          >
            <BandHead
              band={band}
              ticked={band.deals.filter(isTicked).length}
              onTick={(on) => {
                onTick(band.deals, on)
              }}
            />
            <CollapsibleContent>
              <ul aria-label={band.label} className="flex flex-col divide-y border-t">
                {band.deals.map(rowOf)}
              </ul>
            </CollapsibleContent>
          </Collapsible>
        </li>
      ))}
    </ul>
  )
}
