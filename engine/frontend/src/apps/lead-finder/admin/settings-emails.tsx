/**
 * Admin, Settings → Runs: who gets the run email (PLAN-V37 T4-2, choices 21 to 23). The list moved
 * here from the server's own settings, which it starts from, so a change needs no deploy.
 *
 * - Each address is a chip with ×. The "Add an email" box adds one on Enter or a comma, and a paste
 *   like "a, b; c" adds them all. Each is checked as the server checks it, in lower case and once,
 *   20 at most (the field's `max`, Resend's limit for one email), with plain words for a bad
 *   address, a repeat or one too many. Leaving the box adds what is in it.
 * - As you type, the box suggests the emails of people in People (`suggestedPeople`). Any address
 *   is allowed: one outside Contour gets a warning until it is saved.
 * - Empty means no run email: "No one gets the run email."
 * - Save and Reset work as for every row: the page's Save sends the list, and "Use the default"
 *   goes back to the server's list. A change not saved yet gives Runs its dot in the side list.
 * - "Send a test" sends a short email to the saved list now, so you know it arrives. It waits while
 *   the list has a change not saved, because the test goes to the saved list. At most once a
 *   minute (the server says when to try again).
 */
import { CircleCheck, RotateCcw, Send, TriangleAlert, X } from 'lucide-react'
import { useId, useRef, useState, type ClipboardEvent, type KeyboardEvent } from 'react'
import { toApiProblem } from '@/api/client'
import { usePeople, useSendRunEmailTest, type Person } from '@/api/hooks'
import type { SettingField } from '@/api/types'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { changeDetail } from '@/lib/problems'
import { cn } from '@/lib/utils'
import {
  ADD_EMAIL,
  ADD_HINT,
  addAddresses,
  addressWords,
  asList,
  BETWEEN,
  emailsMax,
  isContourAddress,
  matchingPeople,
  maxWords,
  NO_ONE,
  outsideWords,
  SAVE_FIRST,
  SEND_TEST,
  testSentWords,
} from './settings-emails-rules'
import { firstSentence } from './settings-groups'

type Tested = { ok: true; words: string } | { ok: false; words: string }

/** "Send a test", and what came of it: a line with an icon and words. */
function SendTest({ unsaved, savedCount }: { unsaved: boolean; savedCount: number }) {
  const send = useSendRunEmailTest()
  const [tested, setTested] = useState<Tested | null>(null)
  const empty = savedCount === 0
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={unsaved || empty || send.isPending}
        aria-describedby={unsaved ? 'run-email-save-first' : undefined}
        onClick={() => {
          setTested(null)
          send.mutate(undefined, {
            onSuccess: (answer) => {
              setTested({ ok: true, words: testSentWords(answer.sent_to, answer.logged_only) })
            },
            onError: (error) => {
              const problem = toApiProblem(error)
              const detail = changeDetail(problem)
              setTested({
                ok: false,
                words: detail ? `${problem.title}. ${detail}` : problem.title,
              })
            },
          })
        }}
      >
        <Send aria-hidden="true" />
        {send.isPending ? 'Sending.' : SEND_TEST}
      </Button>
      {unsaved ? (
        <span id="run-email-save-first" className="text-caption text-muted-foreground">
          {SAVE_FIRST}
        </span>
      ) : null}
      <span role="status" className="text-caption">
        {tested && !unsaved ? (
          <span
            data-slot="run-email-test"
            className={cn(
              'flex items-start gap-1.5',
              tested.ok ? 'text-foreground' : 'text-destructive-ink',
            )}
          >
            {tested.ok ? (
              <CircleCheck aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
            ) : (
              <TriangleAlert aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
            )}
            <span>{tested.words}</span>
          </span>
        ) : null}
      </span>
    </div>
  )
}

/**
 * The run email's row: the chips, the add box with People's emails, the warning, the empty words
 * and "Send a test". It spans the group's two columns.
 */
