/**
 * A card of the Dashboards tab: the site's card in frosted glass (`.glass-dash` in index.css). It
 * keeps the card's 1px border and 10px corner, adds a bright top edge, and blurs the colour fields
 * and contour lines behind it. With reduced transparency, or where the browser can't blur, it is
 * the plain solid card. Only the Dashboards tab uses this glass (DESIGN.md "Dashboards").
 */
import type { ComponentProps } from 'react'
import { Card } from '@/components/ui/card'
import { cn } from '@/lib/utils'

export type DashCardProps = ComponentProps<typeof Card>

export function DashCard({ className, ...props }: DashCardProps) {
  return <Card data-dash-card="" className={cn('glass-dash', className)} {...props} />
}
