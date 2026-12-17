/**
 * The task check, once as the page opens (`POST /strategy-meeting/actions/check`): the server
 * reads the actions' tasks in HubSpot, at most once a minute, so a task ticked or deleted there
 * shows here. When it found one, the lists are read again. When HubSpot wasn't read, the server
 * says why in plain words ("HubSpot didn't answer, so a task done there will show here a little
 * later."), and the page shows them in one quiet line.
 *
 * Only for a person who may change an action: a Viewer's check is refused (403), so it is never
 * asked. A check that fails says nothing: the list is Contour HQ's own, and is right as it is.
 */
import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { readAgain } from './changes'
import { checkTasks } from './queries'

export function useTaskCheck(enabled: boolean): string | null {
  const client = useQueryClient()
  const [words, setWords] = useState<string | null>(null)
  // Once a visit, the second run of an effect too (React's strict mode runs it twice).
  const asked = useRef(false)
  useEffect(() => {
    if (!enabled || asked.current) return
    asked.current = true
    checkTasks().then(
      (answer) => {
        if (answer.done > 0 || answer.gone > 0) readAgain(client)
        setWords(answer.words)
      },
      () => undefined,
    )
  }, [enabled, client])
  return words
}
