import * as React from "react"
import { Toaster as Sonner, useSonner, type ToasterProps } from "sonner"
import {
  CircleCheckIcon,
  ClockIcon,
  InfoIcon,
  OctagonXIcon,
  TriangleAlertIcon,
} from "lucide-react"

/*
  Toasts use our tokens, not Sonner's own colours. The theme follows <html data-theme> when it is
  set, and the computer's setting when it is not. There is no loading spinner: a loading toast
  shows a still clock, because nothing may loop. Its buttons (Undo, Open) are 32px with a mouse
  and 44px on a touch screen, like every other button (PLAN-V23 T4-5).

  Where they start from the bottom edge is `--toast-bottom` (index.css), at every width, so that
  they never cover a button that is needed now (PLAN-V33 choice 38, PLAN-V41 T1-6):
  - Above the row of buttons of an open box, which has `ref={toastsAbove}` (`lib/toasts-above.ts`):
    a panel's foot, like "Log call" in call prep, and a card's "Book it". Only when they would
    meet, and only while the box is open.
  - On a phone, above the Menu at the bottom and any bar that a page pins there too.
  - Otherwise at Sonner's own 24px. The numbers under `offset` and `mobileOffset` are Sonner's own,
    for a page without our CSS.

  Sonner stacks them, so only the newest can be read. But two that can be undone both show whole
  (PLAN-V41 T1-6): two bookings that count down are two decisions, and each has its own Undo.

  A toast can be tapped while a modal sheet or dialog is open: the modal turns taps off for the
  whole page (`pointer-events: none` on the body), so the toaster turns them back on for itself.
  Without it a tap on Undo lands on the sheet underneath. It is set in `style`, not as a class, so
  nothing between the body and the toast can lose it. And no box closes for it (`lib/on-toast.ts`).
*/
function subscribeToTheme(onChange: () => void) {
  const observer = new MutationObserver(onChange)
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-theme"],
  })
  return () => observer.disconnect()
}

function getThemeSnapshot(): ToasterProps["theme"] {
  const forced = document.documentElement.dataset.theme
  return forced === "light" || forced === "dark" ? forced : "system"
}

type Toast = ReturnType<typeof useSonner>["toasts"][number]

/** Its button is Undo: by its label, or a part of its own with that key (a booking's message). */
function canUndo({ action }: Toast): boolean {
  if (React.isValidElement(action)) return action.key === "undo"
  return (
    typeof action === "object" &&
    action !== null &&
    "label" in action &&
    action.label === "Undo"
  )
}

const Toaster = ({ ...props }: ToasterProps) => {
  const { toasts } = useSonner()
  const theme = React.useSyncExternalStore(
    subscribeToTheme,
    getThemeSnapshot,
    () => "system" as const
  )

  return (
    <Sonner
      theme={theme}
      expand={toasts.filter(canUndo).length > 1}
      className="toaster group"
      icons={{
        success: <CircleCheckIcon className="size-4 text-pass" />,
        info: <InfoIcon className="size-4" />,
        warning: <TriangleAlertIcon className="size-4 text-review" />,
        error: <OctagonXIcon className="size-4 text-destructive" />,
        loading: <ClockIcon className="size-4" />,
      }}
      style={
        {
          "--normal-bg": "var(--popover)",
          "--normal-text": "var(--popover-foreground)",
          "--normal-border": "var(--border)",
          "--border-radius": "var(--radius)",
          fontFamily: "var(--font-sans)",
          pointerEvents: "auto",
        } as React.CSSProperties
      }
      offset={{ bottom: "var(--toast-bottom, 24px)" }}
      mobileOffset={{ bottom: "var(--toast-bottom, 16px)" }}
      toastOptions={{
        classNames: {
          toast: "text-ui! shadow-float! font-sans!",
          actionButton:
            "h-8! rounded-md! bg-primary! px-3! text-ui! font-semibold! text-primary-foreground! touch:h-11!",
          cancelButton:
            "h-8! rounded-md! bg-secondary! px-3! text-ui! text-secondary-foreground! touch:h-11!",
        },
      }}
      {...props}
    />
  )
}

export { Toaster }
