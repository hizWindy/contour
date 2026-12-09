/**
 * Admin, People: Delete and Restore (PLAN-V37 T2-3, choices 11 to 14), against the generated
 * contract and a fake server. Delete on a row and in Edit person, the one confirm, the toast's
 * Undo, the folded Deleted list with Restore, Add person's "Restore Jo instead", and no Delete on
 * your own row or the Platform admin's. At 1440 and 390 px, and by keyboard alone. Made-up names
 * only.
 */
import { screen, waitFor, within } from '@testing-library/react'
import type { UserEvent } from '@testing-library/user-event'
import { toast } from 'sonner'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Person } from '@/api/hooks'
import { formatShortDate } from '@/lib/format'
import { renderWithProviders } from '@/test/render'
import { asLaptop, asPhone } from '@/test/screen'
import AdminPeopleTab from './people'
import {
  CANCEL,
  DELETE,
  DELETE_WORDS,
  DELETING,
  RESTORE,
  RESTORING,
  UNDO,
  canDelete,
  deleteTitle,
  deletedLine,
  deletedTitle,
  deletedWords,
  restoreInstead,
  restoredWords,
} from './people-delete-words'

const DAY = 86_400_000
const SAM_ID = 'aaaaaaaa-2222-3333-4444-555555555555'
const JO_ID = 'bbbbbbbb-2222-3333-4444-555555555555'
const ROB_ID = 'cccccccc-2222-3333-4444-555555555555'
const KIM_ID = 'dddddddd-2222-3333-4444-555555555555'

const BASE: Person = {
  id: JO_ID,
  name: 'Jo Sample',
  email: 'jo.sample@contourinteriors.com.au',
  username: null,
  position: null,
  role: 'staff',
  apps: ['companies'],
  features: ['companies.call_logs'],
  active: true,
  created_at: '2026-11-05T00:00:00Z',
  last_signed_in_at: '2026-12-01T00:00:00Z',
  hubspot_owner: null,
  hubspot: 'none',
  expires_at: null,
  password_shown: false,
  deleted_at: null,
  deleted_by_name: null,
}

const SAM: Person = {
  ...BASE,
  id: SAM_ID,
  name: 'Sam Sample',
  email: 'sam@contourinteriors.com.au',
  role: 'platform_admin',
}

const DELETED_AT = new Date(Date.now() - 2 * DAY).toISOString()

const ROB: Person = {
  ...BASE,
  id: ROB_ID,
  name: 'Rob Sample',
  email: 'rob@contourinteriors.com.au',
  active: false,
  deleted_at: DELETED_AT,
  deleted_by_name: 'Sam Sample',
}

const KIM: Person = {
  ...ROB,
  id: KIM_ID,
  name: 'Kim Sample',
  email: 'kim@contourinteriors.com.au',
}

/** "Rob Sample had this email, and was deleted on 9 Dec.", as the server says it. */
const ROB_HAD_IT = 'Rob Sample had this email, and was deleted on 9 Dec.'
/** The same for a username: the page offers Restore by the id the server names. */
const KIM_HAD_IT = 'Kim Sample had this username, and was deleted on 9 Dec.'
const KIM_NEW_EMAIL = 'kim.new@example.com'

/** While set, Delete and Restore wait for it: a slow answer, to see the button while it works. */
let gate: Promise<void> | null = null

/** Holds the next Delete and Restore calls until the returned function is called. */
function holdCalls(): () => void {
  let release: () => void = () => undefined
  gate = new Promise((resolve) => {
    release = resolve
  })
  return release
}

/** The server's 409 for a deleted person's login, naming them. */
function hadIt(field: string, words: string, personId: string): Response {
  return Response.json(
    {
      title: 'This person was deleted',
      status: 409,
      detail: words,
      code: 'restore_instead',
      errors: [{ field: `body.${field}`, message: words }],
      person_id: personId,
    },
    { status: 409, headers: { 'content-type': 'application/problem+json' } },
  )
}

