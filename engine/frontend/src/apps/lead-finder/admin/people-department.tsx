/**
 * Department, the list under Role in Add a person and in Edit person (1 Jan 2027, Al-khair's ask;
 * waiting for his look). Picking one sets the person's ticks (`auth/departments.ts`), and a tick can
 * still be changed after. An Admin has every tick, so for them it is only a label.
 */
import { useState } from 'react'
import { DEPARTMENTS, type Department } from '@/auth/departments'
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'

// --- Words ----------------------------------------------------------------------------------------

export const DEPARTMENT = 'Department'
const PICK = 'Pick a department'
const NO_DEPARTMENT = 'No department'
const SETS_TICKS = 'Picking one sets their ticks. You can change them after.'
const ONLY_A_LABEL = 'An Admin has every tick, so this is only a label.'
const YOURS = 'The Platform admin has every tick, so this is only a label.'

function hint(role: string): string {
  if (role === 'platform_admin') return YOURS
  return role === 'admin' ? ONLY_A_LABEL : SETS_TICKS
}

// --- The list -------------------------------------------------------------------------------------

/** The list's own value for "No department": a select can't hold an empty one. */
const NONE = 'none'

export function DepartmentField({
  id,
  role,
  value,
  busy = false,
  onPick,
}: {
  id: string
  role: string
  value: Department | null
  /** A change is saving: the list stays shut and keeps the focus, as the Role list does. */
  busy?: boolean
  onPick: (department: Department | null) => void
}) {
  const [open, setOpen] = useState(false)
  return (
    <Field>
      <FieldLabel htmlFor={id}>{DEPARTMENT}</FieldLabel>
      <Select
        value={value ?? ''}
        open={open}
        onOpenChange={(next) => {
          if (next && busy) return
          setOpen(next)
        }}
        onValueChange={(next) => {
          if (busy) return
          const picked = DEPARTMENTS.find((item) => item.key === next)?.key ?? null
          if (picked !== value) onPick(picked)
        }}
      >
        <SelectTrigger
          id={id}
          className="w-full aria-disabled:opacity-50"
          aria-disabled={busy || undefined}
          aria-describedby={`${id}-hint`}
        >
          <SelectValue placeholder={PICK} />
        </SelectTrigger>
        <SelectContent>
          {DEPARTMENTS.map((item) => (
            <SelectItem key={item.key} value={item.key}>
              {item.label}
            </SelectItem>
          ))}
          {value ? <SelectItem value={NONE}>{NO_DEPARTMENT}</SelectItem> : null}
        </SelectContent>
      </Select>
      <FieldDescription id={`${id}-hint`}>{hint(role)}</FieldDescription>
    </Field>
  )
}
