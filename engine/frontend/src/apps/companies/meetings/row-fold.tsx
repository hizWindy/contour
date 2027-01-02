/**
 * A quiet fold under a meeting's row (PLAN-V41 T3-3 and T3-4): "2 promises", "Thank-you email".
 * What it opens takes a line of its own, and is asked for only then. Its name ends with the company
 * for a screen reader, which hears the same folds on many rows.
 */
import { ChevronRight } from 'lucide-react'
import type { ReactNode, Ref } from 'react'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'

export interface RowFoldProps {
  /** The button's id, for what it opens to take its name. */
  id: string
  ref?: Ref<HTMLDivElement>
  name: string
  companyName: string
  open: boolean
  onOpenChange: (open: boolean) => void
  children: ReactNode
}

export function RowFold({
  id,
  ref,
  name,
  companyName,
  open,
  onOpenChange,
  children,
}: RowFoldProps) {
  return (
    <Collapsible ref={ref} open={open} onOpenChange={onOpenChange} className="contents">
      <CollapsibleTrigger asChild>
        <Button
          id={id}
          type="button"
          variant="ghost"
          size="sm"
          className="group/fold -ml-3 font-normal text-muted-foreground"
        >
          <ChevronRight
            aria-hidden="true"
            className="transition-transform duration-(--duration-fast) ease-(--ease) group-data-[state=open]/fold:rotate-90"
          />
          {name}
          <span className="sr-only">: {companyName}</span>
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent className="w-full">{children}</CollapsibleContent>
    </Collapsible>
  )
}
