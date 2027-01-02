/**
 * What we promised, as a part with its own heading (PLAN-V41 T3-3, choice 35): the top of the
 * pre-read, and the brief before a booked meeting (`in-brief.tsx`).
 *
 * - **Nothing at all,** not even the heading, when the helper is off, when nothing was promised,
 *   and for someone without the Meetings tick, for whom nothing is asked.
 * - **It waits for its answer without a shape of its own:** most companies have nothing here, and
 *   grey lines that come to nothing would say otherwise. A read that failed says so in one quiet
 *   line with Try again, as no list would look like nothing promised.
 * - **For Contour's own people only:** it is never part of what a pre-read sends.
 */
import { useId, useRef } from 'react'
import { problemKind } from '@/api/connection'
import type { CompanyPromises } from '@/api/hooks/promises'
import type { Company } from '@/apps/assistant/card/draft'
import { Button } from '@/components/ui/button'
import { useHandOnFocus } from '@/lib/focus'
import { MAIN_ID } from '@/shell/in-frame'
import { PromiseList } from './promise-list'
import { usePromised } from './use-promised'
import { LOAD_FAILED, THIS_COMPANY, TRY_AGAIN, WHAT_WE_PROMISED } from './words'

/** With none left, the part goes: the focus goes to the panel it was in, else to the page. */
function focusAround(part: HTMLElement): void {
  const target = part.closest<HTMLElement>('[role="dialog"]') ?? document.getElementById(MAIN_ID)
  target?.focus({ preventScroll: true })
}

/** The part, while there is something in it. */
function Promised({
  company,
  list,
  level,
}: {
  company: Company
  list: CompanyPromises
  level: 2 | 3
}) {
  const headingId = useId()
  const part = useRef<HTMLElement>(null)
  const Heading = `h${level}` as const
  useHandOnFocus(part, focusAround)
  return (
    <section
      ref={part}
      data-slot="what-we-promised"
      aria-labelledby={headingId}
      className="flex flex-col gap-1.5"
    >
      <Heading id={headingId} className="text-ui font-semibold text-foreground">
        {WHAT_WE_PROMISED}
      </Heading>
      <PromiseList company={company} list={list} labelledBy={headingId} />
    </section>
  )
}

export interface WhatWePromisedProps {
  companyKey: string | null | undefined
  companyName: string | null | undefined
  /** The heading's level on its page. */
  level: 2 | 3
  /** The most that show, then "And 2 more.". Left out: all of them. */
  most?: number
}

export function WhatWePromised({ companyKey, companyName, level, most }: WhatWePromisedProps) {
  const { read, list } = usePromised(companyKey, most)
  if (list && companyKey) {
    return (
      <Promised
        company={{ key: companyKey, name: companyName?.trim() || THIS_COMPANY }}
        // After an Undo it may hold one more than was asked for.
        list={{ ...list, promises: list.promises.slice(0, most) }}
        level={level}
      />
    )
  }
  // An answer that says no (the company is gone, a tick taken away) has nothing to try again.
  if (!read.data && read.error && problemKind(read.error) !== 'answer') {
    return (
      <p
        data-slot="promises-failed"
        className="flex flex-wrap items-center gap-x-2 text-ui text-muted-foreground"
      >
        {LOAD_FAILED}
        <Button
          type="button"
          variant="link"
          size="sm"
          className="px-0"
          onClick={() => void read.refetch()}
        >
          {TRY_AGAIN}
        </Button>
      </p>
    )
  }
  return null
}
