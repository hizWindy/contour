/**
 * The plain source line (PLAN-V32 T1-2, choice 6): one quiet line under an AI line that says where
 * it came from, in words, never in codes: "Call, 2 Nov", "From 10 calls, 8 Sep to 2 Nov", "From
 * the HubSpot deal and 3 calls". Its words and their rules are in `words.ts`.
 *
 * - **A click opens the list:** each source once, with its date, who talked (for a call) and its
 *   link. A link that opens HubSpot hides for someone with no HubSpot user (`useOpensHubSpot`).
 *   Every link goes through `SourceLink`: only a plain web address, in a new tab, with
 *   `noopener noreferrer nofollow`, and its host beside it.
 * - **Keyboard and screen reader:** the line is a button, so Tab reaches it and Enter or Space
 *   opens the list, Esc closes it and the focus comes back. A screen reader hears "Source: from 10
 *   calls, 8 Sep to 2 Nov", that it opens a list, and each source on it.
 * - **Quiet:** caption text in the quieter ink, with a faint underline that darkens on hover, so
 *   the AI line stays the thing to read. The list is the shared popover, growing from the line.
 * - **No fact id** (C1, F3, R1, W2) shows: the ids stay in the data.
 *
 * Its root is a span shown as a block, so it sits under the text it follows, inside a paragraph,
 * a list item or a box alike.
 */
import { useOpensHubSpot } from '@/auth/hubspot-user'
import { SourceLink } from '@/components/source-link'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { melbourneDate } from '@/lib/format'
import { cn } from '@/lib/utils'
import {
  entryWords,
  heardWords,
  OPEN_IN_HUBSPOT,
  opensHubSpot,
  sourceEntries,
  sourceLineWords,
  SOURCES,
  type PlainSource,
  type SourceEntry,
} from './words'

function Entry({ entry, today, opens }: { entry: SourceEntry; today: string; opens: boolean }) {
  const links = entry.urls.filter((url) => opens || !opensHubSpot(entry.kind, url))
  return (
    <li className="flex min-w-0 flex-col gap-0.5">
      <span className="font-semibold text-foreground">{entryWords(entry, today)}</span>
      {entry.who ? <span className="text-caption text-muted-foreground">{entry.who}</span> : null}
      {links.length > 0 ? (
        <span className="flex min-w-0 flex-col items-start gap-1 text-caption">
          {links.map((url) => (
            <SourceLink
              key={url}
              href={url}
              label={opensHubSpot(entry.kind, url) ? OPEN_IN_HUBSPOT : undefined}
            />
          ))}
        </span>
      ) : null}
    </li>
  )
}

export interface SourceLineProps {
  /** The sources the AI line cites, mapped to the plain shape. Nothing: no line. */
  sources: readonly PlainSource[]
  /** Today in Melbourne (`YYYY-MM-DD`): a date shows its year only when it isn't this year. */
  today?: string
  /**
   * False where the text around the line already says the date, like a news item's: the line
   * names its sources only ("Web page"), and the list still dates each one. Default true.
   */
  dates?: boolean
  className?: string
}

export function SourceLine({ sources, today, dates = true, className }: SourceLineProps) {
  const opens = useOpensHubSpot()
  const day = today ?? melbourneDate()
  const line = sourceLineWords(sources, day, dates)
  if (!line) return null
  const entries = sourceEntries(sources)
  return (
    <span data-slot="source-line" className={cn('flex min-w-0', className)}>
      <Popover>
        <PopoverTrigger asChild>
          <button
            type="button"
            aria-label={heardWords(line)}
            className="inline-flex min-h-6 max-w-full items-center rounded-sm text-left text-caption text-muted-foreground underline decoration-input underline-offset-4 transition-colors duration-150 hover:text-foreground hover:decoration-current"
          >
            {line}
          </button>
        </PopoverTrigger>
        <PopoverContent
          align="start"
          aria-label={SOURCES}
          className="w-80 max-w-[calc(100vw-2rem)] gap-0 p-0"
        >
          <ul className="flex max-h-80 flex-col gap-3 overflow-y-auto p-3">
            {entries.map((entry) => (
              <Entry key={entry.key} entry={entry} today={day} opens={opens} />
            ))}
          </ul>
        </PopoverContent>
      </Popover>
    </span>
  )
}
