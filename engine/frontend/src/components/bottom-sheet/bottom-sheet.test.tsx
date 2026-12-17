import { act, screen, waitFor } from '@testing-library/react'
import { StrictMode, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import { toast } from 'sonner'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MAIN_ID } from '@/shell/in-frame'
import { renderWithProviders } from '@/test/render'
import { BottomSheet, useLeaveSheet } from '.'

/*
  Sheets that come up from the bottom of a phone (PLAN-V33 T5-3, choice 35): the phone's Back
  button, Esc and a tap outside close one; the focus goes in as it opens and back to its button as
  it closes (to the page itself after going to another page); and with reduced motion it is simply
  there. Opening one adds a step to the browser's
  history, and closing it any way takes the step away, so Back never shows the same page twice.
*/

/** The mark the sheet puts on its history step, or undefined on the page's own entry. */
function sheetStep(): unknown {
  const state: unknown = window.history.state
  return typeof state === 'object' && state !== null
    ? (state as Record<string, unknown>)['contour-sheet']
    : undefined
}

/** The page's address, and whether the sheet's step was gone by the time the page changed. */
function Where() {
  const { pathname, search } = useLocation()
  return (
    <p data-testid="where" data-step-gone={sheetStep() === undefined ? 'true' : 'false'}>
      {`${pathname}${search}`}
    </p>
  )
}

/** Goes to Companies in code, the way a search inside a sheet would. */
function SearchButton() {
  const leave = useLeaveSheet()
  const navigate = useNavigate()
  return (
    <button
      type="button"
      onClick={() => {
        leave(() => {
          void navigate('/companies?q=Northwind')
        })
      }}
    >
      Search
    </button>
  )
}

function Page({
  onOpenChange,
  onEscapeKeyDown,
  withField = false,
  inFrame = true,
}: {
  onOpenChange?: (open: boolean) => void
  onEscapeKeyDown?: (event: KeyboardEvent) => void
  withField?: boolean
  /** In the app's frame, with the page itself to take the focus (`MAIN_ID`), as every page is. */
  inFrame?: boolean
}) {
  const [open, setOpen] = useState(false)
  const field = useRef<HTMLInputElement>(null)
  return (
    <div {...(inFrame ? { id: MAIN_ID, tabIndex: -1 } : {})}>
      <button
        type="button"
        onClick={() => {
          setOpen(true)
        }}
      >
        Open the sheet
      </button>
      <BottomSheet
        open={open}
        onOpenChange={(next) => {
          setOpen(next)
          onOpenChange?.(next)
        }}
        title="Find a company"
        onEscapeKeyDown={onEscapeKeyDown}
        {...(withField ? { initialFocus: field } : {})}
      >
        {withField ? <input ref={field} aria-label="Company name" /> : null}
        <button type="button">Northwind</button>
        <Link to="/companies">Companies</Link>
        <Link to="/">Home</Link>
        <SearchButton />
        <button
          type="button"
          onClick={() => {
            setOpen(false)
          }}
        >
          Done
        </button>
      </BottomSheet>
      <Where />
    </div>
  )
}

/** A row whose sheet ticks its task done: the row leaves (inert while it fades) as it closes. */
function LeavingRow() {
  const [open, setOpen] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const next = useRef<HTMLButtonElement>(null)
  return (
    <>
      <div inert={leaving}>
        <button
          type="button"
          onClick={() => {
            setOpen(true)
          }}
        >
          Call Northwind
        </button>
      </div>
      <button ref={next} type="button">
        Email Jo Sample
      </button>
      <BottomSheet
        open={open}
        onOpenChange={setOpen}
        title="Call Northwind"
        returnFocus={() => next.current}
      >
        <button
          type="button"
          onClick={() => {
            setLeaving(true)
            setOpen(false)
          }}
        >
          Done
        </button>
      </BottomSheet>
    </>
  )
}

function sheet() {
  return screen.queryByRole('dialog', { name: 'Find a company' })
}

async function openSheet(user: ReturnType<typeof renderWithProviders>['user']) {
  await user.click(screen.getByRole('button', { name: 'Open the sheet' }))
  await waitFor(() => {
    expect(sheet()).toBeInTheDocument()
  })
}

function where() {
  return screen.getByTestId('where')
}

/** Watches the browser's history: how often a step is added, and how often it goes back. */
function watchHistory() {
  return {
    push: vi.spyOn(window.history, 'pushState'),
    back: vi.spyOn(window.history, 'back'),
  }
}

