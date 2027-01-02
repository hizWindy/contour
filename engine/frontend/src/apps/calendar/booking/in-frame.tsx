/**
 * For the booking tests: a page with Calendar's part of the frame beside it, as the app draws every
 * page (`app/app-frame.tsx`), and a button that opens the booking card, as every page with one has
 * it. The part is what brings a card back, so a test that leaves it out never sees one.
 */
import { useRef, useState, type ReactNode } from 'react'
import { MAIN_ID } from '@/shell/in-frame'
import BookingDialog from './booking-dialog'
import { ReturnedBookings } from './returned'
import type { BookingStart } from './start'

export function InFrame({ children }: { children: ReactNode }) {
  return (
    <>
      <ReturnedBookings />
      <main id={MAIN_ID} tabIndex={-1}>
        {children}
      </main>
    </>
  )
}

export function Opener({ name, start }: { name: string; start: BookingStart }) {
  const [open, setOpen] = useState<BookingStart | null>(null)
  const button = useRef<HTMLButtonElement>(null)
  return (
    <>
      <button
        ref={button}
        type="button"
        onClick={() => {
          setOpen(start)
        }}
      >
        {name}
      </button>
      <BookingDialog
        start={open}
        onClose={() => {
          setOpen(null)
        }}
        returnFocus={() => button.current}
      />
    </>
  )
}
