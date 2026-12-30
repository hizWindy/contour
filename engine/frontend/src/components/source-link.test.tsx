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

  it('cuts a long part short on one line, or lets it wrap in a narrow column (T4-6)', () => {
    const href = 'https://www.linkedin.com/company/55555'
    const { unmount } = render(<SourceLink href={href} label="Company page" />)
    expect(screen.getByRole('link').querySelectorAll('.truncate')).toHaveLength(2)
    unmount()

    render(<SourceLink href={href} label="Company page" wrap />)
    const link = screen.getByRole('link')
    expect(link).toHaveClass('flex-wrap')
    expect(link.querySelector('.truncate')).toBeNull()
    expect(link).toHaveTextContent(/^Company page\(linkedin\.com\) \(opens in a new tab\)$/)
  })

  it("keeps a wrapped link's icon on the line of its last letters (PLAN-V40 T4-5)", () => {
    const href = 'https://sampleworkplacestrategygroup.example.com.au/about'
    render(<SourceLink href={href} wrap />)
    const link = screen.getByRole('link')
    // The last letters and the icon are one piece that can't break, so a long address that fills
    // its last line never leaves the icon on a line of its own.
    const end = link.querySelector('[data-slot=source-link-end]')
    expect(end).toHaveClass('whitespace-nowrap')
    expect(end).toHaveTextContent(/^com\.au$/)
    expect(end?.querySelector('svg')).not.toBeNull()
    expect(link.querySelectorAll('svg')).toHaveLength(1)
    // The address is whole for a reader and for copying.
    expect(link).toHaveTextContent(
      /^sampleworkplacestrategygroup\.example\.com\.au \(opens in a new tab\)$/,
    )
  })

  it('keeps a short wrapped link whole, with its icon', () => {
    render(<SourceLink href="https://a.io" label="Its site" wrap />)
    const link = screen.getByRole('link')
    expect(link).toHaveTextContent(/^Its site\(a\.io\) \(opens in a new tab\)$/)
    const end = link.querySelector('[data-slot=source-link-end]')
    // "(a.io)" is six letters: all of it stays with the icon.
    expect(end).toHaveTextContent(/^\(a\.io\)$/)
    expect(end?.querySelector('svg')).not.toBeNull()
  })

  it('shows an address that is not a web page as text, never as a link', () => {
    render(<SourceLink href="javascript:alert(1)" />)

    expect(screen.queryByRole('link')).not.toBeInTheDocument()
    expect(screen.getByText('javascript:alert(1)')).toBeInTheDocument()
  })
})