// A test that ends with a sheet open takes its step away as it is cleared: let that finish first.
beforeEach(async () => {
  await new Promise((done) => setTimeout(done, 30))
})

describe('a sheet from the bottom: what closes it', () => {
  it("adds a step to the browser's history as it opens, and the phone's Back button closes it", async () => {
    const onOpenChange = vi.fn()
    const { user } = renderWithProviders(<Page onOpenChange={onOpenChange} />)
    const history = watchHistory()
    expect(sheetStep()).toBeUndefined()

    await openSheet(user)
    expect(sheetStep()).toBeDefined()
    expect(history.push).toHaveBeenCalledTimes(1)

    act(() => {
      window.history.back()
    })
    await waitFor(() => {
      expect(sheet()).not.toBeInTheDocument()
    })
    expect(onOpenChange).toHaveBeenCalledWith(false)
    // Back took the step away, so the sheet goes back no further, and the page stays.
    await act(async () => {
      await new Promise((done) => setTimeout(done, 20))
    })
    expect(sheetStep()).toBeUndefined()
    expect(history.back).toHaveBeenCalledTimes(1)
    expect(history.push).toHaveBeenCalledTimes(1)
    expect(where()).toHaveTextContent('/')
  })

  it('closes with Esc, and takes its step away without leaving the page', async () => {
    const { user } = renderWithProviders(<Page />)
    const history = watchHistory()
    await openSheet(user)
    expect(sheetStep()).toBeDefined()

    await user.keyboard('{Escape}')
    await waitFor(() => {
      expect(sheet()).not.toBeInTheDocument()
    })
    await waitFor(() => {
      expect(sheetStep()).toBeUndefined()
    })
    // One step back, the one it added: the page under it stays.
    expect(history.back).toHaveBeenCalledTimes(1)
    expect(where()).toHaveTextContent('/')
  })

  it('stays open when the page keeps Esc for a form inside it', async () => {
    const onEscapeKeyDown = vi.fn((event: KeyboardEvent) => {
      event.preventDefault()
    })
    const { user } = renderWithProviders(<Page onEscapeKeyDown={onEscapeKeyDown} />)
    await openSheet(user)

    await user.keyboard('{Escape}')
    expect(onEscapeKeyDown).toHaveBeenCalledTimes(1)
    await act(async () => {
      await new Promise((done) => setTimeout(done, 20))
    })
    expect(sheet()).toBeInTheDocument()
    expect(sheetStep()).toBeDefined()
  })

  it('closes with a tap outside, and takes its step away', async () => {
    const { user } = renderWithProviders(<Page />)
    const history = watchHistory()
    await openSheet(user)

    const overlay = document.querySelector<HTMLElement>('[data-slot=sheet-overlay]')
    expect(overlay).not.toBeNull()
    await user.click(overlay as HTMLElement)
    await waitFor(() => {
      expect(sheet()).not.toBeInTheDocument()
    })
    await waitFor(() => {
      expect(sheetStep()).toBeUndefined()
    })
    expect(history.back).toHaveBeenCalledTimes(1)
    expect(where()).toHaveTextContent('/')
  })

  it("lets a toast's button be tapped while it is open, and stays open", async () => {
    const onUndo = vi.fn()
    const { user } = renderWithProviders(<Page />)
    await openSheet(user)
    // A modal sheet turns taps off for the rest of the page: the toasts turn them back on.
    expect(document.body.style.pointerEvents).toBe('none')

    toast('Moved to On site.', { action: { label: 'Undo', onClick: onUndo } })
    const undo = await screen.findByRole('button', { name: 'Undo', hidden: true })
    expect(undo.closest('[data-sonner-toaster]')).toHaveStyle({ pointerEvents: 'auto' })
    // The test's finger refuses a tap where taps are off, as a phone's does.
    await user.click(undo)

    expect(onUndo).toHaveBeenCalledTimes(1)
    expect(sheet()).toBeInTheDocument()
    expect(sheetStep()).toBeDefined()
    // Sonner removes the toast 200 ms later on a timer it never clears: wait for it here.
    await waitFor(() => {
      expect(screen.queryByText('Moved to On site.')).not.toBeInTheDocument()
    })
  })

  it('closes with its own close button, and when the page closes it', async () => {
    const { user } = renderWithProviders(<Page />)
    await openSheet(user)
    await user.click(screen.getByRole('button', { name: 'Close' }))
    await waitFor(() => {
      expect(sheet()).not.toBeInTheDocument()
    })
    await waitFor(() => {
      expect(sheetStep()).toBeUndefined()
    })

    await openSheet(user)
    await user.click(screen.getByRole('button', { name: 'Done' }))
    await waitFor(() => {
      expect(sheet()).not.toBeInTheDocument()
    })
    await waitFor(() => {
      expect(sheetStep()).toBeUndefined()
    })
    expect(where()).toHaveTextContent('/')
  })

  it("adds one step, not two, under React's StrictMode", async () => {
    const { user } = renderWithProviders(
      <StrictMode>
        <Page />
      </StrictMode>,
    )
    const history = watchHistory()
    await openSheet(user)
    // Long enough for a step a second run of the effect would take away.
    await act(async () => {
      await new Promise((done) => setTimeout(done, 20))
    })
    expect(history.push).toHaveBeenCalledTimes(1)
    expect(history.back).not.toHaveBeenCalled()
    expect(sheetStep()).toBeDefined()
    expect(sheet()).toBeInTheDocument()

    await user.keyboard('{Escape}')
    await waitFor(() => {
      expect(sheetStep()).toBeUndefined()
    })
    expect(history.back).toHaveBeenCalledTimes(1)
  })
})