interface Call {
  method: string
  path: string
}

/** A fake server holding the list, so Delete and Restore change what the next GET answers. */
function serve(start: Person[], { signedIn = true }: { signedIn?: boolean } = {}): Call[] {
  const calls: Call[] = []
  let people = start.map((person) => ({ ...person }))
  const put = (id: string, change: Partial<Person>): Person => {
    people = people.map((person) => (person.id === id ? { ...person, ...change } : person))
    return people.find((person) => person.id === id) as Person
  }
  vi.stubGlobal(
    'fetch',
    vi.fn(async (request: Request) => {
      const path = new URL(request.url).pathname.replace('/api/v1', '')
      calls.push({ method: request.method, path })
      if (path === '/auth/me') {
        return Response.json(
          signedIn
            ? { auth_required: true, user: { ...SAM, name: SAM.name }, session: null }
            : { auth_required: false, user: null, session: null },
        )
      }
      if (path === '/hubspot/owners') return Response.json({ owners: [] })
      if (path === '/people/email-domains') {
        return Response.json({ domains: ['contourinteriors.com.au'] })
      }
      if (path === '/people' && request.method === 'GET') return Response.json(people)
      if (path === '/people' && request.method === 'POST') {
        const asked = (await request.json()) as { email: string }
        const typed = asked.email.trim().toLowerCase()
        if (typed === ROB.email) return hadIt('email', ROB_HAD_IT, ROB_ID)
        if (typed === KIM_NEW_EMAIL) return hadIt('username', KIM_HAD_IT, KIM_ID)
        return Response.json({ title: 'Not faked', status: 404 }, { status: 404 })
      }
      const match = /^\/people\/([^/]+)(\/restore)?$/.exec(path)
      if (match && gate) await gate
      if (match && request.method === 'DELETE') {
        return Response.json(
          put(match[1] ?? '', {
            active: false,
            deleted_at: new Date().toISOString(),
            deleted_by_name: SAM.name,
          }),
        )
      }
      if (match?.[2] && request.method === 'POST') {
        return Response.json(
          put(match[1] ?? '', { active: true, deleted_at: null, deleted_by_name: null }),
        )
      }
      return Response.json({ title: 'Not faked', status: 404 }, { status: 404 })
    }),
  )
  return calls
}

function render() {
  return renderWithProviders(<AdminPeopleTab />, { userEventOptions: { delay: null } })
}

/** The main table's row for a person, or undefined. */
function rowOf(name: string): HTMLElement | undefined {
  const table = screen.getByRole('table', { name: 'People' })
  return within(table)
    .queryAllByRole('row')
    .find((row) => within(row).queryByText(name))
}

/** Tab (forward) until `target` has the focus: the keyboard's own way there. */
async function tabTo(user: UserEvent, target: HTMLElement): Promise<void> {
  for (let step = 0; step < 120 && document.activeElement !== target; step += 1) {
    await user.tab()
  }
  expect(target).toHaveFocus()
}

