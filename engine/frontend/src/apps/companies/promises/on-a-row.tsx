/**
 * "2 promises", on a meeting's row (PLAN-V41 T3-3, choice 35): what we promised this company and
 * nobody has ticked off. Closed, it is one quiet fold. Open, it lists them, each with its buttons.
 *
 * - **The count is the company's,** so each of its meetings says the same. It follows the list: a
 *   Done takes one off every row at once, and at 0 nothing shows.
 * - **Nothing is asked until it is opened:** the rows come with the count.
 */
import { useQueryClient, type UseQueryResult } from '@tanstack/react-query'
import { ChevronRight } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { changePromiseCounts, useCompanyPromises, type CompanyPromises } from '@/api/hooks/promises'
import { ErrorState } from '@/components/error-state'
import { Pending, SkeletonLines } from '@/components/skeletons'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { MAIN_ID } from '@/shell/in-frame'
import { ROW_ACTION } from '../meetings/row-parts'
import { useHandOnFocus } from './hand-on'
import { PromiseList } from './promise-list'
import { LOAD_FAILED, LOADING, promisesWords } from './words'

/** With none left, the fold goes: the focus goes to the meeting's own button, else to the page. */
function focusOnMeeting(fold: HTMLElement): void {
  const row = fold.closest('[data-slot="meeting-row"]')
  const target =
    row?.querySelector<HTMLElement>(`[${ROW_ACTION}]`) ?? document.getElementById(MAIN_ID)
  target?.focus({ preventScroll: true })
}

interface PromisesOnRowProps {
  companyKey: string
  companyName: string
  /** How many are open, from the row. At 0 nothing shows. */
  count: number
}

interface FoldProps extends PromisesOnRowProps {
  read: UseQueryResult<CompanyPromises>
  open: boolean
  onOpenChange: (open: boolean) => void
}

/** The fold, while there is something in it. */
function Fold({ companyKey, companyName, count, read, open, onOpenChange }: FoldProps) {
  const nameId = useId()
  const fold = useRef<HTMLDivElement>(null)
  useHandOnFocus(fold, focusOnMeeting)
  return (
    <Collapsible ref={fold} open={open} onOpenChange={onOpenChange} className="contents">
      <CollapsibleTrigger asChild>
        <Button
          id={nameId}
          type="button"
          variant="ghost"
          size="sm"
          className="group/fold -ml-3 font-normal text-muted-foreground"
        >
          <ChevronRight
            aria-hidden="true"
            className="transition-transform duration-(--duration-fast) ease-(--ease) group-data-[state=open]/fold:rotate-90"
          />
          {promisesWords(count)}
          <span className="sr-only">: {companyName}</span>
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent className="w-full">
        {read.data ? (
          // A section of its own: "Show less" keeps the nearest one in view, not the whole day.
          <section>
            <PromiseList
              company={{ key: companyKey, name: companyName }}
              list={read.data}
              labelledBy={nameId}
            />
          </section>
        ) : read.error ? (
          <ErrorState
            error={read.error}
            context={LOAD_FAILED}
            onRetry={() => void read.refetch()}
          />
        ) : (
          <Pending label={LOADING}>
            <SkeletonLines count={Math.min(count, 3) * 2} className="py-3" />
          </Pending>
        )}
      </CollapsibleContent>
    </Collapsible>
  )
}

export function PromisesOnRow({ companyKey, companyName, count }: PromisesOnRowProps) {
  const client = useQueryClient()
  // Kept while the fold is gone, so an Undo of the last one brings it back open.
  const [open, setOpen] = useState(false)
  const read = useCompanyPromises(companyKey, { enabled: open })
  // The list knows better than the rows: a teammate may have ticked one off since.
  const total = open && read.data && !read.isFetching ? read.data.total : null
  useEffect(() => {
    if (total !== null) changePromiseCounts(client, companyKey, () => total)
  }, [client, companyKey, total])

  if (count === 0) return null
  return (
    <Fold
      companyKey={companyKey}
      companyName={companyName}
      count={count}
      read={read}
      open={open}
      onOpenChange={setOpen}
    />
  )
}