describe('a sheet from the bottom: leaving for another page', () => {
  it('closes on a link, takes its step away, then goes', async () => {
    const { user } = renderWithProviders(<Page />)
    await openSheet(user)

    await user.click(screen.getByRole('link', { name: 'Companies' }))
    await waitFor(() => {
      expect(where()).toHaveTextContent('/companies')
    })
    expect(sheet()).not.toBeInTheDocument()
    // The step was gone before the page changed, so the new page takes its place.
    expect(where()).toHaveAttribute('data-step-gone', 'true')
    expect(sheetStep()).toBeUndefined()
  })

  it('only closes on a link to the page you are on', async () => {
    const { user } = renderWithProviders(<Page />)
    await openSheet(user)

    await user.click(screen.getByRole('link', { name: 'Home' }))
    await waitFor(() => {
      expect(sheet()).not.toBeInTheDocument()
    })
    await waitFor(() => {
      expect(sheetStep()).toBeUndefined()
    })
    expect(where()).toHaveTextContent('/')
  })

  it('leaves in code the same way (useLeaveSheet)', async () => {
    const { user } = renderWithProviders(<Page />)
    await openSheet(user)

    await user.click(screen.getByRole('button', { name: 'Search' }))
    await waitFor(() => {
      expect(where()).toHaveTextContent('/companies?q=Northwind')
    })
    expect(sheet()).not.toBeInTheDocument()
    expect(where()).toHaveAttribute('data-step-gone', 'true')
  })
})

