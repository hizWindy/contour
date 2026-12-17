/**
 * A button that copies text and says "Copied" for 2 seconds, as call prep's does. If the browser
 * won't copy, a toast says to select the text instead.
 *
 * Deals' email and fills show it as a small outline. Actions' head start (PLAN-V38 T6-5) shows it
 * as its pop-up's one Navy button, "Copy the email" (`primary`): copying is that pop-up's next step.
 */
import { Copy } from 'lucide-react'
import { useEffect, useState, type Ref } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'

const COPIED_MS = 2000

export function CopyButton({
  text,
  label,
  primary = false,
  ref,
}: {
  text: string
  label: string
  /** The pop-up's one Navy button, at the full size. Left out: a small outline. */
  primary?: boolean
  ref?: Ref<HTMLButtonElement>
}) {
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return undefined
    const timer = window.setTimeout(() => {
      setCopied(false)
    }, COPIED_MS)
    return () => {
      window.clearTimeout(timer)
    }
  }, [copied])
  return (
    <Button
      ref={ref}
      type="button"
      variant={primary ? 'default' : 'outline'}
      size={primary ? 'default' : 'sm'}
      className="touch:h-11"
      onClick={() => {
        void navigator.clipboard.writeText(text).then(
          () => {
            setCopied(true)
          },
          () => {
            toast.error("It couldn't be copied", { description: 'Select the text and copy it.' })
          },
        )
      }}
    >
      <Copy aria-hidden="true" />
      <span aria-live="polite">{copied ? 'Copied' : label}</span>
    </Button>
  )
}
