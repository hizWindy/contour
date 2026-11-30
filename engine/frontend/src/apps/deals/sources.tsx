/**
 * A review line with its sources (PLAN-V29 choice 33: every line cites a fact, or it's dropped):
 * the text, then a chip for each source, F for the deal, C for a call, R for the research report,
 * with its label and date in a tooltip, and a link where there is one. The chips are call prep's
 * (`source-chip.tsx`). A call's link opens it in HubSpot, so someone with no HubSpot user gets the
 * chip without it (PLAN-V23 T3-4).
 */
import { SourceChip } from '@/apps/companies/source-chip'
import { useOpensHubSpot } from '@/auth/hubspot-user'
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
  const opens = useOpensHubSpot()
  return (
    <>
      <span>{text}</span>
      {ids.length > 0 ? (
        <span className="ml-1.5 inline-flex flex-wrap gap-1 align-middle">
          {ids.map((id) => {
            const source = sources.get(id)
            const shown =
              source && !opens && source.kind === 'call' ? { ...source, url: null } : source
            return <SourceChip key={id} id={id} source={shown} />
          })}
        </span>
      ) : null}
    </>
  )
}
