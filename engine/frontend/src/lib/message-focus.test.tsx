/**
 * Where the focus goes after an Undo in a message (PLAN-V41 T3-9), with Sonner's own messages: to the
 * row that came back, never to the top of the page.
 */
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent, { type UserEvent } from '@testing-library/user-event'
import { useState } from 'react'
import { toast } from 'sonner'
import { afterEach, describe, expect, it } from 'vitest'
import { Toaster } from '@/components/ui/sonner'
import { focusUndone } from './message-focus'

interface Props {
  /** How long after Undo the row is drawn. Null: it never is, as on another page. */
  after?: number | null
  /** The focus is in an open panel as Undo is pressed, and the list is behind it. */
  panel?: boolean
}

/** Three rows. Taking Jo off moves the focus on to Priya, and a message offers Undo. */
function List({ after = 0, panel = false }: Props) {
  const [gone, setGone] = useState(false)
  const [drawn, setDrawn] = useState(0)
  const takeOff = (): void => {
    setGone(true)
    screen.getByText(panel ? 'Close' : 'Priya').focus()
    toast('Stopped trying Jo.', {
      action: {
        label: 'Undo',
        onClick: () => {
          if (after !== null) {
            setTimeout(() => {
              setGone(false)
            }, after)
          }
          toast('Undone. Jo is back.')
          focusUndone('[data-row="Jo"]')
        },
      },
    })
  }
  return (
    <>
      <button type="button" onClick={takeOff}>
        Stop trying
      </button>
      <button
        type="button"
        onClick={() => {
          setDrawn(drawn + 1)
        }}
      >
        Read again
      </button>
      <button
        type="button"
        onClick={() => {
          setGone(true)
        }}
      >
        Say no
      </button>
      <input aria-label="Search" />
      <ul key={drawn}>
        {['Sam', 'Jo', 'Priya'].map((who) =>
          gone && who === 'Jo' ? null : (
            <li key={who} data-row={who} tabIndex={-1}>
              {who}
            </li>
          ),
        )}
      </ul>
      {panel ? (
        <div role="dialog">
          <button type="button">Close</button>
        </div>
      ) : null}
      <Toaster />
    </>
  )
}

/** Jo is off the list, and Undo is on screen. */
async function stopped(props: Props = {}): Promise<UserEvent> {
  const user = userEvent.setup()
  render(<List {...props} />)
  await user.click(screen.getByRole('button', { name: 'Stop trying' }))
  expect(screen.queryByText('Jo')).toBeNull()
  await screen.findByRole('button', { name: 'Undo' })
  return user
}

function undo(user: UserEvent): Promise<void> {
  return user.click(screen.getByRole('button', { name: 'Undo' }))
}

/** Something that happens on the page by itself. A person's press would take the focus. */
function byItself(name: string): void {
  act(() => {
    screen.getByRole('button', { name }).click()
  })
}

/** Long enough for the page to have drawn what it was going to. */
async function aMoment(): Promise<void> {
  await act(() => new Promise((done) => setTimeout(done, 150)))
}

afterEach(() => {
  toast.dismiss()
})

describe('after an Undo in a message', () => {
  it('the focus is on the row that came back, by the mouse', async () => {
    const user = await stopped()
    await undo(user)
    await waitFor(() => {
      expect(screen.getByText('Jo')).toHaveFocus()
    })
    expect(await screen.findByText('Undone. Jo is back.')).toBeInTheDocument()
    expect(screen.getByText('Jo')).toHaveFocus()
  })

  it('and by the keyboard: Alt+T, Tab, Tab and Enter', async () => {
    const user = await stopped()
    await user.keyboard('{Alt>}t{/Alt}')
    await user.tab()
    await user.tab()
    expect(screen.getByRole('button', { name: 'Undo' })).toHaveFocus()
    await user.keyboard('{Enter}')
    await waitFor(() => {
      expect(screen.getByText('Jo')).toHaveFocus()
    })
  })

  it('a row that comes back late gets it then, and the row before has it meanwhile', async () => {
    const user = await stopped({ after: 120 })
    await undo(user)
    expect(screen.getByText('Priya')).toHaveFocus()
    await waitFor(() => {
      expect(screen.getByText('Jo')).toHaveFocus()
    })
  })

  it('with no row to go to, it is back where it was before the message', async () => {
    const user = await stopped({ after: null })
    await undo(user)
    await aMoment()
    expect(screen.getByText('Priya')).toHaveFocus()
  })

  it('a person who has moved on keeps their place', async () => {
    const user = await stopped({ after: 60 })
    await undo(user)
    await user.click(screen.getByRole('textbox', { name: 'Search' }))
    await aMoment()
    expect(screen.getByText('Jo')).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'Search' })).toHaveFocus()
  })

  it('an open panel keeps it, as the row is behind it', async () => {
    const user = await stopped({ panel: true })
    await undo(user)
    await aMoment()
    expect(screen.getByText('Jo')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Close' })).toHaveFocus()
  })

  it('a row that its list draws again still has it', async () => {
    const user = await stopped()
    await undo(user)
    await waitFor(() => {
      expect(screen.getByText('Jo')).toHaveFocus()
    })
    const first = screen.getByText('Jo')
    byItself('Read again')
    expect(first).not.toBeInTheDocument()
    await waitFor(() => {
      expect(screen.getByText('Jo')).toHaveFocus()
    })
  })

  it('a row that goes again, as the server said no, leaves it where it was before', async () => {
    const user = await stopped()
    await undo(user)
    await waitFor(() => {
      expect(screen.getByText('Jo')).toHaveFocus()
    })
    byItself('Say no')
    expect(screen.queryByText('Jo')).toBeNull()
    await waitFor(() => {
      expect(screen.getByText('Priya')).toHaveFocus()
    })
  })
})
