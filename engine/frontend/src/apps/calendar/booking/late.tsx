/**
 * The booking card and the panels around a booked meeting, loaded late (PLAN-V35 T6-4 to T6-8):
 * each is downloaded the first time it is drawn, so the first visit, the week view, call prep and
 * Call logs carry none of them. A page draws one only once it is needed (a card that is opened, an
 * address that names a booking), inside a `Suspense` with nothing to show while it comes.
 *
 * `warmBooking` (`warm.ts`) starts the card's download ahead of the press, from a button's hover
 * or focus.
 */
import { lazy } from 'react'

/** The booking card in its dialog, or its sheet on a phone. */
export const BookingDialog = lazy(() => import('./booking-dialog'))
/** Cancel a booked meeting: it asks once. */
export const CancelDialog = lazy(() => import('./cancel-dialog'))
/** The brief before a meeting (`/calendar?booking=<id>`). */
export const BriefPanel = lazy(() => import('./brief-panel'))
/** "How did it go?" after a meeting (`/calendar?follow_up=<id>`). */
export const FollowUpPanel = lazy(() => import('./follow-up-panel'))
