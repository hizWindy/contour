/**
 * Export to Excel (PLAN-V38 T2-5; PLAN-V40 choices 40 and 47): a button in the page's header, right
 * after Sync with HubSpot, for either tick. It downloads the whole list as a real Excel file
 * (`key-projects-2026-12-21.xlsx`): a "Key projects" sheet to read and print, section by section
 * with each section's total, and a plain "Data" sheet. It saves the file the way the app already
 * does (`lib/download.ts`, as Card coding does). The file carries client names, so it is never
 * emailed, and the server never caches it.
 *
 * While the file comes the button says "Exporting…" and takes no second press. A failed export
 * says why in the server's plain words (PLAN-V15).
 */
import { useRef, useState } from 'react'
import { fetchProjectsFile } from '@/api/hooks/strategy-projects'
import { Button } from '@/components/ui/button'
import { saveFile } from '@/lib/download'
import { toastProblem } from '@/lib/problems'
import { cn } from '@/lib/utils'
import { ICONS } from '../kit'
import { EXPORT_TO_EXCEL, EXPORTING, exportName } from './words'

export function ExportButton({ today, className }: { today: string; className?: string }) {
  const [busy, setBusy] = useState(false)
  // A second press before the page draws again makes no second file.
  const running = useRef(false)
  const run = async (): Promise<void> => {
    if (running.current) return
    running.current = true
    setBusy(true)
    try {
      const file = await fetchProjectsFile(exportName(today))
      saveFile(file.blob, file.filename)
    } catch (error) {
      toastProblem(error)
    } finally {
      running.current = false
      setBusy(false)
    }
  }
  return (
    <Button
      type="button"
      variant="outline"
      className={cn('touch:h-11', className)}
      aria-disabled={busy || undefined}
      data-slot="export-key-projects"
      onClick={() => void run()}
    >
      <ICONS.exportExcel aria-hidden="true" />
      {busy ? EXPORTING : EXPORT_TO_EXCEL}
    </Button>
  )
}
