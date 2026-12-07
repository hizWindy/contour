/**
 * The note for a sign-in at Microsoft that didn't connect (PLAN-V35 T6-2): what happened and what
 * to do, at the top of the Calendar tab, above the Connect button. It stays until it is closed or
 * the page is left. A failure is an alert; a choice (the person cancelled) is a status.
 */
import { Info, TriangleAlert, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { CLOSE_NOTE, RESULT_WORDS, type ConnectTrouble } from './words'

export function ReturnNote({ result, onClose }: { result: ConnectTrouble; onClose: () => void }) {
  const { title, detail } = RESULT_WORDS[result]
  const failed = result === 'refused' || result === 'failed'
  const Icon = failed ? TriangleAlert : Info
  return (
    <div
      role={failed ? 'alert' : 'status'}
      data-slot="return-note"
      data-result={result}
      className="flex items-start gap-3 rounded-lg border bg-card p-4 text-ui text-foreground"
    >
      <Icon aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-muted-foreground" />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p className="font-semibold">{title}</p>
        <p className="text-muted-foreground">{detail}</p>
      </div>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        className="touch:size-11"
        aria-label={CLOSE_NOTE}
        title={CLOSE_NOTE}
        onClick={onClose}
      >
        <X aria-hidden="true" />
      </Button>
    </div>
  )
}
