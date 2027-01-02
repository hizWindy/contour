/**
 * A press on a message leaves every box open, with what was typed in it (PLAN-V41 T1-6): the
 * message's own words, and its Undo. A press on the page beside the box still closes it. In the
 * Assistant, a press on a message's Undo used to close the next booking card, and it was lost.
 */
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { describe, expect, it, vi } from 'vitest'
import { BottomSheet } from '@/components/bottom-sheet'
import { MicSheet, MicSheetTitle } from '@/components/motion/mic-sheet'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet'
import { renderWithProviders } from '@/test/render'

interface BoxProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  children: ReactNode
}

const BOXES: Record<string, (props: BoxProps) => ReactNode> = {
  'a dialog': ({ children, ...box }) => (
    <Dialog {...box}>
      <DialogContent>
        <DialogTitle>The box</DialogTitle>
        <DialogDescription>Words</DialogDescription>
        {children}
      </DialogContent>
    </Dialog>
  ),
  'a side panel': ({ children, ...box }) => (
    <Sheet {...box}>
      <SheetContent>
        <SheetTitle>The box</SheetTitle>
        <SheetDescription>Words</SheetDescription>
        {children}
      </SheetContent>
    </Sheet>
  ),
  'a panel beside a list': ({ children, ...box }) => (
    <Sheet modal={false} {...box}>
      <SheetContent>
        <SheetTitle>The box</SheetTitle>
        <SheetDescription>Words</SheetDescription>
        {children}
      </SheetContent>
    </Sheet>
  ),
  'a sheet from the bottom': ({ children, ...box }) => (
    <BottomSheet title="The box" {...box}>
      {children}
    </BottomSheet>
  ),
  'the mic card': ({ children, ...box }) => (
    <MicSheet opener={null} {...box}>
      <MicSheetTitle>The box</MicSheetTitle>
      {children}
    </MicSheet>
  ),
  'the Assistant’s card, with its pill': ({ children, ...box }) => (
    <MicSheet opener={null} aside={<p>The pill</p>} {...box}>
      <MicSheetTitle>The box</MicSheetTitle>
      {children}
    </MicSheet>
  ),
}

function Page({ box, onClose }: { box: string; onClose: () => void }) {
  const [open, setOpen] = useState(true)
  const Box = BOXES[box]
  return (
    <>
      <p>The page</p>
      {Box?.({
        open,
        onOpenChange: (next) => {
          if (!next) onClose()
          setOpen(next)
        },
        children: (
          <label>
            Title <input />
          </label>
        ),
      })}
    </>
  )
}

/** A press as a browser sends it. Radix listens for the first half, and hears a tap as a click. */
function press(element: Element): void {
  fireEvent.pointerDown(element, { button: 0, pointerType: 'mouse' })
  fireEvent.pointerUp(element, { button: 0, pointerType: 'mouse' })
  fireEvent.click(element)
}

describe.each(Object.keys(BOXES))('%s', (box) => {
  it('stays open when a message is pressed, and closes when the page is', async () => {
    const onClose = vi.fn()
    const onUndo = vi.fn()
    renderWithProviders(<Page box={box} onClose={onClose} />)
    fireEvent.change(await screen.findByLabelText('Title'), { target: { value: 'Floor plans' } })
    toast('Booking Northwind.', { action: { label: 'Undo', onClick: onUndo } })
    const words = await screen.findByText('Booking Northwind.')
    // Radix hears presses outside from a moment after the box opened.
    await new Promise((done) => setTimeout(done, 0))

    press(words)
    expect(onClose).not.toHaveBeenCalled()
    press(screen.getByRole('button', { name: 'Undo', hidden: true }))
    expect(onUndo).toHaveBeenCalledOnce()
    expect(onClose).not.toHaveBeenCalled()
    expect(screen.getByLabelText('Title')).toHaveValue('Floor plans')

    press(screen.getByText('The page'))
    await waitFor(() => {
      expect(onClose).toHaveBeenCalledOnce()
    })
    // Sonner removes the message 200 ms after its press, on a timer it never clears.
    await waitFor(() => {
      expect(screen.queryByText('Booking Northwind.')).toBeNull()
    })
  })
})
