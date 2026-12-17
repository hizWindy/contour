/**
 * A transcript file the server can read (PLAN-V38 choice 28): a .vtt, .srt, .txt or .docx file of
 * 1 MB at most. The upload checks it before it is sent, in the server's own words, so a PDF or a
 * big file is refused at once.
 */
import { PDF_LINE, TOO_BIG, WRONG_KIND } from './words'

/** The kinds the server reads, and the largest file it takes (`transcript.FILE_MAX`). */
export const KINDS_READ = ['.vtt', '.srt', '.txt', '.docx'] as const
export const FILE_MAX = 1_000_000

/** Why a file can't go, in the server's own words, or null when it can. */
export function refusalOf(file: File): string | null {
  const name = file.name.toLowerCase()
  if (name.endsWith('.pdf')) return PDF_LINE
  if (!KINDS_READ.some((kind) => name.endsWith(kind))) return WRONG_KIND
  if (file.size > FILE_MAX) return TOO_BIG
  return null
}
