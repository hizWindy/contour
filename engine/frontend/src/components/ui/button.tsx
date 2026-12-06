import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { Slot } from "radix-ui"

import { cn } from "@/lib/utils"

/*
  Buttons are 36px tall (24px at the smallest, which is the click target minimum). On a touch
  screen they are 44px (`touch:`, see index.css), `sm` and `icon-sm` too, since a finger needs 44px
  wherever it taps (DESIGN.md "Touch", PLAN-V33 T5-5); `xs` and `icon-xs` are 32px there. Hover
  changes the background only. The focus ring comes from the global :focus-visible rule in index.css.
  Navy (primary) is for the main action on a screen. Links are not Navy.

  A press shrinks the button to 0.98 and springs back (the `press` utility in index.css, which also
  holds the 150ms colour change). It is CSS, not Motion: see the note there.
*/
const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center gap-2 rounded-lg border border-transparent text-ui font-semibold whitespace-nowrap select-none press disabled:pointer-events-none disabled:opacity-50 aria-invalid:border-destructive [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground hover:bg-primary/90",
        outline:
          "border-input bg-card text-foreground hover:bg-muted aria-expanded:bg-muted",
        secondary:
          "bg-secondary text-secondary-foreground hover:bg-border aria-expanded:bg-border",
        ghost: "text-foreground hover:bg-muted aria-expanded:bg-muted",
        destructive:
          "bg-destructive text-destructive-foreground hover:bg-destructive/90",
        link: "rounded-sm text-foreground underline underline-offset-4 hover:text-muted-foreground",
      },
      size: {
        default: "h-9 px-4 touch:h-11",
        xs: "h-6 gap-1 rounded-md px-2 text-caption touch:h-8 [&_svg:not([class*='size-'])]:size-3.5",
        sm: "h-8 px-3 touch:h-11",
        lg: "h-10 px-6 touch:h-12",
        icon: "size-9 touch:size-11",
        "icon-xs": "size-6 rounded-md touch:size-8 [&_svg:not([class*='size-'])]:size-3.5",
        "icon-sm": "size-8 touch:size-11",
        "icon-lg": "size-10 touch:size-12",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

function Button({
  className,
  variant = "default",
  size = "default",
  asChild = false,
  ...props
}: React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean
  }) {
  const Comp = asChild ? Slot.Root : "button"

  return (
    <Comp
      data-slot="button"
      data-variant={variant}
      data-size={size}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  )
}

export { Button, buttonVariants }
