/**
 * A project's handover note, in its panel's Win plan tab (PLAN-V38 T6-2, choices 14 and 43; the
 * prototype's panel). It shows while the project is in Client relations, from the day it moved
 * there from Business development.
 *
 * - **Three parts:** who's who, what we promised and what to watch out for, written from the
 *   project's history when it moved: by AI, or as code's own draft while AI's is off or at its cap.
 *   The server's line says which, and who handed it to whom.
 * - **Who wrote it:** `AiMadeMark` on AI's words, then "Edited by you" with the pen once a person
 *   changed them, or the teammate's name when it was someone else.
 * - **Being written** (a few seconds after the move): by AI (`ai_writing`), the shared piece for AI
 *   at work, "Writing the handover note" (DESIGN.md check 11). While code drafts it from its
 *   history instead, the server's line and the parts' still shape. Either way the panel reads
 *   itself again until the note is there (`useProjectPanel`).
 * - **Edit** opens the three parts in place, for the Run tick and for the project's own reps
 *   (`can_edit`, never a Viewer). Esc or Cancel puts them back, and the focus returns to Edit.
 *   Nothing changed sends nothing.
 * - **Someone else saved first** (409 `handover_changed`): the person's words stay in the form,
 *   the panel reads the note again, and the page says so. Save puts the person's words over the
 *   new note, and Cancel shows the new note. Any other problem shows in plain words, never a code.
 */
import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { toApiProblem } from '@/api/client'
import { useMe } from '@/api/hooks/auth'
import { useSaveHandover, type StrategyHandover } from '@/api/hooks/strategy-projects'
import { AiMadeMark, AiWorking } from '@/components/ai-working'
import { SkeletonLines } from '@/components/skeletons'
import { Button } from '@/components/ui/button'
import { Field, FieldLabel } from '@/components/ui/field'
import { Textarea } from '@/components/ui/textarea'
import { changeDetail } from '@/lib/problems'
import { cn } from '@/lib/utils'
import { ICONS } from '../kit'
import { Part } from './panel-part'
import {
  CANCEL,
  CHANGED_TITLE,
  EDIT,
  EDIT_HANDOVER,
  HANDOVER_CHANGED_LINE,
  HANDOVER_NOTE,
  HANDOVER_PARTS,
  HANDOVER_SAVED,
  NOTHING_NOTED,
  SAVE,
  SAVING,
  THE_HANDOVER_NOTE,
  WRITE_SOMETHING,
} from './panel-words'

type PartKey = keyof typeof HANDOVER_PARTS
const PARTS: readonly PartKey[] = ['who', 'promised', 'watch']
/** The server's limit on each part. */
export const HANDOVER_PART_MAX = 2600
/** 16px on a phone and on touch, so a phone doesn't zoom into the box. */
const TOUCH_TEXT = 'touch:text-body max-sm:text-body'

type Parts = Record<PartKey, string>

function partsOf(handover: StrategyHandover): Parts {
  return {
    who: handover.who.trim(),
    promised: handover.promised.trim(),
    watch: handover.watch.trim(),
  }
}

interface HandoverFormProps {
  projectId: string
  handover: StrategyHandover
  /** The form closes: saved, cancelled, or nothing changed. */
  onDone: () => void
}

