/**
 * The Tasks page's Sync (PLAN-V33 T3-2): one view's tasks read from HubSpot again now
 * (`fresh=true`). It looks and words as Today's and Meetings' Sync do: the icon turns once a press,
 * "Checking HubSpot", then "Up to date" for 4 seconds. The line under the header says when the
 * view's tasks were read ("Checked 8:12 am", from `checked_at`), or why a press didn't go.
 *
 * The server asks HubSpot at most once a minute a view: a press inside the minute gets the copy it
 * has, which is up to date.
 */
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { readTasksAgain } from '@/api/hooks/assistant'
import type { AssistantTasks, TasksView } from '@/api/types'
import { UP_TO_DATE_MS, type MeetingsSync } from '@/apps/companies/meetings/use-sync'
import { checkedWords, syncNotSentWords } from '@/apps/companies/meetings/words'

export function useTasksSync(
  tasks: AssistantTasks | undefined,
  view: TasksView,
  day: string,
): MeetingsSync {
  const client = useQueryClient()
  const [turns, setTurns] = useState(0)
  const [done, setDone] = useState(false)
  // Why a press didn't go, for the view it was pressed on: another view doesn't say it.
  const [failed, setFailed] = useState<{ view: TasksView; words: string } | null>(null)
  const read = useMutation({ mutationFn: (asked: TasksView) => readTasksAgain(client, asked) })

  useEffect(() => {
    if (!done) return undefined
    const timer = setTimeout(() => {
      setDone(false)
    }, UP_TO_DATE_MS)
    return () => {
      clearTimeout(timer)
    }
  }, [done])

  const press = (): void => {
    setTurns((count) => count + 1)
    setDone(false)
    setFailed(null)
    read.mutate(view, {
      onSuccess: () => {
        setDone(true)
      },
      onError: (error) => {
        setFailed({ view, words: syncNotSentWords(error) })
      },
    })
  }

  // The time shows only for tasks that were read: when they can't be, the page says why.
  const checked = tasks?.view === view && tasks.state === 'ok' ? tasks.checked_at : null
  const problem = failed?.view === view ? failed.words : null
  return {
    look: read.isPending ? 'checking' : done ? 'done' : 'idle',
    turns,
    line: problem
      ? { words: problem, problem: true }
      : checked
        ? { words: checkedWords(checked, day), problem: false }
        : null,
    disabled: false,
    press,
  }
}
