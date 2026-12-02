/**
 * A dashboard number in its words: the server's `display` for a count, a share or a ratio, and the
 * site's `Money` for money (short: `A$1.01M`), so money reads the same as on every other page.
 */
import { Money } from '@/components/money'
import { cn } from '@/lib/utils'
import type { DashValue } from './types'

export interface DashNumberProps {
  value: DashValue
  className?: string
}

export function DashNumber({ value, className }: DashNumberProps) {
  if (value.kind === 'money') {
    return (
      <Money
        value={value.value}
        currency={value.currency ?? 'AUD'}
        decimals={0}
        compact
        className={className}
      />
    )
  }
  return <span className={cn('whitespace-nowrap tabular-nums', className)}>{value.display}</span>
}
