/** One quiet line over the days, in any look: what isn't there, and what to do about it. */
import { Info, TriangleAlert } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { TRY_AGAIN } from './view-words'

export function Line({
  trouble,
  again,
  children,
}: {
  /** Something went wrong, and isn't only missing. */
  trouble?: boolean
  again?: () => void
  children: string
}) {
  const Icon = trouble ? TriangleAlert : Info
  return (
    <div
      role="status"
      data-slot="calendar-line"
      className="flex flex-wrap items-center gap-x-3 gap-y-1"
    >
      <p className="flex min-w-0 items-start gap-2 text-ui text-muted-foreground">
        <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
        {children}
      </p>
      {again ? (
        <Button type="button" variant="outline" size="sm" onClick={again}>
          {TRY_AGAIN}
        </Button>
      ) : null}
    </div>
  )
}
