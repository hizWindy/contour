/**
 * "Prep a call" on the Companies page (PLAN-V10 D1; a header button since PLAN-V36 T4-3, choice
 * 16). The button sits by "Sync with HubSpot" (on a phone, full width under the title) and opens
 * "Who are you calling?" in a dialog, which finds people and companies as you type and opens the
 * call prep for the one you pick. It never filters the list: "Search companies" does that, and
 * takes the / key.
 *
 * - **The dialog:** the box has the cursor at once. Up and Down move through the matches, Enter
 *   picks one, Esc closes it. A person opens their prep at once; a company opens on the quick look.
 *   "Today" chips under the box reopen my preps from today without a new search. Picking closes
 *   the dialog, and the focus goes on to the prep panel.
 * - **The hint:** "Prep a call moved here", by the button, until the person presses it or hides
 *   the hint (`prep-hint.ts`, kept in this browser).
 * - **On a phone** the dialog fills the screen, with the box at the top, above the keyboard. The
 *   phone's Back closes it, and Companies stays (`useBackStep`, PLAN-V36 T4-4).
 */
import { Command as CommandPrimitive } from 'cmdk'
import {
  Building2,
  CircleAlert,
  CircleDashed,
  Hourglass,
  MoveRight,
  PhoneCall,
  Search,
  UserRound,
  X,
  XIcon,
} from 'lucide-react'
import { useRef, useState } from 'react'
import { useCompanySearch, useTodayPreps } from '@/api/hooks'
import type { PrepChip } from '@/api/types'
import { useBackStep } from '@/components/bottom-sheet/back-step'
import { Button } from '@/components/ui/button'
import { CommandGroup, CommandItem, CommandList } from '@/components/ui/command'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { useDebounced } from '@/hooks/useDebounced'
import { PHONE, useMediaQuery } from '@/lib/use-media-query'
import { cn } from '@/lib/utils'
import { focusMovedOn, PREP_CALL_BUTTON } from './focus'
import { markPrepHintSeen, usePrepHintSeen } from './prep-hint'
import { HIDE_HINT, PREP_A_CALL, PREP_DIALOG_LINE, PREP_MOVED, WHO_TO_CALL } from './words'

export interface PrepPerson {
  id: string
  name: string
  title: string | null
}

/** What the prep modal opens on. */
export interface PrepTarget {
  companyKey: string
  companyName: string
  person: PrepPerson | null
  /** A cold call to the switchboard, picked in "Who are you calling?". */
  cold?: boolean
  /** A saved prep to reopen (a "Today" chip). */
  prepId?: string
  /** Opens on Log call's note view instead of the script (L, or Log call on the record). */
  note?: boolean
}

/** How long the box waits after the last key before it asks. Short: matches should feel live. */
const SETTLE_MS = 150

function chipLabel(chip: PrepChip): string {
  return chip.person_name
    ? `${chip.person_name} · ${chip.company_name}`
    : `${chip.company_name} · cold call`
}

