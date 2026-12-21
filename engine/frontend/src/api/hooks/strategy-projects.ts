/**
 * Key projects (PLAN-V38 Part 2): the list, a project's panel, the list's pop-ups (Set up, Add and
 * Meeting settings) and the export, under `/strategy-meeting`. A file of its own, so the lanes that
 * build the tab's other pages never edit the same file (`strategy-meeting.ts`).
 *
 * - **Reads are free:** Contour HQ's own tables and its copy of HubSpot. No AI and no HubSpot
 *   request. AI's questions on Talk about these first were written ahead.
 * - **Either tick reads** the list, a panel, the settings and the export. Set up, Add, the deals to
 *   add and saving the settings are the Run tick's. A rep moves or takes off only their own project.
 * - **A change sends the version last read.** Someone else's change meanwhile is 409
 *   `project_changed`: the list and the panel are read again, and the page says so.
 * - Every key starts with `strategy-meeting`, so a change reads the tab's counts (the Now tile, the
 *   menu and Home's card) again with it.
 * - **Part 6's texts come with the panel** (T6-1, T6-2, T6-4): the win plan, the handover note and
 *   the news, all written ahead, so opening a panel never asks AI. A handover note still being
 *   written reads the panel again every few seconds until it is there. Its edit sends the version
 *   last read: someone else's save meanwhile is 409 `handover_changed`.
 * - **A project's past** (PLAN-V40 T6-2 and T6-3): its actions from every meeting and its meetings,
 *   for the panel's Actions and Meetings tabs. Two reads of their own, asked for only when their
 *   tab opens, so the panel opens as quickly as before. A project that was taken off the list
 *   still reads them.
 */
