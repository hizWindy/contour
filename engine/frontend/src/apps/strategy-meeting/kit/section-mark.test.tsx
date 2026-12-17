import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { SectionMark, type SectionTone } from './section-mark'
import { SECTION_TONES } from './section-tones'

describe("a section's colour mark (PLAN-V38 choice 33)", () => {
  it('is a short bar in its section colour, hidden from a screen reader', () => {
    const tones: SectionTone[] = ['now', 'next', 'focus']
    for (const tone of tones) {
      const { container, unmount } = render(<SectionMark tone={tone} />)
      const mark = container.querySelector('[data-slot="section-mark"]')

      expect(mark).toHaveAttribute('aria-hidden', 'true')
      expect(mark).toHaveAttribute('data-tone', tone)
      // 4 by 16px, with the small radius: a bar, never a dot, a pill or a fill.
      expect(mark).toHaveClass('h-4', 'w-1', 'rounded-xs', `bg-section-${tone}`)
      expect(mark).toBeEmptyDOMElement()
      unmount()
    }
  })
})

describe('which colour each section has (one map for the tab)', () => {
  it('is the same in BD and CR: this quarter, next quarter and Focus follow-up', () => {
    expect(SECTION_TONES).toEqual({
      bd_now: 'now',
      bd_next: 'next',
      bd_focus: 'focus',
      cr_now: 'now',
      cr_next: 'next',
    })
  })
})
