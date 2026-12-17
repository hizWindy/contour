/**
 * Actions' changes (PLAN-V38 T5-3, choice 29), each a call to the server: a tick (`done`), its
 * Undo (`reopen`), Close this one (`close`), Not yet (`not-yet`), several at once (`bulk`:
 * "Mark 2 done", "Close both", and their Undo) and a head start's Send the invite (`invite`,
 * T6-5). Each answers with where it was made (in HubSpot too, in Contour HQ only, or nowhere
 * because it was so already) and the words to say.
 *
 * Who may: a Strategy meeting tick, never a Viewer, and only your own action unless you have Run.
 * The server says no in plain words otherwise (`not_your_action`, `viewer_read_only`), and while
 * HubSpot writing is off (`hubspot_writing_off`).
 */
import type { QueryClient } from '@tanstack/react-query'
import { api, unwrap } from '@/api/client'
import { tasksKey, todayKey } from '@/api/hooks/assistant'
import { strategyKeys } from '@/api/hooks/strategy-meeting'
import type { Schemas } from '@/api/types'
import { manyWords, type OneChange } from './words'

export type Changed = Schemas['StrategyActionChangeOut']
export type ManyChanged = Schemas['StrategyActionsChangeOut']
export type ManyItem = Schemas['StrategyActionChangeItemOut']
export type Invited = Schemas['StrategyInviteOut']

/** The most actions one request changes: the server's own most. */
export const MANY_MAX = 25

const at = (id: string) => ({ params: { path: { action_id: id } } })

/** One action's change. */
export async function changeOne(id: string, change: OneChange | 'not-yet'): Promise<Changed> {
  switch (change) {
    case 'done':
      return unwrap(await api.POST('/strategy-meeting/actions/{action_id}/done', at(id)))
    case 'close':
      return unwrap(await api.POST('/strategy-meeting/actions/{action_id}/close', at(id)))
    case 'reopen':
      return unwrap(await api.POST('/strategy-meeting/actions/{action_id}/reopen', at(id)))
    case 'not-yet':
      return unwrap(await api.POST('/strategy-meeting/actions/{action_id}/not-yet', at(id)))
  }
}

/**
 * A head start's Send the invite (T6-5): one of its free times, booked through Calendar in the
 * owner's own Outlook, then the action ticked. `starts_at` goes back as the server sent it. The
 * server books one meeting an action, so sending it again books nothing new.
 */
export async function sendInvite(id: string, startsAt: string): Promise<Invited> {
  return unwrap(
    await api.POST('/strategy-meeting/actions/{action_id}/invite', {
      ...at(id),
      body: { starts_at: startsAt },
    }),
  )
}

/**
 * Several at once, in steps of 25 one after the other (the server takes 25 at most). One step
 * answers with the server's own words; more than one, with the same words for them all.
 */
export async function changeMany(change: OneChange, ids: readonly string[]): Promise<ManyChanged> {
  const steps: string[][] = []
  for (let start = 0; start < ids.length; start += MANY_MAX) {
    steps.push(ids.slice(start, start + MANY_MAX))
  }
  const answers: ManyChanged[] = []
  for (const step of steps) {
    answers.push(
      unwrap(await api.POST('/strategy-meeting/actions/bulk', { body: { change, ids: step } })),
    )
  }
  const [only] = answers
  if (answers.length === 1 && only) return only
  const items = answers.flatMap((answer) => answer.items)
  const changed = items.filter((item) => item.ok).length
  const failure = items.find((item) => !item.ok)?.words ?? null
  return {
    changed,
    failed: items.length - changed,
    items,
    words: manyWords(change, changed, items.length, failure),
  }
}

/**
 * After a change: the tab's reads (every view and tab, and the week's tile elsewhere) and the
 * Assistant's Tasks and Today, which list the same HubSpot tasks. Only what is on screen is read
 * at once; the rest is read when it opens.
 */
export function readAgain(client: QueryClient): void {
  void client.invalidateQueries({ queryKey: strategyKeys.all })
  void client.invalidateQueries({ queryKey: tasksKey() })
  void client.invalidateQueries({ queryKey: todayKey() })
}