afterEach(() => {
  gate = null
  toast.dismiss()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe("Delete's words", () => {
  it('are the plan\'s, word for word ("Words on screen", Part 2)', () => {
    expect(DELETE).toBe('Delete')
    expect(CANCEL).toBe('Cancel')
    expect(UNDO).toBe('Undo')
    expect(RESTORE).toBe('Restore')
    expect(deleteTitle('Jo Sample')).toBe('Delete Jo Sample?')
    expect(DELETE_WORDS).toBe(
      "They're signed out now and can't sign in. Their calls, notes and claims stay, with their name. You can restore them from Deleted.",
    )
    expect(deletedWords('Jo Sample')).toBe('Jo Sample is deleted.')
    expect(deletedTitle(2)).toBe('Deleted (2)')
    const at = new Date().toISOString()
    expect(deletedLine(at, 'Pat Sample')).toBe(`Deleted ${formatShortDate(at)} by Pat`)
    expect(deletedLine(at, 'Pat Sample')).toMatch(/^Deleted \d{1,2} [A-Z][a-z]{2} by Pat$/)
    expect(deletedLine(at, null)).toBe(`Deleted ${formatShortDate(at)}`)
    expect(restoreInstead('Jo Sample')).toBe('Restore Jo instead')
    expect(restoredWords('Jo Sample')).toBe('Jo Sample is restored.')
  })

  it('never offers Delete for yourself, the Platform admin or a deleted person', () => {
    expect(canDelete(BASE, false)).toBe(true)
    expect(canDelete(BASE, true)).toBe(false)
    expect(canDelete(SAM, false)).toBe(false)
    expect(canDelete(ROB, false)).toBe(false)
  })

  it('say a Delete or a Restore is under way, as the other busy buttons do', () => {
    expect(DELETING).toBe('Deleting.')
    expect(RESTORING).toBe('Restoring.')
  })
})

describe('People at 1440 px', () => {
  it('keeps deleted people out of the table, in a folded "Deleted (2)" list', async () => {
    asLaptop()
    serve([SAM, BASE, ROB, KIM])
    const { user } = render()

    await screen.findByRole('table', { name: 'People' })
    expect(rowOf('Jo Sample')).toBeDefined()
    expect(rowOf('Rob Sample')).toBeUndefined()
    expect(rowOf('Kim Sample')).toBeUndefined()

    const toggle = screen.getByRole('button', { name: 'Deleted (2)' })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByText(deletedLine(DELETED_AT, 'Sam Sample'))).toBeNull()
    await user.click(toggle)
    const list = screen.getByRole('list', { name: 'Deleted people' })
    expect(within(list).getAllByText(`Deleted ${formatShortDate(DELETED_AT)} by Sam`)).toHaveLength(
      2,
    )
    expect(within(list).getByRole('button', { name: 'Restore Rob Sample' })).toHaveTextContent(
      RESTORE,
    )
  })

  it('has no Delete on your own row, which is the Platform admin’s', async () => {
    asLaptop()
    serve([SAM, BASE])
    render()

    await screen.findByRole('table', { name: 'People' })
    const own = rowOf('Sam Sample') as HTMLElement
    expect(within(own).getByText('You')).toBeInTheDocument()
    expect(within(own).queryByRole('button', { name: /^Delete/ })).toBeNull()
    expect(
      within(rowOf('Jo Sample') as HTMLElement).getByRole('button', { name: 'Delete Jo Sample' }),
    ).toBeInTheDocument()
    // Nobody is deleted: no Deleted list.
    expect(screen.queryByRole('button', { name: /^Deleted/ })).toBeNull()
  })

  it("has no Delete on the Platform admin's row with sign-in off, where nobody is you", async () => {
    asLaptop()
    serve([SAM, BASE], { signedIn: false })
    render()

    await screen.findByRole('table', { name: 'People' })
    await waitFor(() => {
      expect(
        within(rowOf('Jo Sample') as HTMLElement).getByRole('button', { name: 'Delete Jo Sample' }),
      ).toBeInTheDocument()
    })
    const admin = rowOf('Sam Sample') as HTMLElement
    expect(within(admin).queryByText('You')).toBeNull()
    expect(within(admin).queryByRole('button', { name: /^Delete/ })).toBeNull()
  })

  it('asks once, then deletes, with a toast whose Undo brings them back', async () => {
    asLaptop()
    const calls = serve([SAM, BASE])
    const { user } = render()

    await screen.findByRole('table', { name: 'People' })
    const button = within(rowOf('Jo Sample') as HTMLElement).getByRole('button', {
      name: 'Delete Jo Sample',
    })

    // Cancel changes nothing, and gives the focus back to the button.
    await user.click(button)
    let box = await screen.findByRole('alertdialog', { name: 'Delete Jo Sample?' })
    expect(within(box).getByText(DELETE_WORDS)).toBeInTheDocument()
    await user.click(within(box).getByRole('button', { name: CANCEL }))
    await waitFor(() => {
      expect(button).toHaveFocus()
    })
    expect(calls.some((call) => call.method === 'DELETE')).toBe(false)

    await user.click(button)
    box = await screen.findByRole('alertdialog', { name: 'Delete Jo Sample?' })
    await user.click(within(box).getByRole('button', { name: DELETE }))

    expect(await screen.findByText(deletedWords('Jo Sample'))).toBeInTheDocument()
    expect(calls).toContainEqual({ method: 'DELETE', path: `/people/${JO_ID}` })
    await waitFor(() => {
      expect(rowOf('Jo Sample')).toBeUndefined()
    })
    const toggle = screen.getByRole('button', { name: 'Deleted (1)' })
    await waitFor(() => {
      expect(toggle).toHaveFocus()
    })

    await user.click(screen.getByRole('button', { name: UNDO }))
    expect(await screen.findByText(restoredWords('Jo Sample'))).toBeInTheDocument()
    expect(calls).toContainEqual({ method: 'POST', path: `/people/${JO_ID}/restore` })
    await waitFor(() => {
      expect(rowOf('Jo Sample')).toBeDefined()
    })
    expect(screen.queryByRole('button', { name: /^Deleted/ })).toBeNull()
  })

  it("gives Undo's focus to their Edit, even with others still in Deleted", async () => {
    asLaptop()
    serve([SAM, BASE, ROB])
    const { user } = render()

    await screen.findByRole('table', { name: 'People' })
    await user.click(screen.getByRole('button', { name: 'Delete Jo Sample' }))
    const box = await screen.findByRole('alertdialog', { name: 'Delete Jo Sample?' })
    await user.click(within(box).getByRole('button', { name: DELETE }))
    const toggle = await screen.findByRole('button', { name: 'Deleted (2)' })
    await waitFor(() => {
      expect(toggle).toHaveFocus()
    })

    // The toast hands the focus back to the toggle as it leaves; it must not take it from Edit.
    await user.click(await screen.findByRole('button', { name: UNDO }))
    expect(await screen.findByText(restoredWords('Jo Sample'))).toBeInTheDocument()
    const edit = await screen.findByRole('button', { name: 'Edit Jo Sample' })
    await waitFor(() => {
      expect(edit).toHaveFocus()
    })
    toast.dismiss()
    await waitFor(() => {
      expect(document.querySelector('[data-sonner-toast]')).toBeNull()
    })
    expect(edit).toHaveFocus()
    expect(screen.getByRole('button', { name: 'Deleted (1)' })).not.toHaveFocus()
  })

  it('says "Deleting." and "Restoring." while they work, and a second press does nothing', async () => {
    asLaptop()
    const calls = serve([SAM, BASE, ROB])
    const { user } = render()

    await screen.findByRole('table', { name: 'People' })
    await user.click(screen.getByRole('button', { name: 'Delete Jo Sample' }))
    const box = await screen.findByRole('alertdialog', { name: 'Delete Jo Sample?' })
    let release = holdCalls()
    await user.click(within(box).getByRole('button', { name: DELETE }))
    const deleting = within(box).getByRole('button', { name: DELETING })
    expect(deleting).toHaveAttribute('aria-disabled', 'true')
    await user.click(deleting)
    release()
    expect(await screen.findByText(deletedWords('Jo Sample'))).toBeInTheDocument()
    expect(calls.filter((call) => call.method === 'DELETE')).toHaveLength(1)

    await user.click(screen.getByRole('button', { name: 'Deleted (2)' }))
    release = holdCalls()
    await user.click(screen.getByRole('button', { name: 'Restore Rob Sample' }))
    const restoring = screen.getByRole('button', { name: 'Restoring Rob Sample.' })
    expect(restoring).toHaveTextContent(RESTORING)
    expect(restoring).toHaveAttribute('aria-disabled', 'true')
    await user.click(restoring)
    release()
    expect(await screen.findByText(restoredWords('Rob Sample'))).toBeInTheDocument()
    expect(calls.filter((call) => call.path === `/people/${ROB_ID}/restore`)).toHaveLength(1)
  })

  it('deletes from the bottom of Edit person, and never offers it in your own', async () => {
    asLaptop()
    const calls = serve([SAM, BASE])
    const { user } = render()

    await screen.findByRole('table', { name: 'People' })
    await user.click(screen.getByRole('button', { name: 'Edit Sam Sample' }))
    let sheet = await screen.findByRole('dialog', { name: 'Sam Sample' })
    expect(within(sheet).queryByRole('button', { name: /^Delete/ })).toBeNull()
    await user.keyboard('{Escape}')
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })

    await user.click(screen.getByRole('button', { name: 'Edit Jo Sample' }))
    sheet = await screen.findByRole('dialog', { name: 'Jo Sample' })
    const last = within(sheet).getByRole('button', { name: 'Delete Jo Sample' })
    // It is the sheet's last button: at the bottom.
    const buttons = within(sheet).getAllByRole('button')
    expect(buttons.filter((item) => item.textContent !== 'Close').at(-1)).toBe(last)
    await user.click(last)
    const box = await screen.findByRole('alertdialog', { name: 'Delete Jo Sample?' })
    await user.click(within(box).getByRole('button', { name: DELETE }))

    expect(await screen.findByText(deletedWords('Jo Sample'))).toBeInTheDocument()
    expect(calls).toContainEqual({ method: 'DELETE', path: `/people/${JO_ID}` })
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Deleted (1)' })).toHaveFocus()
    })
    expect(screen.queryByRole('dialog', { name: 'Jo Sample' })).toBeNull()
  })

  it('restores from the Deleted list, and gives their row the focus', async () => {
    asLaptop()
    const calls = serve([SAM, BASE, ROB, KIM])
    const { user } = render()

    await user.click(await screen.findByRole('button', { name: 'Deleted (2)' }))
    await user.click(screen.getByRole('button', { name: 'Restore Rob Sample' }))

    expect(await screen.findByText(restoredWords('Rob Sample'))).toBeInTheDocument()
    expect(calls).toContainEqual({ method: 'POST', path: `/people/${ROB_ID}/restore` })
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Edit Rob Sample' })).toHaveFocus()
    })
    expect(screen.getByRole('button', { name: 'Deleted (1)' })).toBeInTheDocument()
  })

  it('offers "Restore Rob instead" when Add person has a deleted person\'s email', async () => {
    asLaptop()
    const calls = serve([SAM, BASE, ROB])
    const { user } = render()

    await user.click(await screen.findByRole('button', { name: 'Add a person' }))
    const sheet = await screen.findByRole('dialog', { name: 'Add a person' })
    await user.click(within(sheet).getByRole('combobox', { name: 'HubSpot user' }))
    await user.click(await screen.findByRole('option', { name: /^No HubSpot user/ }))
    await user.type(within(sheet).getByLabelText('Name'), 'Rob Sample')
    await user.type(within(sheet).getByLabelText('Email'), 'Rob@ContourInteriors.com.au')
    await user.click(within(sheet).getByRole('button', { name: 'Add and send the invite' }))

    expect(await within(sheet).findByText(ROB_HAD_IT)).toBeInTheDocument()
    const offer = within(sheet).getByRole('button', { name: restoreInstead('Rob Sample') })

    // Typing another email takes the offer away; the same one brings it back on the next try.
    await user.type(within(sheet).getByLabelText('Email'), 'x')
    expect(within(sheet).queryByRole('button', { name: 'Restore Rob instead' })).toBeNull()
    await user.type(within(sheet).getByLabelText('Email'), '{Backspace}')
    await user.click(within(sheet).getByRole('button', { name: 'Add and send the invite' }))
    expect(offer).not.toBeInTheDocument()
    await user.click(await within(sheet).findByRole('button', { name: 'Restore Rob instead' }))

    expect(await screen.findByText(restoredWords('Rob Sample'))).toBeInTheDocument()
    expect(calls).toContainEqual({ method: 'POST', path: `/people/${ROB_ID}/restore` })
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Add a person' })).toBeNull()
    })
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Edit Rob Sample' })).toHaveFocus()
    })
  })
})

