/**
 * Edit, in a project's panel (PLAN-V38 T2-3, choice 8): its group, Focus follow-up (Business
 * development only) and its rating. It opens in place of the facts, as a job's parts do on Ops
 * (DESIGN.md "List and detail"), so it works the same in the side panel and in the sheet from the
 * bottom.
 *
 * - **Who:** the Run tick on any project, and a rep on their own (`can_change`, never a Viewer).
 * - **A field kept in HubSpot** (the field map names one) shows, but is changed in HubSpot.
 * - **Only what changed is sent,** with the version last read. Someone else's change meanwhile
 *   (409 `project_changed`) isn't saved: the panel reads the project again and says so, and the form
 *   starts again from what is there now.
 *
 * "Take it off the list" was here: it is beside Edit now, in view (`take-off.tsx`, PLAN-V40
 * choice 39).
 */
import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { toApiProblem } from '@/api/client'
import {
  useMoveProject,
  type StrategyGroupKey,
  type StrategyProject,
  type StrategySource,
} from '@/api/hooks/strategy-projects'
import { Segmented } from '@/components/motion/segmented'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { changeDetail } from '@/lib/problems'
import {
  editableHere,
  moveBody,
  NO_RATING,
  RATINGS,
  ratingChoice,
  type RatingChoice,
} from './edit-body'
import {
  CANCEL,
  EDIT,
  FOCUS_FOLLOW_UP,
  FOCUS_HELP,
  GROUP,
  GROUP_NAMES,
  KEPT_IN_HUBSPOT,
  RATING,
  RATING_HELP,
  ratingWords,
  SAVE,
  savedWords,
  SAVING,
} from './panel-words'

export interface EditProjectProps {
  project: StrategyProject
  sources: readonly StrategySource[]
  /** The form closes: saved, cancelled, or nothing changed. */
  onDone: () => void
  /** Someone else changed it first: the panel says so and reads it again. */
  onConflict: () => void
}

export function EditProject({ project, sources, onDone, onConflict }: EditProjectProps) {
  const [group, setGroup] = useState<StrategyGroupKey>(project.group)
  const [focus, setFocus] = useState(project.focus)
  const [rating, setRating] = useState<RatingChoice>(ratingChoice(project.rating))
  const [problem, setProblem] = useState<string | null>(null)
  const move = useMoveProject()
  const focusId = useId()
  const groupLabel = useId()
  const ratingLabel = useId()
  const ratingHelp = useId()
  const form = useRef<HTMLFormElement>(null)
  const company = project.company_name ?? project.deal_name
  const busy = move.isPending

  // The form takes the focus as it opens: its first choice.
  useEffect(() => {
    form.current
      ?.querySelector<HTMLElement>('[role="radio"][tabindex="0"], button:not([disabled])')
      ?.focus()
  }, [])

  const groupHere = editableHere(sources, 'group')
  const focusHere = editableHere(sources, 'focus')
  const ratingHere = editableHere(sources, 'rating')

  const submit = (event: FormEvent): void => {
    event.preventDefault()
    if (busy) return
    const body = moveBody(project, { group, focus, rating })
    if (!body) {
      onDone()
      return
    }
    setProblem(null)
    move.mutate(
      { id: project.id, body },
      {
        onSuccess: () => {
          toast(savedWords(company))
          onDone()
        },
        onError: (error) => {
          const failed = toApiProblem(error)
          if (failed.code === 'project_changed') {
            onConflict()
            return
          }
          setProblem([failed.title, changeDetail(failed)].filter(Boolean).join('. '))
        },
      },
    )
  }

  return (
    <form
      ref={form}
      noValidate
      aria-label={`${EDIT}: ${company}`}
      onSubmit={submit}
      onKeyDown={(event) => {
        // Esc leaves the form, not the panel (the panel lets it by `data-holds-escape`).
        if (event.key === 'Escape') {
          event.stopPropagation()
          onDone()
        }
      }}
      data-holds-escape=""
      data-slot="edit-project"
      className="flex flex-col gap-4 rounded-lg border bg-muted/40 p-4"
    >
      <div className="flex flex-col gap-1.5">
        <span id={groupLabel} className="text-ui font-semibold">
          {GROUP}
        </span>
        {groupHere ? (
          <Segmented
            aria-labelledby={groupLabel}
            options={[
              { value: 'bd', label: GROUP_NAMES.bd },
              { value: 'cr', label: GROUP_NAMES.cr },
            ]}
            value={group}
            onChange={setGroup}
            className="self-start"
          />
        ) : (
          <p className="text-ui">
            {GROUP_NAMES[project.group]}{' '}
            <span className="text-caption text-muted-foreground">{KEPT_IN_HUBSPOT}</span>
          </p>
        )}
      </div>

      {group === 'bd' ? (
        <div className="flex items-start gap-3">
          <Switch
            id={focusId}
            checked={focus}
            disabled={!focusHere}
            onCheckedChange={setFocus}
            aria-describedby={`${focusId}-help`}
            className="mt-0.5 touch:mt-2.5"
          />
          <div className="flex min-w-0 flex-col gap-0.5">
            <label htmlFor={focusId} className="text-ui font-semibold">
              {FOCUS_FOLLOW_UP}
            </label>
            <p id={`${focusId}-help`} className="text-caption text-pretty text-muted-foreground">
              {focusHere ? FOCUS_HELP : KEPT_IN_HUBSPOT}
            </p>
          </div>
        </div>
      ) : null}

      <div className="flex flex-col gap-1.5">
        <span id={ratingLabel} className="text-ui font-semibold">
          {RATING}
        </span>
        {ratingHere ? (
          <>
            <Segmented
              aria-labelledby={ratingLabel}
              aria-describedby={ratingHelp}
              options={RATINGS.map((value) => ({
                value,
                label: value === NO_RATING ? ratingWords(null) : value,
              }))}
              value={rating}
              onChange={setRating}
              className="self-start tabular-nums"
            />
            <p id={ratingHelp} className="text-caption text-muted-foreground">
              {RATING_HELP}
            </p>
          </>
        ) : (
          <p className="text-ui">
            {ratingWords(project.rating)}{' '}
            <span className="text-caption text-muted-foreground">{KEPT_IN_HUBSPOT}</span>
          </p>
        )}
      </div>

      {problem ? (
        <p role="alert" className="text-ui text-pretty text-destructive">
          {problem}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="submit"
          variant="outline"
          className="touch:h-11"
          aria-disabled={busy || undefined}
        >
          {move.isPending ? SAVING : SAVE}
        </Button>
        <Button type="button" variant="ghost" className="touch:h-11" onClick={onDone}>
          {CANCEL}
        </Button>
      </div>
    </form>
  )
}