function TodayChips({ onPick }: { onPick: (target: PrepTarget) => void }) {
  const today = useTodayPreps()
  const chips = today.data ?? []
  if (chips.length === 0) return null
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="shrink-0 text-caption text-muted-foreground">Today</span>
      <ul className="flex flex-wrap items-center gap-2">
        {chips.map((chip) => (
          // Keyed by id, so a new chip fades in at the start of the row and the rest stay put.
          <li key={chip.id} className="shrink-0 animate-in duration-150 fade-in-0">
            <button
              type="button"
              onClick={() => {
                onPick({
                  companyKey: chip.company_key,
                  companyName: chip.company_name,
                  person: null,
                  prepId: chip.id,
                })
              }}
              className="inline-flex h-7 items-center gap-1.5 rounded-md border border-input bg-card px-2 text-caption font-semibold transition-colors hover:bg-muted touch:h-11"
            >
              {chip.status === 'searching' ? (
                <Hourglass aria-hidden="true" className="size-3.5 text-muted-foreground" />
              ) : chip.status === 'failed' ? (
                <CircleAlert aria-hidden="true" className="size-3.5 text-destructive" />
              ) : (
                <PhoneCall aria-hidden="true" className="size-3.5 text-muted-foreground" />
              )}
              {chipLabel(chip)}
              {chip.status === 'ready' ? null : (
                <span className="sr-only">
                  {chip.status === 'searching' ? ' (still searching)' : ' (failed)'}
                </span>
              )}
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** "Who are you calling?": the box, its matches under it, then today's preps. */
function PrepFinder({ onPick }: { onPick: (target: PrepTarget) => void }) {
  const [text, setText] = useState('')
  const settled = useDebounced(text, SETTLE_MS)
  const search = useCompanySearch(settled)

  const query = settled.trim()
  const people = query.length >= 2 ? (search.data?.people ?? []) : []
  const companies = query.length >= 2 ? (search.data?.companies ?? []) : []
  const showList = text.trim().length >= 2
  const waiting = search.isFetching && people.length === 0 && companies.length === 0

  return (
    <CommandPrimitive
      shouldFilter={false}
      loop
      label={WHO_TO_CALL}
      className="flex min-h-0 flex-col gap-3"
    >
      <div className="relative">
        <Search
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 left-3 size-5 -translate-y-1/2 text-muted-foreground"
        />
        <CommandPrimitive.Input
          value={text}
          onValueChange={setText}
          maxLength={120}
          placeholder="Person or company"
          aria-label="Who are you calling? A person or a company"
          className="h-11 w-full rounded-lg border border-input bg-background pr-3 pl-10 text-body outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-popover touch:h-12"
        />
      </div>
      {showList ? (
        // On a phone the keyboard takes half the screen, so the matches fit above it.
        <CommandList className="max-h-96 animate-in duration-150 fade-in-0 max-sm:max-h-[45dvh]">
          {waiting ? (
            <p role="status" className="px-3 py-3 text-ui text-muted-foreground">
              Looking.
            </p>
          ) : people.length === 0 && companies.length === 0 ? (
            <p role="status" className="px-3 py-3 text-ui text-muted-foreground">
              {search.isFetching
                ? 'Looking.'
                : 'Nobody and no company matches. Check the spelling, or try part of the name.'}
            </p>
          ) : null}
          {people.length > 0 ? (
            <CommandGroup heading="People">
              {people.map((person) => (
                <CommandItem
                  key={`person-${person.id}`}
                  value={`person-${person.id}`}
                  onSelect={() => {
                    onPick({
                      companyKey: person.company_key ?? '',
                      companyName: person.company_name ?? 'Unknown company',
                      person: { id: person.id, name: person.name, title: person.title },
                    })
                  }}
                  disabled={!person.company_key}
                  className="py-2"
                >
                  <UserRound aria-hidden="true" className="text-muted-foreground" />
                  <span className="flex min-w-0 flex-col">
                    <span className="truncate font-semibold">{person.name}</span>
                    <span className="truncate text-caption text-muted-foreground">
                      {[person.title, person.company_name].filter(Boolean).join(' · ') ||
                        'No title on record'}
                    </span>
                  </span>
                </CommandItem>
              ))}
            </CommandGroup>
          ) : null}
          {companies.length > 0 ? (
            <CommandGroup heading="Companies">
              {companies.map((company) => (
                <CommandItem
                  key={`company-${company.key}`}
                  value={`company-${company.key}`}
                  onSelect={() => {
                    onPick({ companyKey: company.key, companyName: company.name, person: null })
                  }}
                  className="py-2"
                >
                  <Building2 aria-hidden="true" className="text-muted-foreground" />
                  <span className="flex min-w-0 flex-col">
                    <span className="truncate font-semibold">{company.name}</span>
                    <span className="flex min-w-0 items-center gap-1 truncate text-caption text-muted-foreground">
                      {company.source === 'lead' ? (
                        <>
                          <CircleDashed aria-hidden="true" className="size-3.5" />
                          Not in HubSpot yet
                        </>
                      ) : (
                        [company.city, company.industry].filter(Boolean).join(' · ') || 'In HubSpot'
                      )}
                    </span>
                  </span>
                </CommandItem>
              ))}
            </CommandGroup>
          ) : null}
        </CommandList>
      ) : null}
      <TodayChips onPick={onPick} />
    </CommandPrimitive>
  )
}

/** "Prep a call moved here", with a button that hides it for good. */
function MovedHint({ block, onHide }: { block: boolean; onHide: () => void }) {
  return (
    <p
      data-slot="prep-moved-hint"
      className={cn(
        'inline-flex animate-in items-center gap-1.5 rounded-lg border border-dashed bg-card py-0.5 pr-0.5 pl-2.5 text-caption font-semibold text-foreground duration-150 fade-in-0',
        block && 'self-start',
      )}
    >
      {PREP_MOVED}
      {/* On a laptop the hint sits left of the button, so the arrow points at it. */}
      {block ? null : <MoveRight aria-hidden="true" className="size-3.5 text-muted-foreground" />}
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        aria-label={HIDE_HINT}
        className="touch:size-11"
        onClick={onHide}
      >
        <X aria-hidden="true" />
      </Button>
    </p>
  )
}

/**
 * The button, its dialog and the one-time hint (see the module text). `block` is the phone's
 * full-width button under the title.
 */
export function PrepCall({
  onPick,
  block = false,
}: {
  onPick: (target: PrepTarget) => void
  block?: boolean
}) {
  const [open, setOpen] = useState(false)
  const picked = useRef(false)
  const button = useRef<HTMLButtonElement>(null)
  const seen = usePrepHintSeen()
  const phone = useMediaQuery(PHONE)
  // The dialog fills a phone's screen, so it reads as a page: Back closes it, not Companies.
  useBackStep(open && phone, () => {
    setOpen(false)
  })
  // Hiding the hint takes its button away: the focus goes on to "Prep a call".
  const hideHint = (): void => {
    markPrepHintSeen()
    button.current?.focus()
  }

  const pick = (target: PrepTarget): void => {
    picked.current = true
    setOpen(false)
    onPick(target)
  }

  return (
    <div
      data-slot="prep-call"
      className={cn('flex items-center gap-2', block ? 'flex-col items-stretch' : 'flex-wrap')}
    >
      {seen || block ? null : <MovedHint block={false} onHide={hideHint} />}
      <Button
        ref={button}
        type="button"
        {...{ [PREP_CALL_BUTTON]: '' }}
        size={block ? 'lg' : 'sm'}
        className={cn(block && 'w-full')}
        onClick={() => {
          picked.current = false
          markPrepHintSeen()
          setOpen(true)
        }}
      >
        <PhoneCall aria-hidden="true" />
        {PREP_A_CALL}
      </Button>
      {seen || !block ? null : <MovedHint block onHide={hideHint} />}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          showCloseButton={!phone}
          // Near the top on a laptop, so the box stays put as the matches come; the whole screen on
          // a phone, with the box at the top above the keyboard.
          className="top-[12dvh] flex max-h-[76dvh] translate-y-0 flex-col gap-4 p-5 sm:max-w-xl max-sm:top-0 max-sm:left-0 max-sm:h-dvh max-sm:max-h-none max-sm:max-w-none max-sm:translate-x-0 max-sm:rounded-none max-sm:border-0 max-sm:p-4 max-sm:pt-[max(1rem,env(safe-area-inset-top))]"
          // The cursor goes straight into the box (on a phone, not the close button above it).
          onOpenAutoFocus={(event) => {
            event.preventDefault()
            if (event.currentTarget instanceof HTMLElement) {
              event.currentTarget.querySelector<HTMLElement>('[cmdk-input]')?.focus()
            }
          }}
          onCloseAutoFocus={(event) => {
            // No trigger of Radix's own here, so the focus is put back by hand: on the button, or
            // left in the prep panel a pick opened.
            event.preventDefault()
            if (picked.current && focusMovedOn()) return
            button.current?.focus()
          }}
        >
          <DialogHeader className="pr-10 text-left">
            <DialogTitle>{WHO_TO_CALL}</DialogTitle>
            <DialogDescription>{PREP_DIALOG_LINE}</DialogDescription>
          </DialogHeader>
          {phone ? (
            <DialogClose asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                className="absolute top-[max(0.75rem,env(safe-area-inset-top))] right-3"
              >
                <XIcon aria-hidden="true" />
                <span className="sr-only">Close</span>
              </Button>
            </DialogClose>
          ) : null}
          <PrepFinder onPick={pick} />
        </DialogContent>
      </Dialog>
    </div>
  )
}
