/**
 * The sources of the call script on show (PLAN-V10 F1): call prep's F, R and W ids, with their
 * kind, date and link, so each part of the script can say where it came from in one plain line
 * (PLAN-V32 T1-3). The free script has no ids, so it is empty then.
 */
import { createContext } from 'react'
import type { PrepSource } from '@/api/types'
import { plainSource, type PlainSource } from '@/components/sources/words'

export const SourcesContext = createContext<ReadonlyMap<string, PrepSource>>(new Map())

/** A line of the script, or of call prep's answers: what it cites (F3, W1), kept in the data. */
export interface Cites {
  sources: readonly string[]
}

/** The sources some lines cite, in the shared plain shape: each id the prep lists, in order. */
export function citedOf(
  lines: readonly (Cites | null | undefined)[],
  sources: ReadonlyMap<string, PrepSource>,
): PlainSource[] {
  return lines.flatMap((line) =>
    (line?.sources ?? []).flatMap((id) => {
      const source = sources.get(id)
      return source ? [plainSource(source)] : []
    }),
  )
}
