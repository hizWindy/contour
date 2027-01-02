/**
 * A row of a week's list in everyone's weekly reports (Reporting's BD pipeline): what it is about,
 * and its words under it once it is open. A person's report is one, and so is an older week's team
 * summary (PLAN-V41 T3-7), so their chevrons and their words line up.
 *
 * A row with nothing to open, like a report that isn't sent, has no chevron and can't be pressed.
 * The chevron's room stays, so the names line up.
 */
import { ChevronRight } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { cn } from '@/lib/utils'

const ROW = 'flex min-h-11 w-full items-center gap-3 px-3 py-2 text-left touch:min-h-12'

export interface TeamRowProps {
  /** What the row is about: it takes the width beside the chevron. */
  head: ReactNode
  /** What opens under it. Left out: the row can't open. */
  children?: ReactNode
}

export function TeamRow({ head, children }: TeamRowProps) {
  const [open, setOpen] = useState(false)
  if (children === undefined) {
    return (
      <div className={ROW}>
        <span aria-hidden="true" className="size-4 shrink-0" />
        {head}
      </div>
    )
  }
  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <CollapsibleTrigger
        className={cn(
          ROW,
          'transition-colors duration-150 hover:bg-muted focus-visible:-outline-offset-2',
        )}
      >
        <ChevronRight
          aria-hidden="true"
          className={cn(
            'size-4 shrink-0 text-muted-foreground transition-transform duration-150',
            open && 'rotate-90',
          )}
        />
        {head}
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="pt-1 pr-3 pb-4 pl-10">{children}</div>
      </CollapsibleContent>
    </Collapsible>
  )
}
