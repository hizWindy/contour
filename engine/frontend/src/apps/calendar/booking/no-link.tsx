/**
 * How long "Booked, but Outlook gave no Teams link." is so (PLAN-V41 T2-8, choice 23). The guest has
 * an invite with no way to join by then, so that message waits to be used. It waits longer than the
 * booking's own store keeps the booking (`on-its-way.ts`, a minute), so this part of it looks after
 * it, and draws nothing. The message goes:
 *
 * - when the meeting has its link, has moved or was called off, as far as this page knows;
 * - when the person signs out, or somebody else signs in.
 */
import { useQuery } from '@tanstack/react-query'
import { useEffect, useEffectEvent, useState } from 'react'
import { meQueryOptions } from '@/api/hooks/auth'
import { useBooking, type Booking } from '@/api/hooks/bookings'

export function WhileNoLink({ booking, onOver }: { booking: Booking; onOver: () => void }) {
  // Both are read from what the page has already: this asks for nothing.
  const { data: signIn } = useQuery({ ...meQueryOptions(), enabled: false })
  const now = useBooking(booking.id, false).data ?? booking
  const by = signIn?.state === 'signed_in' ? signIn.user.id : null
  const [bookedBy] = useState(by)
  const over =
    by !== bookedBy ||
    !now.link_missing ||
    now.status === 'cancelled' ||
    now.starts_at !== booking.starts_at
  const goes = useEffectEvent(onOver)
  useEffect(() => {
    if (over) goes()
  }, [over])
  return null
}
