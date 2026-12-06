import * as React from "react"
import { Checkbox as CheckboxPrimitive } from "radix-ui"
import { CheckIcon } from "lucide-react"

import { cn } from "@/lib/utils"

/*
  The box is 16px. Its invisible ::after, which sits inside the 1px border, grows what you can hit:
  to 22px with a mouse (DESIGN.md asks 24: TBC), and to 44px on touch (DESIGN.md "Touch", PLAN-V33
  T5-5). On touch a Field's row with a checkbox is 44px tall too, so one box's hit area never cuts
  into the next one's.
*/
function Checkbox({
  className,
  ...props
}: React.ComponentProps<typeof CheckboxPrimitive.Root>) {
  return (
    <CheckboxPrimitive.Root
      data-slot="checkbox"
      className={cn(
        "peer relative flex size-4 shrink-0 items-center justify-center rounded-sm border border-input bg-card transition-colors after:absolute after:-inset-1 touch:after:-inset-3.75 group-has-disabled/field:opacity-50 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive data-checked:border-primary data-checked:bg-primary data-checked:text-primary-foreground",
        className
      )}
      {...props}
    >
      <CheckboxPrimitive.Indicator
        data-slot="checkbox-indicator"
        className="grid place-content-center text-current [&>svg]:size-3.5"
      >
        <CheckIcon aria-hidden="true" />
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  )
}

export { Checkbox }
