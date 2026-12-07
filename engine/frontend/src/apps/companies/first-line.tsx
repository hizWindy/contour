/**
 * "Today's first line" in call prep (PLAN-V35 T5-3, choice 34): when this company is one of my
 * three first calls today, what to say when the call starts and why the call matters today. The
 * morning job wrote it and saved it, and call prep's own answer carries it (`PrepOut.first_call`),
 * so showing it asks AI nothing. The company's facts carry it too (`PrepFacts.first_call`,
 * PLAN-V35 T5-7), so it shows while call scripts are switched off and before a script is asked
 * for: the panel takes the script's, else the facts'.
 *
 * - **Nothing at all** when the company isn't one of today's first calls (`first_call` is null or
 *   not sent), or its words are empty.
 * - **A call our own rules picked has no line:** the part is then "One of your first calls
 *   today", with only why.
 * - **AI's words are marked the house way:** "Written by AI. Check it before you use it."
 */
import { useId } from 'react'
import type { Schemas } from '@/api/types'
import { AiMadeMark } from '@/components/ai-working'
import { CallNote } from './company-view'
import { FIRST_CALL_TODAY, TODAYS_FIRST_LINE, WHY_TODAY } from './words'

export type PrepFirstCall = Schemas['PrepFirstCall']

export function TodaysFirstLine({ call }: { call: PrepFirstCall | null | undefined }) {
  const title = useId()
  if (!call) return null
  const line = call.first_line?.trim() || null
  const why = call.why_now.trim() || null
  if (!line && !why) return null
  return (
    <section
      data-slot="todays-first-line"
      aria-labelledby={title}
      className="flex animate-in flex-col gap-1.5 duration-150 fade-in-0"
    >
      <h3 id={title} className="text-ui font-semibold text-foreground">
        {line ? TODAYS_FIRST_LINE : FIRST_CALL_TODAY}
      </h3>
      {line ? <CallNote text={line} className="text-body" /> : null}
      {why ? (
        <p className="max-w-prose text-ui text-pretty text-muted-foreground">
          {line ? <span className="font-semibold text-foreground">{WHY_TODAY}: </span> : null}
          {why}
        </p>
      ) : null}
      {call.ai_written ? <AiMadeMark use /> : null}
    </section>
  )
}
