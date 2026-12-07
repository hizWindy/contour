/**
 * Starts the booking card's download ahead of the press (PLAN-V35 T6-4), from a button's hover or
 * focus, so the card is there when "Book a meeting", a free time or "Book it" is pressed. The
 * same file `late.tsx` draws, so the browser fetches it once. A failed one tries again on the
 * press.
 */
export function warmBooking(): void {
  void import('./booking-dialog').catch(() => undefined)
}
