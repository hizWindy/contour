import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createRef } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { renderWithProviders } from '@/test/render'
import { EmailDraft, EmailWords } from '.'

const NOTE = 'Check it, then send it from Outlook.'

describe('an email draft (PLAN-V41 T3-4)', () => {
  it('shows the email, what the page puts under it, and the page’s own line', () => {
    renderWithProviders(
      <EmailDraft under={<p>From the deal</p>} note={NOTE} copies="Hi Jo,">
        <EmailWords subject="Thank you" lines={['Hi Jo,', 'Thank you for your time.']} />
      </EmailDraft>,
    )
    expect(screen.getByText('Subject:').closest('p')).toHaveTextContent('Subject: Thank you')
    expect(screen.getByText('Thank you for your time.')).toBeVisible()
    expect(screen.getByText('From the deal')).toBeVisible()
    expect(screen.getByText(NOTE)).toBeVisible()
  })

  it('has the page’s own boxes in it, and where their save stands beside the line', () => {
    renderWithProviders(
      <EmailDraft note={NOTE} status={<p>Saved.</p>} copies="Hi Jo,">
        <input aria-label="Subject" defaultValue="Thank you" />
      </EmailDraft>,
    )
    expect(screen.getByRole('textbox', { name: 'Subject' })).toHaveValue('Thank you')
    expect(screen.getByText('Saved.').parentElement).toHaveTextContent(`${NOTE}Saved.`)
  })

  it('copies what the page gives it, as it stands', async () => {
    const user = userEvent.setup()
    renderWithProviders(
      <EmailDraft note={NOTE} copies={'Hi Jo,\n\nThank you.'}>
        <EmailWords subject="Thank you" lines={['Hi Jo,']} />
      </EmailDraft>,
    )
    await user.click(screen.getByRole('button', { name: 'Copy the email' }))
    expect(await navigator.clipboard.readText()).toBe('Hi Jo,\n\nThank you.')
    expect(await screen.findByRole('button', { name: 'Copied' })).toBeVisible()
  })

  it('opens the page’s own task form, and has only Copy without one', async () => {
    const user = userEvent.setup()
    const onTask = vi.fn()
    const taskRef = createRef<HTMLButtonElement>()
    const { rerender } = renderWithProviders(
      <EmailDraft note={NOTE} copies="Hi Jo," onTask={onTask} taskRef={taskRef}>
        <EmailWords subject="Thank you" lines={['Hi Jo,']} />
      </EmailDraft>,
    )
    const task = screen.getByRole('button', { name: 'Make it a task' })
    expect(taskRef.current).toBe(task)
    await user.click(task)
    expect(onTask).toHaveBeenCalledOnce()

    rerender(
      <EmailDraft note={NOTE} copies="Hi Jo,">
        <EmailWords subject="Thank you" lines={['Hi Jo,']} />
      </EmailDraft>,
    )
    expect(screen.getAllByRole('button')).toHaveLength(1)
  })
})