describe("Add person's offer for a deleted person's username", () => {
  it('says it under the email box and offers "Restore Kim instead", found by the id', async () => {
    asLaptop()
    const calls = serve([SAM, BASE, ROB, KIM])
    const { user } = render()

    await user.click(await screen.findByRole('button', { name: 'Add a person' }))
    const sheet = await screen.findByRole('dialog', { name: 'Add a person' })
    await user.click(within(sheet).getByRole('combobox', { name: 'HubSpot user' }))
    await user.click(await screen.findByRole('option', { name: /^No HubSpot user/ }))
    await user.type(within(sheet).getByLabelText('Name'), 'Kim Sample')
    await user.type(within(sheet).getByLabelText('Email'), KIM_NEW_EMAIL)
    await user.click(within(sheet).getByRole('button', { name: 'Add and send the invite' }))

    expect(await within(sheet).findByText(KIM_HAD_IT)).toBeInTheDocument()
    expect(within(sheet).getByLabelText('Email')).toHaveAttribute('aria-invalid', 'true')
    // Kim's email isn't this one: the page finds Kim by the server's id, not by the address.
    expect(within(sheet).queryByRole('button', { name: 'Restore Rob instead' })).toBeNull()
    await user.click(within(sheet).getByRole('button', { name: restoreInstead('Kim Sample') }))

    expect(await screen.findByText(restoredWords('Kim Sample'))).toBeInTheDocument()
    expect(calls).toContainEqual({ method: 'POST', path: `/people/${KIM_ID}/restore` })
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Edit Kim Sample' })).toHaveFocus()
    })
  })
})

