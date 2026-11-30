/**
 * A review line with its sources (PLAN-V29 choice 33: every line cites a fact, or it's dropped):
 * the text, then a chip for each source, F for the deal, C for a call, R for the research report,
 * with its label and date in a tooltip, and a link where there is one. The chips are call prep's
 * (`source-chip.tsx`).
 */
import { SourceChip } from '@/apps/companies/source-chip'
import type { SourceMap } from './review-data'

export function Sourced({
  text,
  ids,
  sources,
}: {
  text: string
  ids: readonly string[]
  sources: SourceMap
}) {
  return (
    <>
      <span>{text}</span>
      {ids.length > 0 ? (
        <span className="ml-1.5 inline-flex flex-wrap gap-1 align-middle">
          {ids.map((id) => (
            <SourceChip key={id} id={id} source={sources.get(id)} />
          ))}
        </span>
      ) : null}
    </>
  )
}
