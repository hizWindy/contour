/**
 * A click on the empty room of a day (PLAN-V41 T2-10, choice 26), and on nothing else: an event, or
 * a button in the day, keeps its own. A click that closes an event's small card only does that.
 */
import { useRef, type MouseEvent } from 'react'
import type { BookAt } from './book-time'
import { warmBooking } from './booking/warm'
import { somethingOpen } from './page-keys'

/** What a day's box takes, for a click on its empty room. */
export function useEmptyClick(onEmpty: (event: MouseEvent<HTMLElement>) => void) {
  const closesACard = useRef(false)
  return {
    onPointerEnter: warmBooking,
    onPointerDown: (): void => {
      closesACard.current = somethingOpen()
    },
    onClick: (event: MouseEvent<HTMLElement>): void => {
      const { currentTarget, target } = event
      // An event's small card is drawn elsewhere, and React still tells this box of a click in it.
      const isEmpty =
        target instanceof Element &&
        currentTarget.contains(target) &&
        target.closest('button, a') === null
      if (isEmpty && !closesACard.current) onEmpty(event)
    },
  }
}

/** The same for a whole day, as Month has it. With no `onBook` it takes nothing. */
export function useEmptyDay(day: string, onBook: BookAt | null) {
  const click = useEmptyClick(() => {
    onBook?.({ day })
  })
  return onBook === null ? {} : click
}
