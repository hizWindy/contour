/**
 * Ops' own entry in Ctrl+K (PLAN-V35 "How each part touches the other tabs"): "Add a job", which
 * opens the Jobs page with the form open. Only for someone who may change jobs: not without the
 * Ops tick, and not a Viewer. Loaded late, with the menu (`module.tsx`).
 */
import { Plus } from 'lucide-react'
import { useCanWrite } from '@/auth/can'
import { CommandItem } from '@/components/ui/command'
import type { CommandsProps } from '@/shell/nav'
import { ADD_A_JOB, ADD_JOB_HREF } from './names'

export default function OpsCommands({ go }: CommandsProps) {
  if (!useCanWrite('ops.jobs')) return null
  return (
    <CommandItem
      value={ADD_A_JOB}
      keywords={['new job', 'job', 'ops', 'fit-out', 'by hand']}
      onSelect={() => {
        go(ADD_JOB_HREF)
      }}
    >
      <Plus aria-hidden="true" />
      {ADD_A_JOB}
    </CommandItem>
  )
}