describe('a sheet from the bottom: the focus', () => {
  it('goes into the sheet as it opens, and back to its button as it closes', async () => {
    const { user } = renderWithProviders(<Page />)
    const button = screen.getByRole('button', { name: 'Open the sheet' })
    await openSheet(user)
    expect(sheet()).toContainElement(document.activeElement as HTMLElement)

    await user.keyboard('{Escape}')
    await waitFor(() => {
      expect(button).toHaveFocus()
    })
  })

  it('goes back to its button after Back too', async () => {
    const { user } = renderWithProviders(<Page />)
    const button = screen.getByRole('button', { name: 'Open the sheet' })
    await openSheet(user)

    act(() => {
      window.history.back()
    })
    await waitFor(() => {
      expect(sheet()).not.toBeInTheDocument()
    })
    await waitFor(() => {
      expect(button).toHaveFocus()
    })
  })

  it('goes back to its button after its close button, a tap outside, or a link to the page you are on', async () => {
    const { user } = renderWithProviders(<Page />)
    const button = screen.getByRole('button', { name: 'Open the sheet' })
    const ways: [string, () => Promise<void>][] = [
      ['its close button', () => user.click(screen.getByRole('button', { name: 'Close' }))],
      [
        'a tap outside',
        () =>
          user.click(
            document.querySelector<HTMLElement>('[data-slot=sheet-overlay]') as HTMLElement,
          ),
      ],
      [
        'a link to the page you are on',
        () => user.click(screen.getByRole('link', { name: 'Home' })),
      ],
    ]
    for (const [way, close] of ways) {
      await openSheet(user)
      await close()
      await waitFor(() => {
        expect(sheet(), way).not.toBeInTheDocument()
      })
      await waitFor(() => {
        expect(button, way).toHaveFocus()
      })
      // Its step is gone before it opens again.
      await waitFor(() => {
        expect(sheetStep(), way).toBeUndefined()
      })
    }
    expect(where()).toHaveTextContent('/')
  })

  it('goes to the page itself after a link to another page, not back to its button', async () => {
    const { user } = renderWithProviders(<Page />)
    await openSheet(user)
    await user.click(screen.getByRole('link', { name: 'Companies' }))
    await waitFor(() => {
      expect(where()).toHaveTextContent('/companies')
    })
    // Where "Skip to the page" puts it, so Tab goes on from the new page's top.
    await waitFor(() => {
      expect(document.getElementById(MAIN_ID)).toHaveFocus()
    })
  })

  it('goes to the page itself after leaving in code too (useLeaveSheet)', async () => {
    const { user } = renderWithProviders(<Page />)
    await openSheet(user)
    await user.click(screen.getByRole('button', { name: 'Search' }))
    await waitFor(() => {
      expect(where()).toHaveTextContent('/companies?q=Northwind')
    })
    await waitFor(() => {
      expect(document.getElementById(MAIN_ID)).toHaveFocus()
    })
  })

  it('goes back to its button after leaving, when there is no page to take it (outside the frame)', async () => {
    const { user } = renderWithProviders(<Page inFrame={false} />)
    const button = screen.getByRole('button', { name: 'Open the sheet' })
    await openSheet(user)
    await user.click(screen.getByRole('link', { name: 'Companies' }))
    await waitFor(() => {
      expect(where()).toHaveTextContent('/companies')
    })
    await waitFor(() => {
      expect(button).toHaveFocus()
    })
  })

  it('goes to the next row when the row that opened it is leaving (PLAN-V33 T3-4)', async () => {
    const { user } = renderWithProviders(<LeavingRow />)
    await user.click(screen.getByRole('button', { name: 'Call Northwind' }))
    await waitFor(() => {
      expect(screen.getByRole('dialog', { name: 'Call Northwind' })).toBeInTheDocument()
    })

    await user.click(screen.getByRole('button', { name: 'Done' }))
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Email Jo Sample' })).toHaveFocus()
    })
  })

  it('goes to the field it names first, when it names one', async () => {
    const { user } = renderWithProviders(<Page withField />)
    await openSheet(user)
    expect(screen.getByRole('textbox', { name: 'Company name' })).toHaveFocus()
  })
})

describe('a sheet from the bottom: motion', () => {
  it('rises and fades in, and goes quicker', async () => {
    const { user } = renderWithProviders(<Page />)
    await openSheet(user)
    const box = sheet()
    expect(box).toHaveAttribute('data-side', 'bottom')
    expect(box).not.toHaveAttribute('data-still')
    expect(box).toHaveClass(
      'data-open:animate-in',
      'data-[side=bottom]:data-open:slide-in-from-bottom-10',
      'data-closed:duration-150',
    )
    expect(box).not.toHaveClass('animate-none!')
  })

  it('appears without sliding with reduced motion', async () => {
    vi.spyOn(window, 'matchMedia').mockImplementation((query: string): MediaQueryList => ({
      matches: query.includes('prefers-reduced-motion'),
      media: query,
      onchange: null,
      addListener: () => undefined,
      removeListener: () => undefined,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      dispatchEvent: () => false,
    }))
    const { user } = renderWithProviders(<Page />)
    await openSheet(user)
    const box = sheet()
    expect(box).toHaveAttribute('data-still', 'true')
    // No animation at all, so it doesn't slide: it is simply there, and goes at once.
    expect(box).toHaveClass('animate-none!')
  })
})

describe('a sheet from the bottom: its parts', () => {
  it('has its title as its name, a close button, and no pills', async () => {
    const { user } = renderWithProviders(<Page />)
    await openSheet(user)
    const box = sheet() as HTMLElement
    expect(screen.getByRole('heading', { name: 'Find a company' })).toBeInTheDocument()
    // 44px on touch, like every button.
    expect(screen.getByRole('button', { name: 'Close' })).toHaveClass('touch:size-11')
    expect(box).toHaveClass('rounded-t-lg', 'max-h-[85dvh]')
    expect(box.className).not.toMatch(/rounded(?:-[a-z]{1,2})?-(?:full|xl|2xl)/)
    expect(box.className).toContain('env(safe-area-inset-bottom)')
  })
})
