/**
 * Edit, for one update (PLAN-V38 T3-3, the prototype's "Edit the update"): a pop-up in the middle
 * on a laptop and a tablet (768px), and a sheet from the bottom on a phone. It holds:
 *
 * - **The update's words,** with what is there now and "Use this instead", and "Back to the AI's
 *   draft" once they differ from it.
 * - **The next action:** what, by when and who, or "No next action" (then the three are off, and
 *   a save keeps none, never the draft's).
 * - **The deal:** its place on the list (with "Take it off the list"), Strategy by (BD only),
 *   Contract by and Rating, with one line saying which of them go to HubSpot.
 *
 * Nothing leaves here: "Save changes" keeps the change in Contour HQ, and it goes with the save
 * (the form's last line says so). Only what the person changed is sent (`edit-body.ts`).
 */
import { useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import {
  useEditUpdate,
  type StrategyPerson,
  type StrategyUpdate,
  type StrategyUpdatePlace,
} from '@/api/hooks/strategy-updates'
import { BottomSheet } from '@/components/bottom-sheet/bottom-sheet'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { melbourneDate } from '@/lib/format'
import { cn } from '@/lib/utils'
import { editBody, formOf, type EditForm, type Place } from './edit-body'
import {
  BACK_TO_AI_DRAFT,
  BACK_TO_DRAFT,
  BUSINESS_DEVELOPMENT,
  BY_WHEN,
  CANCEL,
  CLIENT_RELATIONS,
  CONTRACT_BY,
  dealPlacesLine,
  EDIT_THE_UPDATE,
  editFootLine,
  fillHelp,
  FOCUS_FOLLOW_UP,
  LIST_IN_HUBSPOT,
  NEXT_ACTION,
  NO_NEXT_ACTION,
  NOBODY_PICKED,
  NOT_SET,
  nowHead,
  PLACE_ON_THE_LIST,
  RATING,
  SAVE_CHANGES,
  SAVING_CHANGES,
  STATUS_UPDATE,
  STRATEGY_BY,
  TAKE_IT_OFF,
  THE_DEAL,
  USE_THIS_INSTEAD,
  WHAT,
  WHO,
  WRITE_THE_UPDATE,
  YOU,
} from './words'

const TOUCH_TEXT = 'touch:text-body max-sm:text-body'
/**
 * A busy Save keeps the focus (DESIGN.md "A busy button keeps the focus"): dimmed and marked off
 * with `aria-disabled` while the save is on its way, never `disabled`.
 */
const WAITS = 'aria-disabled:opacity-50'
const NOBODY = 'nobody'
const PLACES: readonly { value: Place; label: string }[] = [
  { value: 'bd', label: BUSINESS_DEVELOPMENT },
  { value: 'focus', label: FOCUS_FOLLOW_UP },
  { value: 'cr', label: CLIENT_RELATIONS },
  { value: 'off', label: TAKE_IT_OFF },
]
const RATINGS = ['5', '4', '3', '2', '1'] as const

export interface EditUpdateProps {
  /** The card to edit, as the page has it now. Open while it is set. */
  card: StrategyUpdate | null
  places: readonly StrategyUpdatePlace[]
  /** Who a next action may go to: the team, and me first. */
  people: readonly StrategyPerson[]
  me: StrategyPerson | null
  phone: boolean
  onClose: () => void
  /** The change is kept: the card as the server gave it back. */
  onSaved: (card: StrategyUpdate) => void
  /** Where the focus goes back to as it closes: the Edit that opened it. */
  returnFocus?: () => HTMLElement | null
}

function the(company: StrategyUpdate): string {
  return company.company_name ?? company.deal_name
}

/** One labelled box: a field's label over it, and its help or its problem under it. */
function Box({
  id,
  label,
  help,
  children,
  className,
}: {
  id: string
  label: string
  help?: ReactNode
  children: ReactNode
  className?: string
}) {
  return (
    <Field className={cn('gap-1.5', className)}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      {children}
      {help ? <FieldDescription id={`${id}-help`}>{help}</FieldDescription> : null}
    </Field>
  )
}

function EditFormBody({
  card,
  places,
  people,
  me,
  phone,
  onClose,
  onSaved,
  textRef,
}: Omit<EditUpdateProps, 'card'> & {
  card: StrategyUpdate
  textRef: React.RefObject<HTMLTextAreaElement | null>
}) {
  const today = melbourneDate()
  const [start] = useState<EditForm>(() => formOf(card, me))
  const [form, setForm] = useState<EditForm>(start)
  const [problem, setProblem] = useState<string | null>(null)
  const edit = useEditUpdate()
  /** A save is on its way: a second Save, or Enter in a box, sends nothing. */
  const going = useRef(false)
  const id = useId()
  const set = (change: Partial<EditForm>) => {
    setForm((before) => ({ ...before, ...change }))
    setProblem(null)
  }
  const listInHubSpot = places.some((place) => place.field === 'list' && place.where === 'hubspot')
  const statusInHubSpot = places.some(
    (place) => place.field === 'status' && place.where === 'hubspot',
  )
  const ai = card.draft.by === 'ai'
  const draftText = card.draft.text.trim()
  const oldText = card.now.text
  const bd = form.place !== 'cr'
  // The action's own owner is always a choice, even if they own no key project.
  const shown =
    card.choice === 'keep_old' ? card.now.action : (card.next_action ?? card.draft.next_action)
  const owner = shown?.owner ?? null
  const team =
    owner && !people.some((person) => person.id === owner.id) ? [...people, owner] : people
  const dealLine = dealPlacesLine(places)
  // AI's fill of an empty date, said under it, as the card says it.
  const fillOf = (name: 'strategy_on' | 'close_date') => {
    const field = card.fields.find((item) => item.source === 'ai' && item.field === name)
    return field ? fillHelp(field, today) : undefined
  }
  const strategyFill = fillOf('strategy_on')
  const contractFill = fillOf('close_date')

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (going.current) return
    if (!form.text.trim()) {
      setProblem(WRITE_THE_UPDATE)
      textRef.current?.focus()
      return
    }
    const body = editBody(card, start, form)
    if (!body) {
      onClose()
      return
    }
    going.current = true
    edit.mutate(
      { projectId: card.project_id, body },
      {
        onSuccess: (saved) => {
          onSaved(saved)
        },
        onError: (error) => {
          setProblem(error.detail ?? error.title)
        },
        onSettled: () => {
          going.current = false
        },
      },
    )
  }

  return (
    <form
      noValidate
      onSubmit={submit}
      className="flex flex-col gap-6"
      aria-busy={edit.isPending || undefined}
    >
      <Field className="gap-2">
        <FieldLabel htmlFor={`${id}-text`}>{STATUS_UPDATE}</FieldLabel>
        <Textarea
          id={`${id}-text`}
          ref={textRef}
          rows={phone ? 6 : 5}
          value={form.text}
          aria-invalid={problem === WRITE_THE_UPDATE || undefined}
          className={cn(TOUCH_TEXT, 'resize-y')}
          onChange={(event) => {
            set({ text: event.target.value })
          }}
        />
        <div className="flex flex-wrap items-center gap-2">
          {form.text.trim() !== draftText ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                set({ text: card.draft.text })
              }}
            >
              {ai ? BACK_TO_AI_DRAFT : BACK_TO_DRAFT}
            </Button>
          ) : null}
        </div>
        {oldText ? (
          <div className="flex flex-col gap-1 rounded-md border bg-muted/40 p-3">
            <p className="text-caption text-muted-foreground">{nowHead(card, today)}</p>
            <p className="text-ui text-pretty break-words whitespace-pre-line">{oldText}</p>
            {form.text.trim() !== oldText.trim() ? (
              <Button
                type="button"
                variant="link"
                size="sm"
                className="self-start px-0 touch:min-w-11"
                onClick={() => {
                  set({ text: oldText })
                }}
              >
                {USE_THIS_INSTEAD}
              </Button>
            ) : null}
          </div>
        ) : null}
      </Field>

      <div className="grid gap-6 sm:grid-cols-2">
        <FieldSet className="min-w-0 gap-4">
          <FieldLegend className="text-ui font-semibold">{NEXT_ACTION}</FieldLegend>
          <FieldGroup className="gap-4">
            <Box id={`${id}-what`} label={WHAT}>
              <Input
                id={`${id}-what`}
                value={form.none ? '' : form.what}
                disabled={form.none}
                autoComplete="off"
                placeholder={form.none ? undefined : (card.now.next_action ?? undefined)}
                className={TOUCH_TEXT}
                onChange={(event) => {
                  set({ what: event.target.value })
                }}
              />
            </Box>
            <Box id={`${id}-due`} label={BY_WHEN}>
              <Input
                id={`${id}-due`}
                type="date"
                value={form.none ? '' : form.dueOn}
                disabled={form.none}
                className={cn(TOUCH_TEXT, 'w-44 tabular-nums max-sm:w-full')}
                onChange={(event) => {
                  set({ dueOn: event.target.value })
                }}
              />
            </Box>
            <Box id={`${id}-who`} label={WHO}>
              <Select
                value={form.none ? NOBODY : form.ownerId || NOBODY}
                disabled={form.none}
                onValueChange={(value) => {
                  set({ ownerId: value === NOBODY ? '' : value })
                }}
              >
                <SelectTrigger id={`${id}-who`} className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NOBODY}>{NOBODY_PICKED}</SelectItem>
                  {team.map((person) => (
                    <SelectItem key={person.id} value={person.id}>
                      {person.id === me?.id ? `${person.name} ${YOU}` : person.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Box>
            {/* Picked, it turns the three above off: a save keeps none, never the draft's. */}
            <Field orientation="horizontal">
              <Checkbox
                id={`${id}-none`}
                checked={form.none}
                onCheckedChange={(checked) => {
                  set({ none: checked === true })
                }}
              />
              <FieldLabel htmlFor={`${id}-none`} className="font-normal">
                {NO_NEXT_ACTION}
              </FieldLabel>
            </Field>
          </FieldGroup>
        </FieldSet>

        <FieldSet className="min-w-0 gap-4">
          <FieldLegend className="text-ui font-semibold">{THE_DEAL}</FieldLegend>
          {dealLine ? <FieldDescription>{dealLine}</FieldDescription> : null}
          <FieldGroup className="gap-4">
            <Box
              id={`${id}-place`}
              label={PLACE_ON_THE_LIST}
              help={listInHubSpot ? LIST_IN_HUBSPOT : undefined}
            >
              <Select
                value={form.place}
                disabled={listInHubSpot}
                onValueChange={(value) => {
                  const picked = PLACES.find((place) => place.value === value)
                  if (picked) set({ place: picked.value })
                }}
              >
                <SelectTrigger
                  id={`${id}-place`}
                  className="w-full"
                  aria-describedby={listInHubSpot ? `${id}-place-help` : undefined}
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PLACES.map((place) => (
                    <SelectItem key={place.value} value={place.value}>
                      {place.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Box>
            {bd ? (
              <Box id={`${id}-strategy`} label={STRATEGY_BY} help={strategyFill}>
                <Input
                  id={`${id}-strategy`}
                  type="date"
                  aria-describedby={strategyFill ? `${id}-strategy-help` : undefined}
                  value={form.strategyOn}
                  className={cn(TOUCH_TEXT, 'w-44 tabular-nums max-sm:w-full')}
                  onChange={(event) => {
                    set({ strategyOn: event.target.value })
                  }}
                />
              </Box>
            ) : null}
            <Box id={`${id}-contract`} label={CONTRACT_BY} help={contractFill}>
              <Input
                id={`${id}-contract`}
                type="date"
                aria-describedby={contractFill ? `${id}-contract-help` : undefined}
                value={form.closeOn}
                className={cn(TOUCH_TEXT, 'w-44 tabular-nums max-sm:w-full')}
                onChange={(event) => {
                  set({ closeOn: event.target.value })
                }}
              />
            </Box>
            <Box id={`${id}-rating`} label={RATING}>
              <Select
                value={form.rating || undefined}
                onValueChange={(value) => {
                  set({ rating: value })
                }}
              >
                <SelectTrigger id={`${id}-rating`} className="w-full sm:w-44">
                  <SelectValue placeholder={NOT_SET} />
                </SelectTrigger>
                <SelectContent>
                  {RATINGS.map((rating) => (
                    <SelectItem key={rating} value={rating}>
                      {rating}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Box>
          </FieldGroup>
        </FieldSet>
      </div>

      {problem ? (
        <p role="alert" className="text-ui text-pretty text-destructive">
          {problem}
        </p>
      ) : null}

      <div className="flex flex-col gap-3 border-t pt-4 sm:flex-row sm:items-center sm:gap-6">
        <p className="text-caption text-pretty text-muted-foreground sm:flex-1">
          {editFootLine(statusInHubSpot, phone)}
        </p>
        <div className="flex flex-col-reverse gap-2 sm:flex-row">
          <Button type="button" variant="outline" onClick={onClose}>
            {CANCEL}
          </Button>
          <Button type="submit" aria-disabled={edit.isPending || undefined} className={WAITS}>
            {edit.isPending ? SAVING_CHANGES : SAVE_CHANGES}
          </Button>
        </div>
      </div>
    </form>
  )
}

export function EditUpdate(props: EditUpdateProps) {
  const { card, phone, onClose, returnFocus } = props
  const textRef = useRef<HTMLTextAreaElement>(null)
  // While it slides shut, it keeps showing what it had.
  const [shown, setShown] = useState(card)
  if (card !== null && card !== shown) setShown(card)
  const open = card !== null
  const title = EDIT_THE_UPDATE
  const lead = shown ? `${the(shown)} · ${shown.deal_name}` : ''
  const body = shown ? (
    <EditFormBody key={shown.project_id} {...props} card={shown} textRef={textRef} />
  ) : null

  if (phone) {
    return (
      <BottomSheet
        open={open}
        onOpenChange={(next) => {
          if (!next) onClose()
        }}
        title={title}
        description={lead}
        initialFocus={textRef}
        returnFocus={returnFocus}
      >
        <div className="pb-2">{body}</div>
      </BottomSheet>
    )
  }
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose()
      }}
    >
      <DialogContent
        data-slot="edit-update"
        // 768px, and 16px in from each side on a tablet.
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-[min(48rem,calc(100%-2rem))]"
        onOpenAutoFocus={(event) => {
          event.preventDefault()
          textRef.current?.focus()
        }}
        onCloseAutoFocus={(event) => {
          const target = returnFocus?.()
          if (target?.isConnected) {
            event.preventDefault()
            target.focus()
          }
        }}
      >
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{lead}</DialogDescription>
        </DialogHeader>
        {body}
      </DialogContent>
    </Dialog>
  )
}
