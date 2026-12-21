/**
 * Status updates (PLAN-V38 Part 3): my updates for the next strategy meeting, the team's progress,
 * and the side menu's count, under `/strategy-meeting/updates`. A file of its own, so the lanes
 * that build the tab's other pages never edit the same file (`strategy-meeting.ts`).
 *
 * - **Reads are free:** Contour HQ's own tables and its copy of HubSpot. No AI and no HubSpot
 *   request. The drafts were written the day before.
 * - **A change to one card** (`PATCH`) stays in Contour HQ until it is saved, and gives the card back
 *   with its new version, which the next change and the save send back.
 * - **Saving** is two calls: the check (`POST /preview`), which reads each deal in HubSpot again and
 *   says what will change, then, after the page's 5-second hold, the save (`POST /save`).
 * - **A Key projects card saves one field** (PLAN-V40 choice 46): the same three calls, with the
 *   check and the save naming the field (`only`), so the status words and the rest stay as they are.
 * - Every key starts with `strategy-meeting`, so a save reads the tab's counts again with it.
 */
import {
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query'
import { api, unwrap, type ApiProblem } from '../client'
import type { Schemas } from '../types'
import { todayItemsChanged } from './assistant'
import { strategyKeys } from './strategy-meeting'

export type StrategyUpdates = Schemas['StrategyUpdatesOut']
export type StrategyUpdate = Schemas['StrategyUpdateOut']
export type StrategyUpdateField = Schemas['StrategyUpdateFieldOut']
export type StrategyUpdatePlace = Schemas['StrategyUpdatePlaceOut']
export type StrategyNextAction = Schemas['StrategyUpdateNextActionOut']
export type StrategyUpdateEdit = Schemas['StrategyUpdateEditIn']
export type StrategyDealFields = Schemas['StrategyDealFieldsIn']
export type StrategyTeam = Schemas['StrategyTeamOut']
export type StrategyTeamRow = Schemas['StrategyTeamRowOut']
export type StrategyTeamProject = Schemas['StrategyTeamProjectOut']
export type StrategyUpdateCount = Schemas['StrategyUpdateCountOut']
export type StrategySavePreview = Schemas['StrategySavePreviewOut']
export type StrategySaveCheck = Schemas['StrategySavePreviewItemOut']
export type StrategySaveChange = Schemas['StrategySaveChangeOut']
export type StrategySaveResult = Schemas['StrategySaveOut']
export type StrategyRemind = Schemas['StrategyRemindOut']
export type StrategyPerson = Schemas['StrategyPersonOut']
/** A field a Key projects card saves on its own: the check and the save name it. */
export type StrategyCardField = NonNullable<Schemas['StrategySaveIn']['only']>[number]

export const updatesKeys = {
  all: [...strategyKeys.all, 'updates'] as const,
  mine: () => [...strategyKeys.all, 'updates', 'mine'] as const,
  team: () => [...strategyKeys.all, 'updates', 'team'] as const,
  count: () => [...strategyKeys.all, 'updates', 'count'] as const,
}

export function myUpdatesQueryOptions() {
  return queryOptions({
    queryKey: updatesKeys.mine(),
    queryFn: async ({ signal }): Promise<StrategyUpdates> =>
      unwrap(await api.GET('/strategy-meeting/updates', { signal })),
  })
}

export function teamUpdatesQueryOptions() {
  return queryOptions({
    queryKey: updatesKeys.team(),
    queryFn: async ({ signal }): Promise<StrategyTeam> =>
      unwrap(await api.GET('/strategy-meeting/updates/team', { signal })),
  })
}

export function updatesCountQueryOptions() {
  return queryOptions({
    queryKey: updatesKeys.count(),
    queryFn: async ({ signal }): Promise<StrategyUpdateCount> =>
      unwrap(await api.GET('/strategy-meeting/updates/count', { signal })),
  })
}

/** My cards for the next meeting, the tiles and where each save goes. */
export function useMyUpdates() {
  return useQuery(myUpdatesQueryOptions())
}

/** Everyone who owns a key project, and how ready each is. `enabled`: once its tab is open. */
export function useTeamUpdates(enabled = true) {
  return useQuery({ ...teamUpdatesQueryOptions(), enabled })
}

/** How many of my updates wait for me: the side menu's count. Only for a person with a tick. */
export function useUpdatesCount(enabled = true) {
  return useQuery({ ...updatesCountQueryOptions(), enabled })
}

/** One card, as the server gave it back, in place of the one the page had. */
export function putCard(client: QueryClient, card: StrategyUpdate): void {
  client.setQueryData<StrategyUpdates>(updatesKeys.mine(), (page) =>
    page
      ? {
          ...page,
          items: page.items.map((item) => (item.project_id === card.project_id ? card : item)),
        }
      : page,
  )
}

/** After a save: the tab's counts, the team, my tiles and Today read again. */
export function updatesSaved(client: QueryClient): void {
  void client.invalidateQueries({ queryKey: strategyKeys.all })
  todayItemsChanged(client)
}

export interface EditUpdateInput {
  projectId: string
  body: StrategyUpdateEdit
}

/** A change to one update, kept in Contour HQ until it is saved. Throws the `ApiProblem`. */
export async function editUpdate(
  projectId: string,
  body: StrategyUpdateEdit,
): Promise<StrategyUpdate> {
  return unwrap(
    await api.PATCH('/strategy-meeting/updates/{project_id}', {
      params: { path: { project_id: projectId } },
      body,
    }),
  )
}

/** A change to one card (Edit, Keep the old one, Use the draft, Don't fill, Fill it). */
export function useEditUpdate() {
  const client = useQueryClient()
  return useMutation<StrategyUpdate, ApiProblem, EditUpdateInput>({
    mutationFn: ({ projectId, body }) => editUpdate(projectId, body),
    onSuccess: (card) => {
      putCard(client, card)
    },
    onError: (problem) => {
      // Someone else changed it meanwhile: the page reads the cards again.
      if (problem.status === 409) {
        void client.invalidateQueries({ queryKey: updatesKeys.mine() })
      }
    },
  })
}

export interface SavePick {
  project_id: string
  version: number
}

/**
 * The check before a save: what will change, and HubSpot's preview to send back with it. `only`:
 * a Key projects card's one field, and then the save names the same.
 */
export async function previewUpdates(
  items: readonly SavePick[],
  only?: readonly StrategyCardField[],
): Promise<StrategySavePreview> {
  return unwrap(
    await api.POST('/strategy-meeting/updates/preview', {
      body: only ? { items: [...items], only: [...only] } : { items: [...items] },
    }),
  )
}

export interface SaveItem extends SavePick {
  write_id: string | null
}

/** The save itself, after the hold. `only`: the field the check named, for a card's save. */
export async function saveUpdates(
  items: readonly SaveItem[],
  only?: readonly StrategyCardField[],
): Promise<StrategySaveResult> {
  return unwrap(
    await api.POST('/strategy-meeting/updates/save', {
      body: only ? { items: [...items], only: [...only] } : { items: [...items] },
    }),
  )
}

/** Remind: one more reminder by email, with a link to their drafts. */
export function useRemind() {
  const client = useQueryClient()
  return useMutation<StrategyRemind, ApiProblem, string>({
    mutationFn: async (personId) =>
      unwrap(await api.POST('/strategy-meeting/updates/remind', { body: { person_id: personId } })),
    onSettled: () => {
      // Reminded, or someone else reminded them first: the rows and the tile read again.
      void client.invalidateQueries({ queryKey: updatesKeys.team() })
      void client.invalidateQueries({ queryKey: updatesKeys.mine() })
    },
  })
}
