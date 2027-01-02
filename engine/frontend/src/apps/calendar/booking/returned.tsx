/**
 * The one place that can bring a booking card back (PLAN-V41 T1-2): Calendar's part of the frame,
 * which is on every page. It draws the cards that an Undo, an Open or something to fix brought
 * back, each with everything typed, its own send key and why it came back. And it offers, once,
 * what a closed tab didn't send. As the page opens, what this browser kept for over a week goes.
 *
 * - **Several can be back at once,** one over the other, so nothing typed is ever replaced.
 * - **Only for someone who may book:** a Viewer has no card to bring back.
 * - It tells the store which page is on screen, and how a message goes to another.
 *
 * The card itself loads late (`late.tsx`), and has always been loaded by then.
 */
import { useQueryClient } from '@tanstack/react-query'
import { Suspense, useEffect, useLayoutEffect } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { useMe } from '@/api/hooks/auth'
import { useCanWrite } from '@/auth/can'
import { BookingDialog } from './late'
import { closeReturned, setHere, useReturnedCards, watchUnsent } from './on-its-way'
import { sweepUnsent } from './unsent'

export function ReturnedBookings() {
  const client = useQueryClient()
  const navigate = useNavigate()
  const { pathname: path, search } = useLocation()
  const canBook = useCanWrite('calendar.book')
  const signIn = useMe().data
  const person = signIn?.state === 'signed_in' ? signIn.user.id : null
  const cards = useReturnedCards()

  useLayoutEffect(() => {
    setHere({
      path,
      search,
      navigate: (to, options) => {
        void navigate(to, options)
      },
    })
    return () => {
      setHere(null)
    }
  }, [path, search, navigate])
  // Anyone's, also for a Viewer: whoever opens the page.
  useEffect(sweepUnsent, [])
  // Another person in the same tab has bookings of their own to look for.
  useEffect(() => (canBook ? watchUnsent(client) : undefined), [client, canBook, person])

  if (!canBook) return null
  return (
    <Suspense fallback={null}>
      {cards.map((card) => (
        <BookingDialog
          key={card.id}
          start={card.open ? card.start : null}
          returnFocus={card.returnFocus}
          onClose={() => {
            closeReturned(card.id)
          }}
        />
      ))}
    </Suspense>
  )
}
