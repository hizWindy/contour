/**
 * Two plain checks of Card coding (PLAN-V35 T3-4), apart from the parts that draw, so a test can
 * call them: whether a picked file can be sent, and which accounts match what was typed.
 */
import type { CardAccount } from '@/api/hooks/finance-card'
import { sizeWords } from '../claims/receipt'
import { ACCOUNTS_NOT_CSV, FILE_EMPTY, FILE_NOT_CSV, fileTooBig } from './words'

/** Why a picked file can't be sent, or null when it can. */
export function csvProblem(
  file: { name: string; size: number },
  maxBytes: number,
  kind: 'statement' | 'accounts',
): string | null {
  if (!/\.csv$/i.test(file.name)) return kind === 'statement' ? FILE_NOT_CSV : ACCOUNTS_NOT_CSV
  if (file.size === 0) return FILE_EMPTY
  if (maxBytes > 0 && file.size > maxBytes) {
    return fileTooBig(sizeWords(file.size), sizeWords(maxBytes), kind)
  }
  return null
}

/** The accounts whose code or name holds every typed word, codes that start with it first. */
export function matchAccounts(accounts: readonly CardAccount[], typed: string): CardAccount[] {
  const words = typed.toLowerCase().split(/\s+/).filter(Boolean)
  if (words.length === 0) return [...accounts]
  const first = words[0] ?? ''
  return accounts
    .filter((account) => {
      const text = `${account.code} ${account.name}`.toLowerCase()
      return words.every((word) => text.includes(word))
    })
    .toSorted(
      (one, two) =>
        Number(two.code.toLowerCase().startsWith(first)) -
        Number(one.code.toLowerCase().startsWith(first)),
    )
}
