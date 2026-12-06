import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { SourceLink } from './source-link'

describe('the source link', () => {
  it('opens a web page in a new tab, says its host, and is 44px tall on touch (PLAN-V33 T5-5)', () => {
    render(<SourceLink href="https://news.example.com/northwind-moves" />)

    const link = screen.getByRole('link', { name: /^news\.example\.com.*opens in a new tab/ })
    expect(link).toHaveAttribute('href', 'https://news.example.com/northwind-moves')
    expect(link).toHaveAttribute('target', '_blank')
    expect(link).toHaveAttribute('rel', 'noopener noreferrer nofollow')
    // A mouse keeps the text's height; a finger gets 44px, its words in the middle.
    expect(link).toHaveClass('inline-flex', 'items-center', 'touch:min-h-11')
  })

  it('shows an address that is not a web page as text, never as a link', () => {
    render(<SourceLink href="javascript:alert(1)" />)

    expect(screen.queryByRole('link')).not.toBeInTheDocument()
    expect(screen.getByText('javascript:alert(1)')).toBeInTheDocument()
  })
})
