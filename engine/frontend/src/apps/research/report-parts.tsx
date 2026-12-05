/**
 * Small parts of the Research report's brief (PLAN-V32 T3-4): a part with its heading over a thin
 * line, a source's name with its link ("Property Daily", then the arrow out of the box), and a link
 * that leaves Contour.
 *
 * Every link is drawn the one safe way (`safeHref`): only an http or https address becomes a link,
 * in a new tab with `noopener noreferrer nofollow`, and a screen reader hears that it opens one. A
 * source with no page for each company, like Core Signal's home page, is its name in quiet text.
 */
import { ExternalLink } from 'lucide-react'
import { useId, type ReactNode } from 'react'
import { hostOf, namedSource, safeHref } from '@/lib/safe-href'
import { cn } from '@/lib/utils'
import type { SourceRef } from './report-brief'
import { NEW_TAB, SOURCE_WORDS } from './words'

/** A part of the brief: its heading, then what it holds. No box: a thin line sets parts apart. */
export function Part({
  title,
  children,
  className,
  aside,
}: {
  title: string
  children: ReactNode
  className?: string
  /** A few quiet words at the right of the heading. */
  aside?: ReactNode
}) {
  const titleId = useId()
  return (
    <section aria-labelledby={titleId} className={cn('flex flex-col gap-3', className)}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 id={titleId} className="text-section font-semibold text-balance text-foreground">
          {title}
        </h2>
        {aside ? <span className="text-caption text-muted-foreground">{aside}</span> : null}
      </div>
      {children}
    </section>
  )
}

/** A link to another site: its words, the arrow out of the box, and a new tab. */
export function OutLink({
  href,
  children,
  className,
}: {
  href: string | null | undefined
  children: ReactNode
  className?: string
}) {
  const safe = safeHref(href)
  if (safe === null) return <span className={className}>{children}</span>
  return (
    <a
      href={safe}
      target="_blank"
      rel="noopener noreferrer nofollow"
      className={cn(
        'inline-flex max-w-full items-center gap-1 rounded-sm text-foreground underline underline-offset-4 hover:text-muted-foreground',
        className,
      )}
    >
      {/* Wraps, never cut off (choice 32), and nothing clips its underline. */}
      <span className="min-w-0 wrap-anywhere">{children}</span>
      <ExternalLink aria-hidden="true" className="size-3.5 shrink-0" />
      <span className="sr-only">{NEW_TAB}</span>
    </a>
  )
}

/**
 * Where a line came from, by name, as a link: "Property Daily", or the page's host for the web
 * research ("news.example.com"). Without a page, the source's name in quiet text.
 */
export function SourceName({ source, className }: { source: SourceRef; className?: string }) {
  const named = namedSource(source.url)
  const host = hostOf(source.url)
  if (named !== null || host === null) {
    return (
      <span data-slot="source-name" className={cn('text-muted-foreground', className)}>
        {named ?? SOURCE_WORDS[source.source]}
      </span>
    )
  }
  return (
    <OutLink href={source.url} className={className}>
      {source.source === 'web' ? host : SOURCE_WORDS[source.source]}
    </OutLink>
  )
}

/** A row's sources, one under the other, or nothing. */
export function SourceNames({
  sources,
  className,
}: {
  sources: readonly SourceRef[]
  className?: string
}) {
  if (sources.length === 0) return null
  return (
    <span className={cn('flex min-w-0 flex-col gap-0.5 text-caption', className)}>
      {sources.map((source) => (
        <SourceName key={`${source.source}-${source.url ?? ''}`} source={source} />
      ))}
    </span>
  )
}
