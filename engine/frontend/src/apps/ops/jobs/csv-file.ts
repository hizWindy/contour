/**
 * What the page checks of a picked file before it is sent (PLAN-V35 T4-3): that it is a CSV, and
 * that it is no bigger than the server takes. A file of its own, so it is tested without a page.
 */
import { FILE_NOT_CSV, FILE_TOO_BIG } from './words'

/** The server's limit (`csv_load.MAX_BYTES`): 2 MB. */
export const MAX_BYTES = 2 * 1024 * 1024

/** Why a picked file can't be sent, or null when it can. */
export function fileProblem(file: { name: string; size: number }): string | null {
  if (!/\.csv$/i.test(file.name)) return FILE_NOT_CSV
  if (file.size > MAX_BYTES) return FILE_TOO_BIG
  return null
}
