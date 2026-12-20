/**
 * What Set up Key projects and Add to Key projects both show of an open deal: its name, its value
 * and its group (PLAN-V38 choices 8 and 9).
 */
import type { StrategyDeal, StrategyGroupKey } from '@/api/hooks/strategy-projects'
import { Money } from '@/components/money'
import { Segmented } from '@/components/motion/segmented'
import { centsOrNull } from '@/lib/money'
import { cn } from '@/lib/utils'
import { BD_SHORT, CR_SHORT, GROUP_OF } from './pop-up-words'

const GROUP_CHOICES = [
  { value: 'bd', label: BD_SHORT },
  { value: 'cr', label: CR_SHORT },
] as const

/** The company first, then the deal, as the list names a project. */
export function DealName({ deal, id }: { deal: StrategyDeal; id?: string }) {
  return (
    <span id={id} className="flex min-w-0 flex-col">
      <span className="text-ui font-semibold break-words">
        {deal.company_name ?? deal.deal_name}
      </span>
      {deal.company_name ? (
        <span className="text-caption break-words text-muted-foreground">{deal.deal_name}</span>
      ) : null}
    </span>
  )
}

export function DealValue({ deal, className }: { deal: StrategyDeal; className?: string }) {
  const value = centsOrNull(deal.amount_cents)
  return value === null ? null : (
    <Money
      value={value}
      currency="AUD"
      compact
      decimals={0}
      className={cn('text-ui font-semibold tabular-nums', className)}
    />
  )
}

/** A deal's group: BD or CR, for a screen reader by the deal's name. */
export function GroupPick({
  deal,
  value,
  onChange,
  className,
}: {
  deal: StrategyDeal
  value: StrategyGroupKey
  onChange: (group: StrategyGroupKey) => void
  className?: string
}) {
  return (
    <Segmented
      aria-label={`${GROUP_OF}: ${deal.company_name ?? deal.deal_name}`}
      size="sm"
      options={GROUP_CHOICES}
      value={value}
      onChange={onChange}
      className={cn('shrink-0', className)}
    />
  )
}