export function EmailListRow({
  field,
  draft,
  error,
  details,
  resetting,
  unsaved,
  onChange,
  onReset,
}: {
  field: SettingField
  draft: SettingField['value']
  /** The server's words for a refused list. */
  error: string | undefined
  details: boolean
  resetting: boolean
  /** The list has a change not saved yet. */
  unsaved: boolean
  onChange: (list: string[]) => void
  onReset: () => void
}) {
  const id = useId()
  const titleId = `${id}-title`
  const lineId = `${id}-line`
  const noteId = `${id}-note`
  const listboxId = `${id}-suggestions`
  const box = useRef<HTMLInputElement>(null)
  const people = usePeople()
  const list = asList(draft)
  const saved = asList(field.value)
  const max = emailsMax(field)
  const [text, setText] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const full = list.length >= max

  const suggestions = open ? matchingPeople(people.data ?? [], text, list) : []
  const showing = suggestions.length > 0
  // Outside Contour and not saved yet: check it before the save (PLAN-V37 choice 22).
  const outside = list.filter((address) => !saved.includes(address) && !isContourAddress(address))

  const add = (typed: string): void => {
    const added = addAddresses(list, typed, max)
    if (added.list.length !== list.length) onChange(added.list)
    setText(added.left)
    setProblem(added.problem)
    setActive(-1)
  }

  const pick = (person: Person): void => {
    add(person.email)
    setOpen(false)
    box.current?.focus()
  }

  const remove = (address: string): void => {
    onChange(list.filter((item) => item !== address))
    setProblem(null)
    box.current?.focus()
  }

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'ArrowDown' && showing) {
      event.preventDefault()
      setActive((at) => (at + 1) % suggestions.length)
    } else if (event.key === 'ArrowUp' && showing) {
      event.preventDefault()
      setActive((at) => (at <= 0 ? suggestions.length - 1 : at - 1))
    } else if (event.key === 'Escape' && showing) {
      event.preventDefault()
      setOpen(false)
      setActive(-1)
    } else if (event.key === 'Enter') {
      event.preventDefault()
      const chosen = showing && active >= 0 ? suggestions[active] : undefined
      if (chosen) pick(chosen)
      else if (text.trim()) add(text)
    }
  }

  const onPaste = (event: ClipboardEvent<HTMLInputElement>): void => {
    const pasted = event.clipboardData.getData('text')
    if (!BETWEEN.test(pasted.trim()) && !text) return // one address: it goes in the box as typed
    event.preventDefault()
    add(`${text} ${pasted}`)
  }

  const typed = (value: string): void => {
    setOpen(true)
    setActive(-1)
    // A comma or a semicolon adds what is before it, and the rest stays in the box.
    const cut = Math.max(value.lastIndexOf(','), value.lastIndexOf(';'))
    if (cut < 0) {
      setText(value)
      setProblem(null)
      return
    }
    const added = addAddresses(list, value.slice(0, cut), max)
    if (added.list.length !== list.length) onChange(added.list)
    const rest = value.slice(cut + 1).trimStart()
    setText([added.left, rest].filter(Boolean).join(', '))
    setProblem(added.problem)
  }

  let note: { words: string; tone: 'problem' | 'warning' | 'hint' }
  if (problem ?? error) note = { words: problem ?? error ?? '', tone: 'problem' }
  else if (outside.length > 0) note = { words: outsideWords(outside), tone: 'warning' }
  else if (full) note = { words: maxWords(max), tone: 'hint' }
  else note = { words: `${ADD_HINT} ${maxWords(max)}`, tone: 'hint' }

  return (
    <li data-slot="run-email-row" className="border-b py-2.5 @2xl:col-span-2">
      <div role="group" aria-labelledby={titleId} className="flex flex-col gap-2">
        <div className="flex min-w-0 flex-col gap-0.5">
          <span id={titleId} className="text-ui font-semibold">
            {field.label}
          </span>
          <p id={lineId} className="text-caption text-muted-foreground">
            {details ? `${field.description} ${maxWords(max)}` : firstSentence(field.description)}
          </p>
          {field.overridden ? (
            <div className="flex flex-wrap items-center gap-2 text-caption text-muted-foreground">
              <Badge variant="outline">Changed</Badge>
              <span>Default {addressWords(asList(field.default).length).toLowerCase()}</span>
              <Button
                type="button"
                variant="ghost"
                size="xs"
                disabled={resetting}
                onClick={onReset}
              >
                <RotateCcw aria-hidden="true" />
                Use the default
              </Button>
            </div>
          ) : null}
        </div>

        {list.length > 0 ? (
          <ul aria-label={field.label} className="flex flex-wrap items-center gap-2">
            {list.map((address) => (
              <li
                key={address}
                className="inline-flex h-7 max-w-full items-center gap-1 rounded-md border bg-card pl-2 text-caption touch:h-9"
              >
                <span className="min-w-0 truncate" title={address}>
                  {address}
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  className="size-6 shrink-0 touch:size-9"
                  aria-label={`Remove ${address}`}
                  onClick={() => {
                    remove(address)
                  }}
                >
                  <X aria-hidden="true" />
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <p data-slot="run-email-empty" className="text-ui text-muted-foreground">
            {NO_ONE}
          </p>
        )}

        <div className="relative w-full max-w-md">
          <Input
            ref={box}
            role="combobox"
            aria-label={ADD_EMAIL}
            aria-autocomplete="list"
            aria-expanded={showing}
            aria-controls={showing ? listboxId : undefined}
            aria-activedescendant={
              showing && active >= 0 ? `${listboxId}-${String(active)}` : undefined
            }
            aria-describedby={noteId}
            aria-invalid={note.tone === 'problem' ? true : undefined}
            type="email"
            inputMode="email"
            autoComplete="off"
            spellCheck={false}
            placeholder={ADD_EMAIL}
            disabled={full && !text}
            value={text}
            onChange={(event) => {
              typed(event.target.value)
            }}
            onKeyDown={onKeyDown}
            onPaste={onPaste}
            onFocus={() => {
              setOpen(true)
            }}
            onBlur={() => {
              setOpen(false)
              setActive(-1)
              if (text.trim()) add(text)
            }}
          />
          {showing ? (
            <ul
              id={listboxId}
              role="listbox"
              aria-label="People"
              className="absolute inset-x-0 top-full z-20 mt-1 flex flex-col overflow-hidden rounded-lg border bg-popover py-1 text-popover-foreground shadow-float"
            >
              {suggestions.map((person, index) => (
                <li
                  key={person.id}
                  id={`${listboxId}-${String(index)}`}
                  role="option"
                  aria-selected={index === active}
                  className={cn(
                    'flex cursor-default flex-col px-3 py-1.5 text-ui touch:min-h-11',
                    index === active ? 'bg-muted' : 'hover:bg-muted/60',
                  )}
                  onMouseDown={(event) => {
                    event.preventDefault() // keep the box focused, so it doesn't add the typed text
                  }}
                  onClick={() => {
                    pick(person)
                  }}
                >
                  <span className="font-semibold">{person.name}</span>
                  <span className="text-caption text-muted-foreground">{person.email}</span>
                </li>
              ))}
            </ul>
          ) : null}
        </div>

        <p
          id={noteId}
          role={note.tone === 'hint' ? undefined : 'alert'}
          data-slot={`run-email-${note.tone}`}
          className={cn(
            'flex items-start gap-1.5 text-caption',
            note.tone === 'problem' && 'text-destructive-ink',
            note.tone === 'warning' && 'text-review-ink',
            note.tone === 'hint' && 'text-muted-foreground',
          )}
        >
          {note.tone === 'hint' ? null : (
            <TriangleAlert aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
          )}
          <span>{note.words}</span>
        </p>

        <SendTest unsaved={unsaved} savedCount={saved.length} />
      </div>
    </li>
  )
}