describe('People at 390 px, by keyboard alone', () => {
  it('deletes, opens Deleted and restores, with the focus never on the page itself', async () => {
    asPhone()
    const calls = serve([SAM, BASE, ROB])
    const { user } = render()

    await screen.findByRole('table', { name: 'People' })
    const own = rowOf('Sam Sample') as HTMLElement
    expect(within(own).queryByRole('button', { name: /^Delete/ })).toBeNull()

    await tabTo(user, screen.getByRole('button', { name: 'Delete Jo Sample' }))
    await user.keyboard('{Enter}')
    const box = await screen.findByRole('alertdialog', { name: 'Delete Jo Sample?' })
    const confirm = within(box).getByRole('button', { name: DELETE })
    await tabTo(user, confirm)
    await user.keyboard('{Enter}')

    expect(await screen.findByText(deletedWords('Jo Sample'))).toBeInTheDocument()
    expect(calls).toContainEqual({ method: 'DELETE', path: `/people/${JO_ID}` })
    const toggle = await screen.findByRole('button', { name: 'Deleted (2)' })
    await waitFor(() => {
      expect(toggle).toHaveFocus()
    })

    await user.keyboard('{Enter}')
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    await user.tab()
    // The newest first or not, both are in the list: the keyboard reaches each Restore.
    const restore = screen.getByRole('button', { name: 'Restore Jo Sample' })
    await tabTo(user, restore)
    await user.keyboard('{Enter}')

    expect(await screen.findByText(restoredWords('Jo Sample'))).toBeInTheDocument()
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Edit Jo Sample' })).toHaveFocus()
    })
    expect(document.activeElement).not.toBe(document.body)
  })
})
