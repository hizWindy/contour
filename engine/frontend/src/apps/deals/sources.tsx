/**
 * A review line with where it came from (PLAN-V29 choice 33: every line cites a fact, or it's
 * dropped). PLAN-V32 T1-2, choice 6: the text, then one plain source line under it, like "Call,
 * 12 Nov" or "From the HubSpot deal and a call", built from each source's kind and date by the
 * shared piece (`components/sources/`). The fact ids stay in the data. A click on the line lists
 * each source, and a link into HubSpot hides for someone with no HubSpot user (PLAN-V23 T3-4).
 *
 * On a deal's page (PLAN-V32 T2-4), a list's row has its source line after its text, "· Call, 19
 * Oct", as Since your last contact's signs have theirs, so the page stays near 1,300px (TBC at
 * the look). The one sentence of "Do this week" keeps its line under it.
 */
import { SourceLine, type PlainSource } from '@/components/sources'
import { plainSourcesOf, type SourceMap } from './review-data'

export function Sourced({
  text,
  ids,
  sources,
  id,
  inline = false,
}: {
  text: string
  ids: readonly string[]
  sources: SourceMap
  /** The text's own id, so a button can name it as its description without its source line. */
  id?: string
  /**
   * A list's row: the source line follows the text after a "·", as Since your last contact's
   * signs do, and wraps under it when it doesn't fit. Without it, the line sits under the text.
   */
  inline?: boolean
}) {
  const plain = plainSourcesOf(ids, sources)
  if (inline) {
    return (
      <>
        <span id={id}>{text}</span>
        <SourceAfter sources={plain} />
      </>
    )
  }
  return (
    <>
      <span id={id}>{text}</span>
      <SourceLine sources={plain} className="mt-0.5" />
    </>
  )
}

/** A row's source line after its text: "· Call, 19 Oct". The dot stays with the text. */
export function SourceAfter({ sources }: { sources: PlainSource[] }) {
  if (sources.length === 0) return null
  return (
    <>
      <span aria-hidden="true" className="text-caption text-muted-foreground">
        {'\u00a0· '}
      </span>
      <SourceLine sources={sources} className="inline-flex" />
    </>
  )
}
