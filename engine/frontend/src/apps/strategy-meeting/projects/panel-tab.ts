/**
 * A project's panel in the address (PLAN-V40 choices 41 and 43): `?project=<id>` opens it, on Key
 * projects and on Actions, Status updates and Minutes, and `?panel=actions`, `?panel=meetings` or
 * `?panel=win-plan` is its tab, so Back, a link and a reload keep it. Status is the panel's own,
 * and leaves the address. Its own small file: a page reads the address without the panel's code.
 */
export const PANEL_TABS = ['status', 'actions', 'meetings', 'win-plan'] as const
export type PanelTab = (typeof PANEL_TABS)[number]

export const PROJECT_PARAM = 'project'
export const PANEL_PARAM = 'panel'

export function asPanelTab(value: string | null): PanelTab {
  return PANEL_TABS.find((tab) => tab === value) ?? 'status'
}

export function readPanelTab(params: URLSearchParams): PanelTab {
  return asPanelTab(params.get(PANEL_PARAM))
}

/** The address with the panel on this tab, keeping what else it holds. */
export function writePanelTab(params: URLSearchParams, tab: PanelTab): URLSearchParams {
  const out = new URLSearchParams(params)
  if (tab === 'status') out.delete(PANEL_PARAM)
  else out.set(PANEL_PARAM, tab)
  return out
}

/** The address with this project's panel open. `keepTab`: a step to the next project keeps it. */
export function openPanel(
  params: URLSearchParams,
  id: string,
  { keepTab = false } = {},
): URLSearchParams {
  const out = new URLSearchParams(params)
  out.set(PROJECT_PARAM, id)
  if (!keepTab) out.delete(PANEL_PARAM)
  return out
}

/** The address with no panel: the project and its tab both go. */
export function closePanel(params: URLSearchParams): URLSearchParams {
  const out = new URLSearchParams(params)
  out.delete(PROJECT_PARAM)
  out.delete(PANEL_PARAM)
  return out
}