function HandoverForm({ projectId, handover, onDone }: HandoverFormProps) {
  // The person's words: kept when the note is read again after someone else's save.
  const [parts, setParts] = useState<Parts>(() => partsOf(handover))
  const [problem, setProblem] = useState<string | null>(null)
  const [changed, setChanged] = useState(false)
  const save = useSaveHandover()
  const form = useRef<HTMLFormElement>(null)
  const id = useId()

  // The form takes the focus as it opens: its first part.
  useEffect(() => {
    form.current?.querySelector('textarea')?.focus()
  }, [])

  const submit = (event: FormEvent): void => {
    event.preventDefault()
    if (save.isPending) return
    const body: Parts = {
      who: parts.who.trim(),
      promised: parts.promised.trim(),
      watch: parts.watch.trim(),
    }
    if (PARTS.every((key) => body[key] === '')) {
      setProblem(WRITE_SOMETHING)
      return
    }
    // The note as it is now (someone else's, after their save): nothing to send.
    const now = partsOf(handover)
    if (PARTS.every((key) => body[key] === now[key])) {
      onDone()
      return
    }
    setProblem(null)
    setChanged(false)
    save.mutate(
      { id: projectId, body: { ...body, version: handover.version } },
      {
        onSuccess: () => {
          toast(HANDOVER_SAVED)
          onDone()
        },
        onError: (error) => {
          const failed = toApiProblem(error)
          if (failed.code === 'handover_changed') {
            setChanged(true)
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
      aria-label={EDIT_HANDOVER}
      onSubmit={submit}
      onKeyDown={(event) => {
        // Esc leaves the form, not the panel (the panel lets it by `data-holds-escape`).
        if (event.key === 'Escape') {
          event.stopPropagation()
          onDone()
        }
      }}
      data-holds-escape=""
      data-slot="edit-handover"
      className="flex flex-col gap-4 rounded-lg border bg-muted/40 p-4"
    >
      {changed ? (
        <div role="alert" className="flex flex-col gap-0.5">
          <p className="text-ui font-semibold">{CHANGED_TITLE}</p>
          <p className="text-ui text-pretty text-muted-foreground">{HANDOVER_CHANGED_LINE}</p>
        </div>
      ) : null}

      {PARTS.map((key) => (
        <Field key={key} className="gap-1.5">
          <FieldLabel htmlFor={`${id}-${key}`} className="text-ui font-semibold">
            {HANDOVER_PARTS[key]}
          </FieldLabel>
          <Textarea
            id={`${id}-${key}`}
            rows={3}
            maxLength={HANDOVER_PART_MAX}
            value={parts[key]}
            className={cn(TOUCH_TEXT, 'resize-y')}
            onChange={(event) => {
              const value = event.target.value
              setParts((before) => ({ ...before, [key]: value }))
            }}
          />
        </Field>
      ))}

      {problem ? (
        <p role="alert" className="text-ui text-pretty text-destructive">
          {problem}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" variant="outline" aria-disabled={save.isPending || undefined}>
          {save.isPending ? SAVING : SAVE}
        </Button>
        <Button type="button" variant="ghost" onClick={onDone}>
          {CANCEL}
        </Button>
      </div>
    </form>
  )
}

export interface HandoverNoteProps {
  projectId: string
  handover: StrategyHandover
}

export function HandoverNote({ projectId, handover }: HandoverNoteProps) {
  const [editing, setEditing] = useState(false)
  // The form went (saved, cancelled or Esc): the focus goes back to Edit, not to the page's top.
  const backToEdit = useRef(false)
  const me = useMe().data
  const myId = me?.state === 'signed_in' ? me.user.id : null
  const writing = handover.state === 'writing'
  const editor = handover.edited ? handover.edited_by : null
  const by = editor && editor.id !== myId ? editor.name : null
  const shown = partsOf(handover)

  return (
    <div data-slot="handover-note" className="border-t pt-5">
      <Part title={HANDOVER_NOTE} icon={ICONS.handover}>
        {writing && handover.ai_writing ? (
          <AiWorking state="working" verb="Writing" subject={THE_HANDOVER_NOTE} />
        ) : writing ? (
          // Code's own draft from its history, while AI's handover note is off: no AI at work.
          <div role="status" className="flex flex-col gap-3">
            <p className="text-ui text-pretty text-muted-foreground">{handover.line}</p>
            <div aria-hidden="true">
              <SkeletonLines count={3} />
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            <p className="text-caption text-pretty text-muted-foreground">{handover.line}</p>
            {editing ? (
              <HandoverForm
                projectId={projectId}
                handover={handover}
                onDone={() => {
                  backToEdit.current = true
                  setEditing(false)
                }}
              />
            ) : (
              <>
                <dl className="flex flex-col gap-3">
                  {PARTS.map((key) => (
                    <div key={key} className="flex min-w-0 flex-col gap-0.5">
                      <dt className="text-caption text-muted-foreground">{HANDOVER_PARTS[key]}</dt>
                      <dd
                        className={
                          shown[key]
                            ? 'text-ui text-pretty break-words whitespace-pre-line'
                            : 'text-ui text-muted-foreground'
                        }
                      >
                        {shown[key] || NOTHING_NOTED}
                      </dd>
                    </div>
                  ))}
                </dl>
                {handover.edited ? (
                  <AiMadeMark edited by={by} />
                ) : handover.ai_written ? (
                  <AiMadeMark use />
                ) : null}
                {handover.can_edit ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="self-start"
                    aria-label={EDIT_HANDOVER}
                    data-edit-handover=""
                    ref={(button) => {
                      if (button && backToEdit.current) {
                        backToEdit.current = false
                        button.focus()
                      }
                    }}
                    onClick={() => {
                      setEditing(true)
                    }}
                  >
                    <ICONS.edit aria-hidden="true" />
                    {EDIT}
                  </Button>
                ) : null}
              </>
            )}
          </div>
        )}
      </Part>
    </div>
  )
}