import {
  keepPreviousData,
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query'
import { api, unwrap, type ApiProblem } from '../client'
import type { Schemas } from '../types'
import { strategyKeys } from './strategy-meeting'

export type StrategyProjects = Schemas['StrategyProjectsOut']
export type StrategyProject = Schemas['StrategyProjectOut']
export type StrategyGroup = Schemas['StrategyGroupOut']
export type StrategySection = Schemas['StrategySectionOut']
export type StrategySectionKey = StrategySection['key']
export type StrategyQuarter = Schemas['StrategyQuarterOut']
export type StrategyCard = Schemas['StrategyCardOut']
export type StrategyReason = Schemas['StrategyReasonOut']
export type StrategyChanges = Schemas['StrategyChangesOut']
export type StrategyChange = Schemas['StrategyChangeOut']
export type StrategyRep = Schemas['StrategyRepOut']
export type StrategyProjectPanel = Schemas['StrategyProjectPanelOut']
export type StrategySource = Schemas['StrategySourceOut']
export type StrategyHistory = Schemas['StrategyHistoryOut']
export type StrategyProjectState = Schemas['StrategyProjectStateOut']
export type StrategyDeal = Schemas['StrategyDealOut']
export type StrategySuggested = Schemas['StrategySuggestedOut']
export type StrategyDeals = Schemas['StrategyDealsOut']
export type StrategySetUp = Schemas['StrategySetUpOut']
export type StrategyProjectAdd = Schemas['StrategyProjectAddIn']
export type StrategyProjectMove = Schemas['StrategyProjectMoveIn']
export type StrategyMeetingSettings = Schemas['StrategyMeetingSettingsOut']
export type StrategyMeetingSettingsSave = Schemas['StrategyMeetingSettingsIn']
export type StrategyMinutesPeople = Schemas['StrategyMinutesPeopleOut']
export type StrategyGroupKey = StrategyProject['group']
export type StrategyWinPlan = Schemas['StrategyWinPlanOut']
export type StrategyWinPlanLine = Schemas['StrategyWinPlanLineOut']
export type StrategyResearch = Schemas['StrategyResearchOut']
export type StrategyHandover = Schemas['StrategyHandoverOut']
export type StrategyHandoverSave = Schemas['StrategyHandoverIn']
export type StrategyNews = Schemas['StrategyNewsOut']
export type StrategyNewsItem = Schemas['StrategyNewsItemOut']
export type StrategyProjectActions = Schemas['StrategyProjectActionsOut']
export type StrategyProjectMeetings = Schemas['StrategyProjectMeetingsOut']
export type StrategyProjectMeeting = Schemas['StrategyProjectMeetingOut']
export type StrategyAgreedAction = Schemas['StrategyProjectAgreedActionOut']
export type StrategyAgreedChange = Schemas['StrategyProjectAgreedChangeOut']
export type StrategyProjectNote = Schemas['StrategyProjectNoteOut']

export const projectsKeys = {
  all: [...strategyKeys.all, 'projects'] as const,
  list: () => [...strategyKeys.all, 'projects', 'list'] as const,
  panel: (id: string) => [...strategyKeys.all, 'projects', 'panel', id] as const,
  /** A project's actions from every meeting: the panel's Actions tab. */
  past: (id: string) => [...strategyKeys.all, 'projects', 'past', id] as const,
  pastActions: (id: string) => [...strategyKeys.all, 'projects', 'past', id, 'actions'] as const,
  pastMeetings: (id: string, limit: number) =>
    [...strategyKeys.all, 'projects', 'past', id, 'meetings', limit] as const,
  suggested: () => [...strategyKeys.all, 'projects', 'suggested'] as const,
  deals: (words: string) => [...strategyKeys.all, 'projects', 'deals', words] as const,
  settings: () => [...strategyKeys.all, 'settings'] as const,
  minutesPeople: () => [...strategyKeys.all, 'settings', 'people'] as const,
}

export function projectsQueryOptions() {
  return queryOptions({
    queryKey: projectsKeys.list(),
    queryFn: async ({ signal }): Promise<StrategyProjects> =>
      unwrap(await api.GET('/strategy-meeting/projects', { signal })),
  })
}

export function projectPanelQueryOptions(id: string) {
  return queryOptions({
    queryKey: projectsKeys.panel(id),
    queryFn: async ({ signal }): Promise<StrategyProjectPanel> =>
      unwrap(
        await api.GET('/strategy-meeting/projects/{project_id}', {
          params: { path: { project_id: id } },
          signal,
        }),
      ),
  })
}

/** The list, its tiles and its cards. */
export function useKeyProjects() {
  return useQuery(projectsQueryOptions())
}

/** A handover note being written (T6-2): the panel is read again this often until it is there. */
export const HANDOVER_POLL_MS = 3000

/** How soon to read a panel again: only while its handover note is being written. */
export function handoverPollMs(panel: StrategyProjectPanel | undefined): number | false {
  return panel?.handover?.state === 'writing' ? HANDOVER_POLL_MS : false
}

/** One project's panel. `id` null: none is open. */
export function useProjectPanel(id: string | null) {
  return useQuery({
    ...projectPanelQueryOptions(id ?? ''),
    enabled: id !== null,
    refetchInterval: (query) => handoverPollMs(query.state.data),
  })
}

/** The most actions the panel's Actions tab asks for. The Actions page has the rest. */
export const PROJECT_ACTIONS_LIMIT = 100

/**
 * A project's actions from every meeting, the open ones first (the panel's Actions tab). Each row
 * is the Actions page's own. Every answer is a fresh copy (`structuralSharing` off): a tick that
 * the server refused is then drawn open again, as the answer says. `enabled`: once the tab opens.
 */
export function useProjectActions(id: string | null, enabled = true) {
  return useQuery({
    queryKey: projectsKeys.pastActions(id ?? ''),
    queryFn: async ({ signal }): Promise<StrategyProjectActions> =>
      unwrap(
        await api.GET('/strategy-meeting/projects/{project_id}/actions', {
          params: { path: { project_id: id ?? '' }, query: { limit: PROJECT_ACTIONS_LIMIT } },
          signal,
        }),
      ),
    enabled: id !== null && enabled,
    structuralSharing: false,
  })
}

/**
 * The meetings that had a note, an action or a change for a project, the newest first (the panel's
 * Meetings tab): the newest `limit`. The ones shown stay while more come ("Show all").
 */
export function useProjectMeetings(id: string | null, limit: number, enabled = true) {
  return useQuery({
    queryKey: projectsKeys.pastMeetings(id ?? '', limit),
    queryFn: async ({ signal }): Promise<StrategyProjectMeetings> =>
      unwrap(
        await api.GET('/strategy-meeting/projects/{project_id}/meetings', {
          params: { path: { project_id: id ?? '' }, query: { limit } },
          signal,
        }),
      ),
    enabled: id !== null && enabled,
    placeholderData: (previous) => (previous?.project.id === id ? previous : undefined),
  })
}

/** Set up Key projects' suggested first list. `enabled`: once the pop-up is open. */
export function useSuggestedDeals(enabled: boolean) {
  return useQuery({
    queryKey: projectsKeys.suggested(),
    queryFn: async ({ signal }): Promise<StrategySuggested> =>
      unwrap(await api.GET('/strategy-meeting/projects/suggested', { signal })),
    enabled,
  })
}

/**
 * Open deals to add, by the words typed (already waited on). No words: the biggest. The last
 * answer stays while the next one comes, so the list never blinks empty.
 */
export function useDealsToAdd(words: string, enabled: boolean) {
  return useQuery({
    queryKey: projectsKeys.deals(words),
    queryFn: async ({ signal }): Promise<StrategyDeals> =>
      unwrap(
        await api.GET('/strategy-meeting/projects/deals', {
          params: { query: words ? { q: words } : {} },
          signal,
        }),
      ),
    enabled,
    placeholderData: keepPreviousData,
  })
}

/** The meeting's settings. `enabled`: once the pop-up is open. */
export function useMeetingSettings(enabled: boolean) {
  return useQuery({
    queryKey: projectsKeys.settings(),
    queryFn: async ({ signal }): Promise<StrategyMeetingSettings> =>
      unwrap(await api.GET('/strategy-meeting/settings', { signal })),
    enabled,
  })
}

/**
 * Who can get the minutes, for Meeting settings' "Who also gets the minutes": every active account
 * with a Contour address, by name. The Run tick reads it, a Viewer's too.
 */
export function useMinutesPeople(enabled: boolean) {
  return useQuery({
    queryKey: projectsKeys.minutesPeople(),
    queryFn: async ({ signal }): Promise<StrategyMinutesPeople> =>
      unwrap(await api.GET('/strategy-meeting/settings/people', { signal })),
    enabled,
  })
}

/**
 * After a change: the list, the panels, the Now tile, the menu's count and Home's card. Add's own
 * search keeps its rows (`keepSearch`), so a deal just added still says "Added" in place; the next
 * search reads afresh.
 */
export function projectsChanged(client: QueryClient, { keepSearch = false } = {}): void {
  const search = projectsKeys.deals('').slice(0, -1)
  void client.invalidateQueries({
    queryKey: strategyKeys.all,
    predicate: (query) =>
      !keepSearch || !search.every((part, index) => query.queryKey[index] === part),
  })
}

/** Puts the picked deals on the list, all or none. */
export function useSetUpProjects() {
  const client = useQueryClient()
  return useMutation<StrategySetUp, ApiProblem, StrategyProjectAdd[]>({
    mutationFn: async (deals) =>
      unwrap(await api.POST('/strategy-meeting/projects/set-up', { body: { deals } })),
    onSuccess: () => {
      projectsChanged(client)
    },
  })
}

/** Adds one open deal, or brings back one taken off (its history comes with it). */
export function useAddProject() {
  const client = useQueryClient()
  return useMutation<StrategyProjectState, ApiProblem, StrategyProjectAdd>({
    mutationFn: async (deal) =>
      unwrap(await api.POST('/strategy-meeting/projects', { body: deal })),
    onSuccess: () => {
      projectsChanged(client, { keepSearch: true })
    },
  })
}

/**
 * The Undo of "Take it off the list" (PLAN-V40 T6-7), from outside a screen: the toast's Undo is
 * pressed after the panel has gone (a mutation's own callbacks never run once its screen has gone).
 * The same row comes back, with who added it and when, by the version the take off gave. One that
 * is on the list already (Undo twice, or someone added it back) is done: the answer is the project
 * as it is. The list reads again whatever the answer.
 */
export async function restoreProject(
  client: QueryClient,
  { id, version }: TakeOffInput,
): Promise<StrategyProjectState> {
  try {
    return unwrap(
      await api.POST('/strategy-meeting/projects/{project_id}/restore', {
        params: { path: { project_id: id } },
        body: { version },
      }),
    )
  } finally {
    projectsChanged(client)
  }
}

/**
 * The take off, from outside a screen (PLAN-V40 choices 38 and 39): the Undo of an add's message,
 * and "Take it off the list" at the panel's top, whose panel closes as the project goes. The list
 * reads again whatever the answer: a 409 means someone changed the project meanwhile. Add's own
 * search keeps its rows with `keepSearch`, as `projectsChanged` does.
 */
export async function takeProjectOff(
  client: QueryClient,
  { id, version }: TakeOffInput,
  { keepSearch = false } = {},
): Promise<StrategyProjectState> {
  try {
    return unwrap(
      await api.DELETE('/strategy-meeting/projects/{project_id}', {
        params: { path: { project_id: id }, query: { version } },
      }),
    )
  } finally {
    projectsChanged(client, { keepSearch })
  }
}

export interface MoveProjectInput {
  id: string
  body: StrategyProjectMove
}

/** Changes a project's group, Focus follow-up or rating, with the version last read. */
export function useMoveProject() {
  const client = useQueryClient()
  return useMutation<StrategyProjectState, ApiProblem, MoveProjectInput>({
    mutationFn: async ({ id, body }) =>
      unwrap(
        await api.PATCH('/strategy-meeting/projects/{project_id}', {
          params: { path: { project_id: id } },
          body,
        }),
      ),
    // A 409 too: someone changed it meanwhile, so the page reads it again.
    onSettled: () => {
      projectsChanged(client)
    },
  })
}

export interface TakeOffInput {
  id: string
  version: number
}

/** Takes a project off the list. Its history stays, and adding the deal again brings it back. */
export function useTakeOffProject() {
  const client = useQueryClient()
  return useMutation<StrategyProjectState, ApiProblem, TakeOffInput>({
    mutationFn: async ({ id, version }) =>
      unwrap(
        await api.DELETE('/strategy-meeting/projects/{project_id}', {
          params: { path: { project_id: id }, query: { version } },
        }),
      ),
    onSettled: () => {
      projectsChanged(client)
    },
  })
}

export interface SaveHandoverInput {
  /** The project's id. */
  id: string
  body: StrategyHandoverSave
}

/**
 * Saves a person's edit of a handover note (T6-2), with the version last read. The panel shows the
 * saved note at once. A failed save reads the panel again: someone else saved first (409
 * `handover_changed`), it moved back to BD, or it went off the list.
 */
export function useSaveHandover() {
  const client = useQueryClient()
  return useMutation<StrategyHandover, ApiProblem, SaveHandoverInput>({
    mutationFn: async ({ id, body }) =>
      unwrap(
        await api.PUT('/strategy-meeting/projects/{project_id}/handover', {
          params: { path: { project_id: id } },
          body,
        }),
      ),
    onSuccess: (saved, { id }) => {
      client.setQueryData<StrategyProjectPanel>(projectsKeys.panel(id), (panel) =>
        panel ? { ...panel, handover: saved } : panel,
      )
    },
    onError: (_problem, { id }) => {
      void client.invalidateQueries({ queryKey: projectsKeys.panel(id) })
    },
  })
}

/** Saves the meeting's own settings, all or none: every field each time. */
export function useSaveMeetingSettings() {
  const client = useQueryClient()
  return useMutation<StrategyMeetingSettings, ApiProblem, StrategyMeetingSettingsSave>({
    mutationFn: async (body) => unwrap(await api.PUT('/strategy-meeting/settings', { body })),
    onSuccess: (saved) => {
      client.setQueryData(projectsKeys.settings(), saved)
      // The next meeting may have moved: the list's line, the Now tile and Today follow it.
      projectsChanged(client)
    },
  })
}

/** The export's file, and its name from the answer ("key-projects-2026-12-21.xlsx"). */
export interface ProjectsFile {
  blob: Blob
  filename: string
}

const FILE_NAME = /filename="([\w.-]+)"/

/**
 * The whole list as an Excel file (PLAN-V40 choice 47), never cached. It comes as the bytes the
 * server sent, so the file opens in Excel as it was made. Throws the `ApiProblem`.
 */
export async function fetchProjectsFile(fallbackName: string): Promise<ProjectsFile> {
  const result = await api.GET('/strategy-meeting/projects/export', { parseAs: 'blob' })
  const named = FILE_NAME.exec(result.response.headers.get('content-disposition') ?? '')?.[1]
  return { blob: unwrap(result), filename: named ?? fallbackName }
}
