/**
 * The view on the Calendar tab, and what changes it (PLAN-V41 T2-2, choice 10): the address says
 * it (`params.ts`), and a plain address opens on the last choice this browser kept
 * (`remember.ts`). Each change replaces the address, so Back leaves the page. Only "+2 more" adds a
 * step: the day it opens is one look away from the month, and Back goes to the month again (T2-11).
 *
 * - **A press on a switch is kept** for next time. "+2 more" on a day, and a link, are not: they
 *   are one visit's.
 * - **A plain address gets its view written in** as the page opens on a kept choice, so copying it
 *   gives the same view to someone else.
 * - **A look this person can't have** (Table and Board need the Meetings tick) opens as Calendar.
 * - **Two quick presses both count,** also while the page is still drawing the first: each starts
 *   from the view asked for last (`use-address.ts`).
 */
import { useEffect, useState } from 'react'
import { viewFrom, withDaysOnly, withView } from './params'
import { keepChoice, keptChoice } from './remember'
import { useAddress } from './use-address'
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
  /** One day, from a month. Back goes to the month again. */
  openDay: (day: string) => void
}

export function useCalendarView(today: string, looks: readonly Look[]): ViewControls {
  const [params, change] = useAddress()
  const [kept, setKept] = useState(keptChoice)
  /** What an address asks for, with a look this person can have. */
  const viewIn = (address: URLSearchParams): CalendarView => {
    const asked = viewFrom(address) ?? { ...(kept ?? FIRST_CHOICE), at: null }
    return looks.includes(asked.look) ? asked : { ...asked, look: FIRST_CHOICE.look }
  }
  const daysOf = (view: CalendarView): Period => periodOf(view.span, view.at ?? today, today)
  const view = viewIn(params)
  const period = daysOf(view)

  // The last day looked at in Day, so Week and Month lead back to it.
  const [last, setLast] = useState<string | null>(null)
  if (period.span === 'day' && period.first !== last) setLast(period.first)

  const plain = viewFrom(params) === null && kept !== null
  useEffect(() => {
    if (!plain || kept === null) return
    change(
      (current) => (viewFrom(current) ? null : withView(current, { ...kept, at: null })),
      QUIETLY,
    )
  }, [plain, kept, change])

  /** Null for the days now is in: the address leaves those out, so a kept link stays on now. */
  const at = (span: Span, day: string): string | null => {
    const first = firstOf(span, day)
    return first === firstOf(span, today) ? null : first
  }
  /** A press on a switch, from the view asked for last: shown, and kept for next time. */
  const pick = (to: (now: CalendarView) => CalendarView | null): void => {
    change((current) => {
      const next = to(viewIn(current))
      if (next === null) return null
      const choice = { look: next.look, span: next.span }
      keepChoice(choice)
      setKept(choice)
      return withView(current, next)
    }, QUIETLY)
  }
  /** Other days of the same view: the day this gives is one of them. Null: now's. */
  const showDays = (to: (now: Period) => string | null): void => {
    change((current) => {
      const now = viewIn(current)
      const day = to(daysOf(now))
      return withDaysOnly(current, now, day === null ? null : at(now.span, day))
    }, QUIETLY)
  }

  return {
    look: view.look,
    period,
    setLook: (look) => {
      pick((now) => ({ ...now, look }))
    },
    setSpan: (span) => {
      pick((now) =>
        now.span === span
          ? null
          : { look: now.look, span, at: at(span, placeIn(daysOf(now), span, { today, last })) },
      )
    },
    go: (by) => {
      showDays((now) => stepFrom(now, by))
    },
    goToday: () => {
      setLast(null)
      showDays(() => null)
    },
    openDay: (day) => {
      change((current) =>
        withView(current, { look: viewIn(current).look, span: 'day', at: at('day', day) }),
      )
    },
  }
}
