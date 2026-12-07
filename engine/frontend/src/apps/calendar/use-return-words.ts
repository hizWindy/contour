/**
 * Back from Microsoft (PLAN-V35 T6-2): the server sends the browser to the Calendar tab with
 * `?outlook=connected`, `cancelled`, `refused`, `failed` or `off`. The page says the right plain
 * words once, then takes the word out of the address, so a reload or a shared link never says them
 * again.
 *
 * - **Connected** is a toast, and every Calendar read is asked again.
 * - **Anything else** is a note at the top of the page (`return-note.tsx`).
 * - **A word it doesn't know** says nothing, and is still taken out of the address.
 */
import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import { toast } from 'sonner'
import { calendarChanged } from '@/api/hooks/calendar'
import { readResult, RESULT_WORDS, type ConnectTrouble } from './words'

/** The address's word for how the sign-in went. */
const RESULT_PARAM = 'outlook'

/** The note to draw, if any, and how to close it. */
export function useReturnWords(): { note: ConnectTrouble | null; close: () => void } {
  const [params, setParams] = useSearchParams()
  const queryClient = useQueryClient()
  const value = params.get(RESULT_PARAM)
  const [seen, setSeen] = useState<string | null>(null)
  const [note, setNote] = useState<ConnectTrouble | null>(null)

  // A new arrival sets the note while drawing, so the page never shows a moment without it.
  if (value !== seen) {
    setSeen(value)
    if (value !== null) {
      const result = readResult(value)
      setNote(result === null || result === 'connected' ? null : result)
    }
  }

  // Said once for each arrival, even when React runs the effect twice while developing.
  const said = useRef<string | null>(null)
  useEffect(() => {
    if (value === null) {
      said.current = null
      return
    }
    if (said.current !== value) {
      said.current = value
      if (readResult(value) === 'connected') {
        toast(RESULT_WORDS.connected.title, { description: RESULT_WORDS.connected.detail })
        void calendarChanged(queryClient)
      }
    }
    setParams(
      (current) => {
        const next = new URLSearchParams(current)
        next.delete(RESULT_PARAM)
        return next
      },
      { replace: true },
    )
  }, [value, setParams, queryClient])

  return {
    note,
    close: () => {
      setNote(null)
    },
  }
}
