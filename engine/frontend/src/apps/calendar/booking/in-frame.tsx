/**
 * For the booking tests: a page with Calendar's part of the frame beside it, as the app draws every
 * page (`app/app-frame.tsx`). The part is what brings a card back, so a test that leaves it out
 * never sees one.
 */
import type { ReactNode } from 'react'
import { MAIN_ID } from '@/shell/in-frame'
import { ReturnedBookings } from './returned'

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
