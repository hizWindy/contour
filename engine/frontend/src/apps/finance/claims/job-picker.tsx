/**
 * The claim's client job (PLAN-V35 T2-3, choice 14): Ops jobs first, then HubSpot companies from
 * our copy, then "No client (office cost)", as the server lists them (`GET /finance/jobs`).
 *
 * - **Closed,** it is one line: the picked job and "Change". A new claim starts on "No client".
 * - **Open,** it is a search box with the picks under it, in the form itself, not a popover: on a
 *   phone the keyboard leaves no room for one. Typing asks the server 250ms after the last key,
 *   from two letters; under two, only the picks that need no word show. The arrows move, Enter
 *   picks, and Esc closes it with the pick as it was.
 * - **Only what the server listed can be picked:** the claim keeps the job's kind and id, and the
 *   server reads its name from its own copy.
 */
import { Building2, Check, HardHat, Minus, type LucideIcon } from 'lucide-react'
import { useId, useRef, useState } from 'react'
import { JOB_SEARCH_MIN, useJobPicks, type JobKind, type JobPick } from '@/api/hooks/finance'
import { Button } from '@/components/ui/button'
import {
  Command,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command'
import { useDebounced } from '@/hooks/useDebounced'
import {
  JOB_CHANGE,
  JOB_FAILED,
  JOB_GROUPS,
  JOB_HINT,
  JOB_LABEL,
  JOB_LOADING,
  JOB_NONE_FOUND,
  JOB_SEARCH,
} from '../words'
import type { PickedJob } from './form-value'

/** A typed search waits this long after the last key (DESIGN.md "Speed"). */
const SETTLE_MS = 250

const KIND_ICONS: Readonly<Record<JobKind, LucideIcon>> = {
  ops_job: HardHat,
  hubspot_company: Building2,
  none: Minus,
}

const KINDS: readonly JobKind[] = ['ops_job', 'hubspot_company', 'none']

function same(pick: JobPick, picked: PickedJob): boolean {
  return pick.kind === picked.kind && (pick.id ?? null) === picked.id
}

export interface JobPickerProps {
  value: PickedJob
  onChange: (job: PickedJob) => void
  disabled?: boolean
}

export function JobPicker({ value, onChange, disabled = false }: JobPickerProps) {
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const labelId = useId()
  const change = useRef<HTMLButtonElement>(null)
  const settled = useDebounced(text, SETTLE_MS)
  const picks = useJobPicks(settled, open)
  // While the typed word hasn't settled, or its answer is on its way, the list is the last one.
  const waiting = text.trim() !== settled.trim() || picks.isFetching
  const found = picks.data?.picks ?? []
  const typed = text.trim().length >= JOB_SEARCH_MIN

  const close = (): void => {
    setOpen(false)
    setText('')
    // Back to the line's button, so the keyboard carries on from where it was.
    requestAnimationFrame(() => change.current?.focus())
  }

  const Icon = KIND_ICONS[value.kind]
  if (!open) {
    return (
      <div data-slot="job-picker" className="flex flex-col gap-1.5">
        <span id={labelId} className="text-ui font-semibold text-foreground">
          {JOB_LABEL}
        </span>
        <div className="flex min-h-9 items-center justify-between gap-3 rounded-lg border border-input bg-card py-1 pr-1 pl-3 touch:min-h-11">
          <span className="flex min-w-0 items-center gap-2 text-ui text-foreground">
            <Icon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
            <span className="min-w-0 break-words" aria-labelledby={labelId}>
              {value.label}
            </span>
          </span>
          <Button
            ref={change}
            type="button"
            variant="ghost"
            size="sm"
            disabled={disabled}
            aria-label={JOB_CHANGE}
            onClick={() => {
              setOpen(true)
            }}
          >
            Change
          </Button>
        </div>
      </div>
    )
  }

  return (
    <div data-slot="job-picker" className="flex flex-col gap-1.5">
      <span id={labelId} className="text-ui font-semibold text-foreground">
        {JOB_LABEL}
      </span>
      <Command
        shouldFilter={false}
        label={JOB_LABEL}
        className="rounded-lg border border-input bg-card"
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            // Only this box closes: the form around it stays open.
            event.preventDefault()
            event.stopPropagation()
            close()
          }
        }}
      >
        <CommandInput
          autoFocus
          placeholder={JOB_SEARCH}
          value={text}
          className="touch:text-body"
          onValueChange={setText}
        />
        <CommandList aria-label={JOB_LABEL} className="max-h-60">
          {picks.isError ? (
            <p role="status" className="px-3 py-3 text-ui text-muted-foreground">
              {JOB_FAILED}
            </p>
          ) : found.length === 0 ? (
            <p role="status" className="px-3 py-3 text-ui text-muted-foreground">
              {waiting ? JOB_LOADING : JOB_NONE_FOUND}
            </p>
          ) : (
            KINDS.map((kind) => {
              const group = found.filter((pick) => pick.kind === kind)
              if (group.length === 0) return null
              const GroupIcon = KIND_ICONS[kind]
              return (
                <CommandGroup key={kind} heading={JOB_GROUPS[kind]}>
                  {group.map((pick) => {
                    const on = same(pick, value)
                    return (
                      <CommandItem
                        key={`${pick.kind}:${pick.id ?? ''}`}
                        value={`${pick.kind}:${pick.id ?? ''}`}
                        className="touch:min-h-11"
                        onSelect={() => {
                          onChange({ kind: pick.kind, id: pick.id ?? null, label: pick.label })
                          close()
                        }}
                      >
                        <GroupIcon aria-hidden="true" className="text-muted-foreground" />
                        <span className="flex min-w-0 flex-1 flex-col">
                          <span className="break-words">{pick.label}</span>
                          {pick.detail ? (
                            <span className="text-caption text-muted-foreground">
                              {pick.detail}
                            </span>
                          ) : null}
                        </span>
                        {on ? (
                          <>
                            <Check aria-hidden="true" />
                            <span className="sr-only">, picked</span>
                          </>
                        ) : null}
                      </CommandItem>
                    )
                  })}
                </CommandGroup>
              )
            })
          )}
        </CommandList>
      </Command>
      {!typed ? <p className="text-caption text-muted-foreground">{JOB_HINT}</p> : null}
    </div>
  )
}
