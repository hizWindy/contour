/**
 * A review line with where it came from (PLAN-V29 choice 33: every line cites a fact, or it's
 * dropped). PLAN-V32 T1-2, choice 6: the text, then one plain source line under it, like "Call,
 * 12 Nov" or "From the HubSpot deal and a call", built from each source's kind and date by the
 * shared piece (`components/sources/`). The fact ids stay in the data. A click on the line lists
 * each source, and a link into HubSpot hides for someone with no HubSpot user (PLAN-V23 T3-4).
 */
import { SourceLine } from '@/components/sources'
import { plainSourcesOf, type SourceMap } from './review-data'

export function Sourced({
  text,
  ids,
  sources,
  id,
}: {
  text: string
  ids: readonly string[]
  sources: SourceMap
  /** The text's own id, so a button can name it as its description without its source line. */
  id?: string
}) {
  return (
    <>
      <span id={id}>{text}</span>
      <SourceLine sources={plainSourcesOf(ids, sources)} className="mt-0.5" />
    </>
  )
}
