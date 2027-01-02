import { useState, type Ref } from 'react'
import { Button } from '@/components/ui/button'

/** What a screen reader hears. Everyone else sees the button dim, and come back. */
const TRYING = 'Trying again.'
const FAILED_AGAIN = "That didn't work."

/**
 * The "Try again" of a message (PLAN-V41 T2-11). With `busy`, the message stays while its read is
 * asked for again: the button is dimmed and keeps the focus, and a second press does nothing
 * (DESIGN.md "A busy button keeps the focus"). The message is the same when it fails again, so a
 * screen reader is told that it did. A read that is asked for again by itself isn't spoken of.
 */
export function TryAgainButton({
  ref,
  label = 'Try again',
  busy,
  onPress,
}: {
  ref?: Ref<HTMLButtonElement>
  label?: string
  /** It is being asked for again. Leave it out for a message that goes with the press. */
  busy?: boolean
  onPress: () => void
}) {
  const [was, setWas] = useState(busy)
  const [said, setSaid] = useState('')
  if (busy !== was) {
    setWas(busy)
    if (!busy && said === TRYING) setSaid(FAILED_AGAIN)
  }
  return (
    <>
      <Button
        ref={ref}
        type="button"
        variant="outline"
        size="sm"
        aria-disabled={busy || undefined}
        className="aria-disabled:opacity-50"
        onClick={() => {
          if (busy) return
          setSaid(TRYING)
          onPress()
        }}
      >
        {label}
      </Button>
      {busy === undefined ? null : (
        <span aria-live="polite" className="sr-only">
          {said}
        </span>
      )}
    </>
  )
}
