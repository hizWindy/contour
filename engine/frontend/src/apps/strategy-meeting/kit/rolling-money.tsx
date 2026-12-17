/**
 * An amount in Australian dollars that rolls to its new value (PLAN-V38 choice 36): a section's
 * total, a tab's subtotal and the This quarter tile roll when a filter changes them. It is the
 * motion kit's `RollingNumber` with a money format, short as the list shows money ("A$4.2M",
 * "A$400K"), in table digits.
 *
 * The amount comes as the kit's money does, a Decimal string, and is never a float: it is read as
 * whole cents, which a number holds exactly for any amount on the list. One the page can't read
 * shows "Not known", as `Money` says it. With reduced motion it simply changes; a screen reader
 * reads the plain amount once.
 */
import { RollingNumber } from '@/components/motion/rolling-number'
import { formatMoney, moneyToString, parseMoney } from '@/lib/money'
import { cn } from '@/lib/utils'

/** Millionths of a dollar in a cent. */
const MICROS_PER_CENT = 10_000n

/** Whole cents as the list writes money: "A$4.2M". */
function shortAud(cents: number): string {
  return formatMoney(moneyToString(BigInt(cents) * MICROS_PER_CENT), {
    currency: 'AUD',
    compact: true,
    decimals: 0,
  })
}

export interface RollingMoneyProps {
  /** In Australian dollars, a Decimal string. */
  value: string | null
  className?: string
}

export function RollingMoney({ value, className }: RollingMoneyProps) {
  const micros = parseMoney(value)
  if (micros === null) {
    return (
      <span className={cn('whitespace-nowrap', className)}>
        {formatMoney(value, { currency: 'AUD' })}
      </span>
    )
  }
  return (
    <RollingNumber
      value={Number(micros / MICROS_PER_CENT)}
      format={shortAud}
      className={cn('whitespace-nowrap', className)}
    />
  )
}
