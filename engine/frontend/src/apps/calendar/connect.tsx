/**
 * The "Connect Outlook calendar" button (PLAN-V35 T6-2): Navy where it is the page's next step, an
 * outline on Home. It is off from the press until the page is left for Microsoft
 * (`use-connect.ts`). In the page's header it says "Connect Outlook", where "Book a meeting" would
 * be (PLAN-V41 choice 12).
 */
import { Button } from '@/components/ui/button'
import { useConnectOutlook } from './use-connect'
import { CONNECT, OPENING_MICROSOFT } from './words'

export function ConnectButton({
  variant = 'default',
  size = 'default',
  label = CONNECT,
  className,
}: {
  variant?: 'default' | 'outline'
  size?: 'default' | 'sm'
  label?: string
  className?: string
}) {
  const { connect, busy } = useConnectOutlook()
  return (
    <Button
      type="button"
      variant={variant}
      size={size}
      className={className}
      disabled={busy}
      aria-busy={busy || undefined}
      onClick={connect}
    >
      {busy ? OPENING_MICROSOFT : label}
    </Button>
  )
}
