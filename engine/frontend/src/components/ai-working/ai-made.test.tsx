/**
 * The AI-made mark (PLAN-V31 T2-5, choice 21): the Cpu icon and "Written by AI. Check it before you
 * send it.", "Edited by you" after an edit, and only "Written by AI" where the page says the rest.
 */
import { screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { renderWithProviders } from '@/test/render'
import { AiMadeMark } from './ai-made'
import { AI_MADE, EDITED_BY_YOU, WRITTEN_BY_AI } from './words'

const mark = () => document.querySelector<HTMLElement>('[data-slot=ai-made]')

describe('the AI-made mark', () => {
  it('says AI wrote it and to check it before it is sent', () => {
    renderWithProviders(<AiMadeMark />)
    expect(AI_MADE).toBe('Written by AI. Check it before you send it.')
    expect(screen.getByText(AI_MADE)).toBeInTheDocument()
    expect(mark()).toHaveAttribute('data-by', 'ai')
    // The icon is only a picture: the words say it.
    expect(mark()?.querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
    expect(mark()?.querySelector('svg')).toHaveClass('lucide-cpu')
  })

  it('says "Edited by you", with the pen, once the person changed the words', () => {
    const { rerender } = renderWithProviders(<AiMadeMark edited={false} />)
    rerender(<AiMadeMark edited />)
    expect(screen.getByText(EDITED_BY_YOU)).toBeInTheDocument()
    expect(screen.queryByText(AI_MADE)).not.toBeInTheDocument()
    expect(mark()).toHaveAttribute('data-by', 'you')
    expect(mark()?.querySelector('svg')).toHaveClass('lucide-pen-line')
  })

  it('names a teammate who made the edit, with the pen, and says nothing of them before it', () => {
    const { rerender } = renderWithProviders(<AiMadeMark by="Sam Sample" />)
    expect(mark()).toHaveAttribute('data-by', 'ai')
    rerender(<AiMadeMark edited by="Sam Sample" />)
    expect(mark()).toHaveTextContent(/^Edited by Sam Sample$/)
    expect(mark()).toHaveAttribute('data-by', 'person')
    expect(mark()?.querySelector('svg')).toHaveClass('lucide-pen-line')
    // No name, or only spaces: it was the person's own edit.
    rerender(<AiMadeMark edited by=" " />)
    expect(mark()).toHaveTextContent(EDITED_BY_YOU)
  })

  it('says only "Written by AI" where the page already says to check it', () => {
    renderWithProviders(<AiMadeMark brief />)
    expect(mark()).toHaveTextContent(new RegExp(`^${WRITTEN_BY_AI}$`))
  })

  it('says when, in the page’s own words, until the person changes what AI wrote', () => {
    const line = 'Written by AI at 6:41 am from your calls, meetings and deals.'
    const { rerender } = renderWithProviders(<AiMadeMark words={line} />)
    expect(mark()).toHaveTextContent(line)
    expect(mark()).toHaveAttribute('data-by', 'ai')
    expect(mark()?.querySelector('svg')).toHaveClass('lucide-cpu')
    rerender(<AiMadeMark words={line} edited />)
    expect(mark()).toHaveTextContent(new RegExp(`^${EDITED_BY_YOU}$`))
  })

  it('never says AI-powered, and has no sparkle', () => {
    renderWithProviders(<AiMadeMark />)
    expect(mark()?.textContent).not.toMatch(/powered/i)
    expect(mark()?.querySelector('svg')?.getAttribute('class')).not.toMatch(/sparkle/)
  })
})
