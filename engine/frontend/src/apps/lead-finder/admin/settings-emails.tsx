/**
 * Admin, Settings → Runs: who gets the run email (PLAN-V37 T4-2, choices 21 to 23). The list moved
 * here from the server's own settings, which it starts from, so a change needs no deploy.
 *
 * - Each address is a chip with ×. The "Add an email" box adds one on Enter or a comma, and a paste
 *   like "a, b; c" adds them all. Each is checked as the server checks it, in lower case and once,
 *   20 at most (the field's `max`, Resend's limit for one email), with plain words for a bad
 *   address, a repeat or one too many. What couldn't be added stays in the box as it was typed.
 *   Leaving the box adds what is in it, if it has an @ (a name stays as typed).
 * - As you type, the box suggests the emails of people in People (`suggestedPeople`). While the
 *   text isn't an address, the first is marked, and Enter or Tab picks it ("Ben S" picks Ben
 *   Sample). Any address is allowed: one outside Contour gets a warning until it is saved.
 * - The box stays open at 20, so the focus never falls out of the row (PLAN-V37 T4-3): a 21st
 *   gets "20 at most.", and removing a chip puts the focus in the box.
 * - Empty means no run email: "No one gets the run email."
 * - Save and Reset work as for every row: the page's Save sends the list, and "Use the default"
 *   goes back to the server's list. A change not saved yet gives Runs its dot in the side list.
 * - "Send a test" sends a short email to the saved list now, so you know it arrives. It waits while
 *   the list has a change not saved, because the test goes to the saved list. At most once a
 *   minute (the server says when to try again). A second press while one is on its way does
 *   nothing, and what came of a test shows until the saved list changes.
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
  isAddress,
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

/** What came of a test, for the saved list it went to. */
interface Tested {
  ok: boolean
  words: string
  /** The saved list then: a new save or the default hides it. */
  list: string
}

/** "Send a test", and what came of it: a line with an icon and words. */
function SendTest({ unsaved, saved }: { unsaved: boolean; saved: readonly string[] }) {
  const send = useSendRunEmailTest()
  const [tested, setTested] = useState<Tested | null>(null)
  // Set at once, before the button greys out: a second fast press sends nothing (T4-3).
  const sending = useRef(false)
  const empty = saved.length === 0
  const list = saved.join(',')
  const shown = tested !== null && tested.list === list && !unsaved ? tested : null
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={unsaved || empty || send.isPending}
        aria-describedby={unsaved ? 'run-email-save-first' : undefined}
        onClick={() => {
          if (sending.current) return
          sending.current = true
          setTested(null)
          send.mutate(undefined, {
            onSuccess: (answer) => {
              const words = testSentWords(answer.sent_to, answer.logged_only)
              setTested({ ok: true, words, list })
            },
            onError: (error) => {
              const problem = toApiProblem(error)
              const detail = changeDetail(problem)
              const words = detail ? `${problem.title}. ${detail}` : problem.title
              setTested({ ok: false, words, list })
            },
            onSettled: () => {
              sending.current = false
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
        {shown ? (
          <span
            data-slot="run-email-test"
            className={cn(
              'flex items-start gap-1.5',
              shown.ok ? 'text-foreground' : 'text-destructive-ink',
            )}
          >
            {shown.ok ? (
              <CircleCheck aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
            ) : (
              <TriangleAlert aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
            )}
            <span>{shown.words}</span>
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
  const hintId = `${id}-hint`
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
  // Tab picked a suggestion: the blur that follows has nothing left to add.
  const tabbed = useRef(false)
  const full = list.length >= max

  const suggestions = open ? matchingPeople(people.data ?? [], text, list) : []
  const showing = suggestions.length > 0
  // The marked suggestion: the one the arrows moved to, or the first while the text isn't an
  // address (a name), so Enter and Tab pick a person instead of saying it isn't an address.
  const marked = active >= 0 ? active : showing && !isAddress(text) ? 0 : -1
  const chosen = showing && marked >= 0 ? suggestions[marked] : undefined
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
  }

  // The box stays open at the limit, so it can always take the focus.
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
      if (chosen) pick(chosen)
      else if (text.trim()) add(text)
    } else if (event.key === 'Tab' && !event.shiftKey && chosen) {
      // The focus moves on as usual, with the person added.
      tabbed.current = true
      pick(chosen)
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

  // A problem or the outside warning, and the hint under it: "20 at most." shows beside the
  // warning at the limit (T4-3), as the warning would hide it otherwise.
  const wrong = problem ?? error ?? null
  const alert: { words: string; tone: 'problem' | 'warning' } | null = wrong
    ? { words: wrong, tone: 'problem' }
    : outside.length > 0
      ? { words: outsideWords(outside), tone: 'warning' }
      : null
  let hint: string | null = null
  if (alert === null) hint = full ? maxWords(max) : `${ADD_HINT} ${maxWords(max)}`
  else if (alert.tone === 'warning' && full) hint = maxWords(max)
  const described = [alert ? noteId : null, hint ? hintId : null].filter(Boolean).join(' ')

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
                className="inline-flex h-7 max-w-full items-center gap-1 rounded-md border bg-card pl-2 text-caption touch:h-11"
              >
                <span className="min-w-0 truncate" title={address}>
                  {address}
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  className="size-6 shrink-0 touch:size-11"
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
            aria-activedescendant={chosen ? `${listboxId}-${String(marked)}` : undefined}
            aria-describedby={described || undefined}
            aria-invalid={alert?.tone === 'problem' ? true : undefined}
            type="email"
            inputMode="email"
            autoComplete="off"
            spellCheck={false}
            placeholder={ADD_EMAIL}
            value={text}
            onChange={(event) => {
              typed(event.target.value)
            }}
            onKeyDown={onKeyDown}
            onPaste={onPaste}
            onFocus={() => {
              tabbed.current = false
              setOpen(true)
            }}
            onBlur={() => {
              setOpen(false)
              setActive(-1)
              if (tabbed.current) {
                tabbed.current = false
                return
              }
              // A name isn't split or refused on the way out: it stays as typed.
              if (text.includes('@')) add(text)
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
                  aria-selected={index === marked}
                  className={cn(
                    'flex cursor-default flex-col px-3 py-1.5 text-ui touch:min-h-11',
                    index === marked ? 'bg-muted' : 'hover:bg-muted/60',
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

        {alert ? (
          <p
            id={noteId}
            role="alert"
            data-slot={`run-email-${alert.tone}`}
            className={cn(
              'flex items-start gap-1.5 text-caption',
              alert.tone === 'problem' ? 'text-destructive-ink' : 'text-review-ink',
            )}
          >
            <TriangleAlert aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
            <span>{alert.words}</span>
          </p>
        ) : null}
        {hint ? (
          <p id={hintId} data-slot="run-email-hint" className="text-caption text-muted-foreground">
            {hint}
          </p>
        ) : null}

        <SendTest unsaved={unsaved} saved={saved} />
      </div>
    </li>
  )
}
