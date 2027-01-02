/**
 * Which box a panel or a form opens in, for a part that picks one of two: a phone's (a sheet from
 * the bottom), or a laptop's (in the middle, or at the side).
 *
 * **It stays that one until it opens again** (PLAN-V41 T2-11). A phone that is turned on its side is
 * past 640px, and the other box would be made anew, without what was typed in the first.
 */
import { useState } from 'react'
import { PHONE, useMediaQuery } from '@/lib/use-media-query'

/** True: the phone's. Keep the part that calls this drawn while the box is closed. */
export function useBoxOnPhone(open: boolean): boolean {
  const onPhone = useMediaQuery(PHONE)
  const [kind, setKind] = useState(onPhone)
  const [wasOpen, setWasOpen] = useState(open)
  if (open !== wasOpen) {
    setWasOpen(open)
    // Not as it closes: the box goes on fading as the one it is.
    if (open) setKind(onPhone)
  }
  return kind
}
