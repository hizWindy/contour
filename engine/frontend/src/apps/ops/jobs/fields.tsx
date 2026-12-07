/**
 * The small fields of a job's forms (PLAN-V35 T4-3): a text box, an amount, a day, a longer note
 * and a pick of one, each with its label above it, its help under it and its error in words
 * (DESIGN.md "Forms"). A field's error is tied to it, so a screen reader hears it with the field.
 */
import { useId, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'
import { CANCEL, SAVE, SAVING } from './words'

export type Errors = Readonly<Record<string, string | undefined>>

/** 16px text on a touch screen, so an iPhone doesn't zoom in on focus. */
const TOUCH_TEXT = 'touch:text-body max-sm:text-body'

interface BoxProps {
  label: string
  help?: string
  error?: string
  className?: string
}

function Box({
  id,
  label,
  help,
  error,
  className,
  children,
}: BoxProps & { id: string; children: ReactNode }) {
  return (
    <Field data-invalid={error ? true : undefined} className={cn('gap-1.5', className)}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      {children}
      {help && !error ? <FieldDescription id={`${id}-help`}>{help}</FieldDescription> : null}
      {error ? <FieldError id={`${id}-error`}>{error}</FieldError> : null}
    </Field>
  )
}

function described(id: string, help: string | undefined, error: string | undefined) {
  return error ? `${id}-error` : help ? `${id}-help` : undefined
}

export function TextField({
  value,
  onChange,
  maxLength,
  inputMode,
  placeholder,
  autoFocus,
  ...box
}: BoxProps & {
  value: string
  onChange: (value: string) => void
  maxLength?: number
  inputMode?: 'text' | 'decimal' | 'numeric'
  placeholder?: string
  autoFocus?: boolean
}) {
  const id = useId()
  return (
    <Box id={id} {...box}>
      <Input
        id={id}
        value={value}
        maxLength={maxLength}
        inputMode={inputMode}
        placeholder={placeholder}
        autoComplete="off"
        // The first field of a form the person just opened.
        autoFocus={autoFocus}
        aria-invalid={box.error ? true : undefined}
        aria-describedby={described(id, box.help, box.error)}
        className={cn(TOUCH_TEXT, inputMode && inputMode !== 'text' && 'tabular-nums')}
        onChange={(event) => {
          onChange(event.target.value)
        }}
      />
    </Box>
  )
}

/** A day, picked with the browser's own date box: it works by keyboard and on a phone. */
export function DayField({
  value,
  onChange,
  max,
  autoFocus,
  ...box
}: BoxProps & {
  /** `YYYY-MM-DD`, or empty for no day. */
  value: string
  onChange: (value: string) => void
  /** The last day that can be picked. */
  max?: string
  autoFocus?: boolean
}) {
  const id = useId()
  return (
    <Box id={id} {...box}>
      <Input
        id={id}
        type="date"
        value={value}
        max={max}
        autoFocus={autoFocus}
        aria-invalid={box.error ? true : undefined}
        aria-describedby={described(id, box.help, box.error)}
        className={cn(TOUCH_TEXT, 'w-44 tabular-nums max-sm:w-full')}
        onChange={(event) => {
          onChange(event.target.value)
        }}
      />
    </Box>
  )
}

export function NoteField({
  value,
  onChange,
  maxLength,
  rows = 3,
  autoFocus,
  ...box
}: BoxProps & {
  value: string
  onChange: (value: string) => void
  maxLength: number
  rows?: number
  autoFocus?: boolean
}) {
  const id = useId()
  return (
    <Box id={id} {...box}>
      <Textarea
        id={id}
        value={value}
        rows={rows}
        maxLength={maxLength}
        autoFocus={autoFocus}
        aria-invalid={box.error ? true : undefined}
        aria-describedby={described(id, box.help, box.error)}
        className={TOUCH_TEXT}
        onChange={(event) => {
          onChange(event.target.value)
        }}
      />
    </Box>
  )
}

export interface Choice {
  value: string
  label: string
}

export function PickField({
  value,
  onChange,
  choices,
  ...box
}: BoxProps & {
  value: string
  onChange: (value: string) => void
  choices: readonly Choice[]
}) {
  const id = useId()
  const picked = choices.find((choice) => choice.value === value)
  return (
    <Box id={id} {...box}>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger
          id={id}
          aria-invalid={box.error ? true : undefined}
          aria-describedby={described(id, box.help, box.error)}
          className="w-full"
        >
          <SelectValue>{picked?.label ?? ''}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          {choices.map((choice) => (
            <SelectItem key={choice.value} value={choice.value}>
              {choice.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Box>
  )
}

/** Save and Cancel under a form. Save is not the panel's Navy button: that one is the stage move. */
export function FormButtons({
  saving,
  onCancel,
  saveLabel = SAVE,
  navy = false,
}: {
  saving: boolean
  onCancel: () => void
  saveLabel?: string
  /** A dialog's own main button. */
  navy?: boolean
}) {
  return (
    <div className="flex flex-wrap gap-2">
      <Button
        type="submit"
        variant={navy ? 'default' : 'outline'}
        className="touch:h-11"
        aria-disabled={saving || undefined}
      >
        {saving ? SAVING : saveLabel}
      </Button>
      <Button
        type="button"
        variant="ghost"
        className="touch:h-11"
        disabled={saving}
        onClick={onCancel}
      >
        {CANCEL}
      </Button>
    </div>
  )
}
