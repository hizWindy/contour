import { render, screen } from '@testing-library/react'
import { History } from 'lucide-react'
import { describe, expect, it } from 'vitest'
import { Tile, TileFoot, TileLine } from '.'

describe('the shared tile (PLAN-V38 choice 29)', () => {
  it('is a region named by its heading, with "tile" as its slot, which the faint glass reaches', () => {
    render(
      <Tile name="changed" title="Changed since 9 Dec">
        <TileLine>2 new, 2 values up and 2 dates moved.</TileLine>
      </Tile>,
    )

    const tile = screen.getByRole('region', { name: 'Changed since 9 Dec' })
    expect(tile).toHaveAttribute('data-slot', 'tile')
    expect(tile).toHaveAttribute('data-tile', 'changed')
    expect(screen.getByRole('heading', { level: 2, name: 'Changed since 9 Dec' })).toHaveClass(
      'text-section',
      'font-semibold',
    )
  })

  it("keeps Today's own slot, so Today's tiles stay solid", () => {
    render(<Tile name="tasks" title="Tasks" slot="today-tile" />)

    expect(screen.getByRole('region', { name: 'Tasks' })).toHaveAttribute('data-slot', 'today-tile')
  })

  it('turns the title into a quiet label over one big number, beside its Stone icon tile', () => {
    const { container } = render(
      <Tile name="changed" title="Changed since 9 Dec" icon={History} figure="6 projects" />,
    )

    const heading = screen.getByRole('heading', { level: 2, name: 'Changed since 9 Dec' })
    expect(heading).toHaveClass('text-caption', 'text-muted-foreground')
    const figure = screen.getByText('6 projects')
    expect(figure).toHaveClass('text-title', 'font-semibold', 'tabular-nums')
    // The icon is decoration on the quiet Stone tile: the heading already names the tile.
    const iconTile = container.querySelector('[aria-hidden="true"]')
    expect(iconTile).toHaveClass('bg-secondary', 'text-muted-foreground', 'size-10')
    expect(iconTile?.querySelector('svg')).not.toBeNull()
  })

  it('puts a plain foot at the bottom with no line, and a link foot over a line', () => {
    const { rerender } = render(
      <Tile name="one" title="One">
        <TileFoot plain>
          <button type="button">Update now</button>
        </TileFoot>
      </Tile>,
    )
    const plain = screen.getByRole('button', { name: 'Update now' }).parentElement
    expect(plain).toHaveClass('mt-auto', 'pb-4')
    expect(plain).not.toHaveClass('border-t')

    rerender(
      <Tile name="one" title="One">
        <TileFoot>
          <a href="/tasks">See all tasks</a>
        </TileFoot>
      </Tile>,
    )
    expect(screen.getByRole('link', { name: 'See all tasks' }).parentElement).toHaveClass(
      'mt-auto',
      'border-t',
      'py-3',
    )
  })
})
