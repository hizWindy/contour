/**
 * Actions' address (PLAN-V40 choices 41, 44 and 45): the search as the server reads it, kept in
 * `?q=` with the view and the tab, and the link that opens Actions on one project.
 */
import { describe, expect, it } from 'vitest'
import { actionsHref, readSearch, readTab, readView, tidySearch, writeSearch } from './params'

describe("Actions' search in the address", () => {
  it('tidies the words as the server does: one space apart, 100 characters at most', () => {
    expect(tidySearch('  jo   northwind ')).toBe('jo northwind')
    expect(tidySearch('   ')).toBe('')
    expect(tidySearch('a'.repeat(140))).toHaveLength(100)
  })

  it('reads the search, or none', () => {
    expect(readSearch(new URLSearchParams('q=Northwind+Traders'))).toBe('Northwind Traders')
    expect(readSearch(new URLSearchParams('view=everyone'))).toBe('')
    expect(readSearch(new URLSearchParams('q=++'))).toBe('')
  })

  it('writes the search and keeps the view, the tab and an open panel', () => {
    const before = new URLSearchParams('view=everyone&tab=later&project=p1')
    const after = writeSearch(before, ' jo  sample ')
    expect(after.toString()).toBe('view=everyone&tab=later&project=p1&q=jo+sample')
    expect(readView(after)).toBe('everyone')
    expect(readTab(after)).toBe('later')
    // No words: no search in the address.
    expect(writeSearch(after, '  ').toString()).toBe('view=everyone&tab=later&project=p1')
    // The address given is left as it was.
    expect(before.has('q')).toBe(false)
  })

  it("links to Actions on Everyone with a project in its search box, whatever its name's signs", () => {
    expect(actionsHref('Northwind Traders')).toBe(
      '/strategy-meeting/actions?view=everyone&q=Northwind+Traders',
    )
    const odd = new URL(actionsHref('Sample & Sons #2'), 'https://example.test')
    expect(odd.searchParams.get('q')).toBe('Sample & Sons #2')
    expect(odd.searchParams.get('view')).toBe('everyone')
  })
})
