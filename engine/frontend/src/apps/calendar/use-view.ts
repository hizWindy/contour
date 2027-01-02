/**
 * The view on the Calendar tab, and what changes it (PLAN-V41 T2-2, choice 10): the address says
 * it (`params.ts`), and a plain address opens on the last choice this browser kept
 * (`remember.ts`). Each change replaces the address, so Back leaves the page.
 *
 * - **A press on a switch is kept** for next time. "+2 more" on a day, and a link, are not: they
 *   are one visit's.
 * - **A plain address gets its view written in** as the page opens on a kept choice, so copying it
 *   gives the same view to someone else.
 * - **A look this person can't have** (Table and Board need the Meetings tick) opens as Calendar.
 * - **Quick presses add up.** The page is drawn again a moment after a press, and later on a slow
 *   phone. So "Table" then "Day" is Table by day, and two presses on Next are two weeks.
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import { viewFrom, withDaysOnly, withView } from './params'
import { keepChoice, keptChoice } from './remember'
import {
  FIRST_CHOICE,
  firstOf,
  periodOf,
  placeIn,
  stepFrom,
  type CalendarView,
  type Look,
  type Period,
  type Span,
} from './view'

const QUIETLY = { replace: true, preventScrollReset: true } as const

export interface ViewControls {
  look: Look
  period: Period
  setLook: (look: Look) => void
  setSpan: (span: Span) => void
  /** The period after this one (1), or before it (-1). */
  go: (by: 1 | -1) => void
  /** Back to now: today, this week or this month. */
  goToday: () => void
  /** One day, from a month. */
  openDay: (day: string) => void
}

export function useCalendarView(today: string, looks: readonly Look[]): ViewControls {
  const [params, setParams] = useSearchParams()
  const [kept, setKept] = useState(keptChoice)
  const named = viewFrom(params)
  const asked: CalendarView = named ?? { ...(kept ?? FIRST_CHOICE), at: null }
  const view = looks.includes(asked.look) ? asked : { ...asked, look: FIRST_CHOICE.look }
  const period = periodOf(view.span, view.at ?? today, today)

  // The last day looked at in Day, so Week and Month lead back to it.
  const [last, setLast] = useState<string | null>(null)
  if (period.span === 'day' && period.first !== last) setLast(period.first)

  const plain = named === null && kept !== null
  useEffect(() => {
    if (!plain || kept === null) return
    setParams(
      (current) => (viewFrom(current) ? current : withView(current, { ...kept, at: null })),
      QUIETLY,
    )
  }, [plain, kept, setParams])

  /** Null for the days now is in: the address leaves those out, so a kept link stays on now. */
  const at = (span: Span, day: string): string | null => {
    const first = firstOf(span, day)
    return first === firstOf(span, today) ? null : first
  }
  // What was asked for last, until the address says it: the next press goes on from here.
  const coming = useRef<CalendarView | null>(null)
  useLayoutEffect(() => {
    coming.current = null
  }, [params])
  const latest = (): { view: CalendarView; period: Period } => {
    const next = coming.current
    if (next === null) return { view, period }
    return { view: next, period: periodOf(next.span, next.at ?? today, today) }
  }
  const show = (next: CalendarView): void => {
    coming.current = next
    setParams((current) => withView(current, next), QUIETLY)
  }
  const pick = (next: CalendarView): void => {
    const choice = { look: next.look, span: next.span }
    keepChoice(choice)
    setKept(choice)
    show(next)
  }
  const showDays = (day: string | null): void => {
    const { view: now } = latest()
    const first = day === null ? null : at(now.span, day)
    coming.current = { ...now, at: first }
    setParams((current) => withDaysOnly(current, now, first), QUIETLY)
  }

  return {
    look: view.look,
    period,
    setLook: (look) => {
      pick({ ...latest().view, look })
    },
    setSpan: (span) => {
      const { view: now, period: shown } = latest()
      if (span === now.span) return
      pick({ look: now.look, span, at: at(span, placeIn(shown, span, { today, last })) })
    },
    go: (by) => {
      showDays(stepFrom(latest().period, by))
    },
    goToday: () => {
      setLast(null)
      showDays(null)
    },
    openDay: (day) => {
      show({ look: latest().view.look, span: 'day', at: at('day', day) })
    },
  }
}
