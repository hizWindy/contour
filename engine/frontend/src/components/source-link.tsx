import { ExternalLink } from 'lucide-react'
import { hostOf, namedSource, safeHref } from '@/lib/safe-href'
import { cn } from '@/lib/utils'

export interface SourceLinkProps {
  /** The address from the backend. Only an http or https address becomes a link. */
  href: string | null | undefined
  /** Text to show instead of the host, like the page title. The host is still shown after it. */
  label?: string
  /**
   * Lets a long link run onto more lines instead of cutting it short, for a narrow column like
   * Signal Hire's record on a phone. Left out, each part keeps one line and ends in "...".
   */
  wrap?: boolean
  className?: string
}

/**
 * How many of a wrapped link's last letters stay with its icon (PLAN-V40 T4-5). A long address
 * that filled its last line pushed the icon onto a line of its own. Now the last letters and the
 * icon move to the next line together.
 */
const TAIL = 6

/**
 * A link to a source, drawn the one safe way: only http and https addresses become links, it
 * opens in a new tab with `noopener noreferrer nofollow`, and it shows the host (`afr.com`) so a
 * person sees where it goes. An address that is not a plain web address is shown as text, never
 * as a link. A source with no page for each company, like Core Signal, shows as its name.
 *
 * On touch the link is 44px tall, its words in the middle (DESIGN.md "Touch", PLAN-V33 T5-5). It
 * stands on a line of its own, or with a few quiet words like "12 Nov · afr.com", and that line
 * grows to fit. None sits inside a sentence today, where it would push the lines apart (WCAG lets
 * a link in running text keep the text's height): TBC if one is ever needed.
 */
export function SourceLink({ href, label, wrap = false, className }: SourceLinkProps) {
  const named = namedSource(href)
  if (named !== null) {
    return (
      <span data-slot="source-link" className={cn('text-muted-foreground', className)}>
        {named}
      </span>
    )
  }
  const safe = safeHref(href)
  const host = hostOf(href)
  const part = wrap ? '[overflow-wrap:anywhere]' : 'truncate'
  if (safe === null || host === null) {
    return (
      <span data-slot="source-link" className={cn('text-muted-foreground', className)}>
        {label ?? (typeof href === 'string' && href !== '' ? href : 'No link')}
        <span className="sr-only"> (not a web link)</span>
      </span>
    )
  }
  const words = label ? `(${host})` : host
  // The host after a label is the quieter of the two.
  const quiet = label ? 'text-muted-foreground' : undefined
  return (
    <a
      data-slot="source-link"
      href={safe}
      target="_blank"
      rel="noopener noreferrer nofollow"
      className={cn(
        'inline-flex max-w-full items-center gap-1 rounded-sm text-foreground underline underline-offset-4 hover:text-muted-foreground touch:min-h-11',
        wrap && 'flex-wrap',
        className,
      )}
    >
      {label ? <span className={part}>{label}</span> : null}
      {wrap ? (
        <span className={part}>
          <span className={quiet}>{words.slice(0, -TAIL)}</span>
          <span data-slot="source-link-end" className="whitespace-nowrap">
            <span className={quiet}>{words.slice(-TAIL)}</span>
            <ExternalLink aria-hidden="true" className="ml-1 inline size-3.5 align-[-0.125em]" />
          </span>
        </span>
      ) : (
        <>
          <span className={cn(part, quiet)}>{words}</span>
          <ExternalLink aria-hidden="true" className="size-3.5 shrink-0" />
        </>
      )}
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  )
}
