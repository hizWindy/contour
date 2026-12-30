/**
 * A project's panel as Actions, Status updates and Minutes open it (PLAN-V40 choice 43): the same
 * panel as Key projects', loaded only when a name is first pressed (`panel-host.tsx`). It reads
 * the Key projects list for what the panel takes from it: the day, the sections' names, and the
 * project's row to show at once. A project that's off the list says so in plain words.
 */
import { useKeyProjects } from '@/api/hooks/strategy-projects'
import { useCanWrite } from '@/auth/can'
import { RUN_TICK } from '../names'
import { findProject } from './model'
import { ProjectPanel } from './panel'

export interface PanelAnywhereProps {
  /** The open project's id, from the address. */
  projectId: string | null
  onClose: () => void
  /** Where the focus goes as it closes: the name that opened it. */
  returnFocus: () => HTMLElement | null
}

export default function PanelAnywhere({ projectId, onClose, returnFocus }: PanelAnywhereProps) {
  const list = useKeyProjects().data
  const canRun = useCanWrite(RUN_TICK)
  return (
    <ProjectPanel
      projectId={projectId}
      start={findProject(list, projectId)}
      list={list}
      canRun={canRun}
      onClose={onClose}
      returnFocus={returnFocus}
    />
  )
}
