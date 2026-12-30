/**
 * Admin, People: invites (PLAN-V37 T1-3, choices 1, 4, 6 and 8), against the generated contract
 * and a fake server. Add person's two ways, the warning for a non-Contour address, the result
 * with "Copy invite link", a failed email, a row's invite and "Send again", and "Send an invite"
 * for anyone who can sign in, even once they have joined, as often as needed (14 Dec 2026). At
 * 1440 and 390 px, and by keyboard. Made-up names only.
 */
import { screen, waitFor, within } from '@testing-library/react'
import type { UserEvent } from '@testing-library/user-event'
import { toast } from 'sonner'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { InviteSent, Person } from '@/api/hooks'
import { formatShortDate } from '@/lib/format'
import { renderWithProviders } from '@/test/render'
import { asLaptop, asPhone } from '@/test/screen'
import AdminPeopleTab from './people'
import {
  COPY_INVITE_LINK,
  LINK_COPIED,
  OUTSIDE_NOTE,
  OUTSIDE_WARNING,
  SEND_AGAIN,
  SEND_AN_INVITE,
  SET_A_PASSWORD_NOW,
  copiedWords,
  emailDidntGo,
  inviteStatus,
  isOutside,
} from './people-invite-words'

const JO_ID = 'eeeeeeee-2222-3333-4444-555555555555'
const PAT_ID = 'ffffffff-2222-3333-4444-555555555555'
const LINK = 'https://contour.example.test/welcome#Zm9yLXRoZS10ZXN0cy1vbmx5'
const NEW_LINK = 'https://contour.example.test/welcome#bmV3LWxpbmstZm9yLXRlc3Rz'
const DAY = 86_400_000

const BASE: Person = {
  id: JO_ID,
  name: 'Jo Sample',
  email: 'jo.sample@contourinteriors.com.au',
  username: 'jo.sample',
  position: null,
  role: 'staff',
  apps: ['companies'],
  features: ['companies.call_logs'],
  active: true,
  created_at: '2026-11-05T00:00:00Z',
  last_signed_in_at: null,
  hubspot_owner: null,
  hubspot: 'none',
  expires_at: null,
  password_shown: false,
}

function invited(sentDaysAgo = 0, changes: Partial<NonNullable<Person['invite']>> = {}): Person {
  const sent = Date.now() - sentDaysAgo * DAY
  return {
    ...BASE,
    invite: {
      sent_at: new Date(sent).toISOString(),
      ends_at: new Date(sent + 7 * DAY).toISOString(),
      ended: false,
      email_failed: false,
      can_copy: true,
      ...changes,
    },
  }
}

const PAT: Person = {
  ...BASE,
  id: PAT_ID,
  name: 'Pat Sample',
  email: 'pat@example.test',
  username: 'pat',
  last_signed_in_at: '2026-12-01T00:00:00Z',
}

function sentAnswer(changes: Partial<InviteSent> = {}): InviteSent {
  return {
    to: 'jo.sample@contourinteriors.com.au',
    link: LINK,
    ends_at: new Date(Date.now() + 7 * DAY).toISOString(),
    emailed: true,
    email_error: null,
    outside: false,
    new_link: true,
    ...changes,
  }
}

interface Call {
  method: string
  path: string
  body: unknown
}

/** While set, a row's invite calls wait for it: a slow email, to see the button while it works. */
let gate: Promise<void> | null = null

/** Holds the next invite calls until the returned function is called. */
function holdInviteCalls(): () => void {
  let release: () => void = () => undefined
  gate = new Promise((resolve) => {
    release = resolve
  })
  return release
}

/** Tab (forward) until `target` has the focus: the keyboard's own way there. */
async function tabTo(user: UserEvent, target: HTMLElement): Promise<void> {
  for (let step = 0; step < 120 && document.activeElement !== target; step += 1) {
    await user.tab()
  }
  expect(target).toHaveFocus()
}

/** The server says this is the demo site (`demo: true` with who is signed in). */
let demoSite = false

function serve(people: Person[] = [], invite: Partial<InviteSent> = {}): Call[] {
  const calls: Call[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (request: Request) => {
      const url = new URL(request.url)
      const path = url.pathname.replace('/api/v1', '')
      const sent = request.method === 'GET' ? '' : await request.text()
      const body: unknown = sent === '' ? null : JSON.parse(sent)
      calls.push({ method: request.method, path, body })
      if (path === '/auth/me') {
        return Response.json({
          auth_required: false,
          user: null,
          session: null,
          ...(demoSite ? { demo: true } : {}),
        })
      }
      if (path === '/hubspot/owners') return Response.json({ owners: [] })
      if (path === '/people/email-domains') {
        return Response.json({ domains: ['contourinteriors.com.au'] })
      }
      if (path === '/people' && request.method === 'GET') return Response.json(people)
      if (path === '/people' && request.method === 'POST') {
        const asked = body as { name: string; email: string; invite?: boolean; password?: string }
        const made = {
          ...BASE,
          id: 'dddddddd-2222-3333-4444-555555555555',
          name: asked.name,
          email: asked.email,
          password_shown: !asked.invite,
          starting_password: asked.invite ? null : (asked.password ?? 'made pass words 12'),
          invite_sent: asked.invite ? sentAnswer({ to: asked.email, ...invite }) : null,
        }
        return Response.json(made, { status: 201 })
      }
      const isInvite = /^\/people\/[^/]+\/invite$/.test(path)
      if (isInvite && gate) await gate
      if (isInvite && request.method === 'GET') {
        return Response.json({ link: LINK, ends_at: '2026-12-16T01:00:00Z' })
      }
      if (isInvite && request.method === 'POST') {
        return Response.json(sentAnswer(invite))
      }
      return Response.json({ title: 'Not faked', status: 404 }, { status: 404 })
    }),
  )
  return calls
}

async function openAdd() {
  const tools = renderWithProviders(<AdminPeopleTab />, { userEventOptions: { delay: null } })
  await tools.user.click(await screen.findByRole('button', { name: 'Add a person' }))
  return { ...tools, sheet: await screen.findByRole('dialog', { name: 'Add a person' }) }
}

/** Fills in what every new person needs: No HubSpot user, a name and an email. */
async function fillIn(
  { user, sheet }: Awaited<ReturnType<typeof openAdd>>,
  email = 'jo.sample@contourinteriors.com.au',
) {
  await user.click(within(sheet).getByRole('combobox', { name: 'HubSpot user' }))
  await user.click(await screen.findByRole('option', { name: /^No HubSpot user/ }))
  await user.type(within(sheet).getByLabelText('Name'), 'Jo Sample')
  await user.type(within(sheet).getByLabelText('Email'), email)
}

afterEach(() => {
  gate = null
  demoSite = false
  toast.dismiss()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('Add person sends an invite', () => {
  it('starts on "Send an invite", sends no password, and gives the link to copy', async () => {
    asLaptop()
    const calls = serve()
    const add = await openAdd()
    const { user, sheet } = add

    expect(within(sheet).getByRole('radio', { name: SEND_AN_INVITE })).toHaveAttribute(
      'aria-checked',
      'true',
    )
    expect(within(sheet).queryByLabelText('Password (optional)')).not.toBeInTheDocument()
    await fillIn(add)
    expect(within(sheet).queryByText(OUTSIDE_WARNING)).not.toBeInTheDocument()
    await user.click(within(sheet).getByRole('button', { name: 'Add and send the invite' }))

    expect(
      await within(sheet).findByText('Invite sent to jo.sample@contourinteriors.com.au.'),
    ).toBeInTheDocument()
    const post = calls.find((call) => call.path === '/people' && call.method === 'POST')
    expect(post?.body).toMatchObject({ name: 'Jo Sample', invite: true })
    expect(post?.body).not.toHaveProperty('password')
    // No password, and the link isn't on screen while the email went: Copy invite link has it.
    expect(within(sheet).queryByText(/Password/)).not.toBeInTheDocument()
    expect(within(sheet).queryByText(LINK)).not.toBeInTheDocument()

    await user.click(within(sheet).getByRole('button', { name: COPY_INVITE_LINK }))
    expect(await navigator.clipboard.readText()).toBe(LINK)
    expect(await screen.findByText(LINK_COPIED)).toBeInTheDocument()
    expect(within(sheet).getByRole('button', { name: 'Copied' })).toBeInTheDocument()
  })

  it('on the demo site gives no warning for the samples’ own domain, and still one for any other', async () => {
    asLaptop()
    demoSite = true
    serve([], { outside: true })
    const add = await openAdd()
    const { user, sheet } = add

    await fillIn(add, 'jo@elsewhere.test')
    expect(await within(sheet).findByText(OUTSIDE_WARNING)).toBeInTheDocument()

    const email = within(sheet).getByLabelText('Email')
    await user.clear(email)
    await user.type(email, 'jo@example.com')
    expect(within(sheet).queryByText(OUTSIDE_WARNING)).not.toBeInTheDocument()

    // After the invite goes, the server still calls it an outside address: no note here either.
    await user.click(within(sheet).getByRole('button', { name: 'Add and send the invite' }))
    expect(await within(sheet).findByText('Invite sent to jo@example.com.')).toBeInTheDocument()
    expect(within(sheet).queryByText(OUTSIDE_NOTE)).not.toBeInTheDocument()
  })

  it('warns under the email box when the address is not a Contour one, and still sends', async () => {
    asLaptop()
    serve([], { outside: true })
    const add = await openAdd()
    const { user, sheet } = add

    await fillIn(add, 'jo@example.com')
    const email = within(sheet).getByLabelText('Email')
    const warning = await within(sheet).findByText(OUTSIDE_WARNING)
    expect(email.getAttribute('aria-describedby')).toContain(warning.id)

    await user.clear(email)
    await user.type(email, 'jo.sample@contourinteriors.com.au')
    expect(within(sheet).queryByText(OUTSIDE_WARNING)).not.toBeInTheDocument()

    await user.clear(email)
    await user.type(email, 'jo@example.com')
    // No invite goes with "Set a password now", so nothing to warn about there.
    await user.click(within(sheet).getByRole('radio', { name: SET_A_PASSWORD_NOW }))
    expect(within(sheet).queryByText(OUTSIDE_WARNING)).not.toBeInTheDocument()
    await user.click(within(sheet).getByRole('radio', { name: SEND_AN_INVITE }))
    expect(within(sheet).getByText(OUTSIDE_WARNING)).toBeInTheDocument()
    await user.click(within(sheet).getByRole('button', { name: 'Add and send the invite' }))
    expect(await within(sheet).findByText('Invite sent to jo@example.com.')).toBeInTheDocument()
    expect(within(sheet).getByText(OUTSIDE_NOTE)).toBeInTheDocument()
  })

  it('says why the email did not go, and shows the link to send by hand', async () => {
    asLaptop()
    serve([], { emailed: false, email_error: "Email isn't set up" })
    const add = await openAdd()
    await fillIn(add)
    await add.user.click(within(add.sheet).getByRole('button', { name: 'Add and send the invite' }))

    expect(
      await within(add.sheet).findByText(
        "The email didn't go: email isn't set up. Copy the link and send it yourself.",
      ),
    ).toBeInTheDocument()
    expect(within(add.sheet).getByText(LINK)).toBeInTheDocument()
    expect(within(add.sheet).getByRole('button', { name: COPY_INVITE_LINK })).toBeInTheDocument()
  })

  it('"Set a password now" works as today: the password, then Copy sign-in details', async () => {
    asLaptop()
    const calls = serve()
    const add = await openAdd()
    const { user, sheet } = add

    await fillIn(add)
    await user.click(within(sheet).getByRole('radio', { name: SET_A_PASSWORD_NOW }))
    await user.type(within(sheet).getByLabelText('Password (optional)'), 'plum harbour lantern')
    await user.click(within(sheet).getByRole('button', { name: 'Add the person' }))

    expect(await within(sheet).findByText('plum harbour lantern')).toBeInTheDocument()
    expect(within(sheet).getByRole('button', { name: 'Copy sign-in details' })).toBeInTheDocument()
    const post = calls.find((call) => call.path === '/people' && call.method === 'POST')
    expect(post?.body).toMatchObject({ password: 'plum harbour lantern' })
    expect(post?.body).not.toHaveProperty('invite')
  })

  it('picks the way by keyboard: Tab to the cards, an arrow, then Space', async () => {
    asLaptop()
    serve()
    const add = await openAdd()
    const { user, sheet } = add

    const invite = within(sheet).getByRole('radio', { name: SEND_AN_INVITE })
    invite.focus()
    await user.keyboard('{ArrowDown}')
    const password = within(sheet).getByRole('radio', { name: SET_A_PASSWORD_NOW })
    expect(password).toHaveFocus()
    await user.keyboard(' ')
    expect(password).toHaveAttribute('aria-checked', 'true')
    expect(within(sheet).getByLabelText('Password (optional)')).toBeInTheDocument()
    await user.tab()
    expect(within(sheet).getByLabelText('Password (optional)')).toHaveFocus()
  })
})

describe("a row's invite", () => {
  it('says where the invite stands, copies the link and sends it again', async () => {
    asLaptop()
    const jo = invited(0)
    const calls = serve([jo, PAT])
    const { user } = renderWithProviders(<AdminPeopleTab />, { userEventOptions: { delay: null } })

    const status = `Invited ${formatShortDate(jo.invite?.sent_at)} · hasn't joined yet`
    // In the "Last signed in" column, and under the email while the table is too narrow for it.
    expect(await screen.findAllByText(status)).toHaveLength(2)
    const rows = screen.getAllByRole('row')
    const joRow = rows.find((row) => within(row).queryByText('Jo Sample')) as HTMLElement
    const patRow = rows.find((row) => within(row).queryByText('Pat Sample')) as HTMLElement

    await user.click(within(joRow).getByRole('button', { name: "Copy Jo's invite link" }))
    expect(await screen.findByText(copiedWords('2026-12-16T01:00:00Z'))).toBeInTheDocument()
    expect(await navigator.clipboard.readText()).toBe(LINK)
    expect(
      calls.some((call) => call.method === 'GET' && call.path === `/people/${JO_ID}/invite`),
    ).toBe(true)

    await user.click(within(joRow).getByRole('button', { name: `${SEND_AGAIN} to Jo` }))
    expect(
      await screen.findByText('Invite sent to jo.sample@contourinteriors.com.au.'),
    ).toBeInTheDocument()

    // Pat has signed in, and can still get an invite (Al-khair's ask of 14 Dec 2026). No link is
    // waiting for Pat, so there is nothing to copy.
    expect(
      within(patRow).getByRole('button', { name: `${SEND_AN_INVITE} to Pat` }),
    ).toBeInTheDocument()
    expect(within(patRow).queryByRole('button', { name: /Copy .* invite link/ })).toBeNull()
  })

  it('sends an invite to a person who has joined, as often as needed (14 Dec 2026)', async () => {
    asLaptop()
    const calls = serve([PAT], { to: PAT.email })
    const { user } = renderWithProviders(<AdminPeopleTab />, { userEventOptions: { delay: null } })

    const sentToPat = () =>
      calls.filter((call) => call.method === 'POST' && call.path === `/people/${PAT_ID}/invite`)
    for (const times of [1, 2, 3]) {
      const send = await screen.findByRole('button', { name: `${SEND_AN_INVITE} to Pat` })
      await waitFor(() => {
        expect(send).not.toHaveAttribute('aria-disabled')
      })
      await user.click(send)
      await waitFor(() => {
        expect(sentToPat()).toHaveLength(times)
      })
    }
    expect((await screen.findAllByText('Invite sent to pat@example.test.')).length).toBeGreaterThan(
      0,
    )
  })

  it('says a joined person\'s waiting invite without "hasn\'t joined yet", with Copy and Send again', async () => {
    asPhone()
    const pat: Person = { ...PAT, invite: invited(0).invite }
    serve([pat])
    renderWithProviders(<AdminPeopleTab />)

    const status = `Invited ${formatShortDate(pat.invite?.sent_at)}`
    expect(inviteStatus(pat)).toBe(status)
    expect(await screen.findByText(status)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: "Copy Pat's invite link" })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: `${SEND_AGAIN} to Pat` })).toBeInTheDocument()
    const ended = { ...pat, invite: invited(8, { ended: true, can_copy: false }).invite }
    expect(inviteStatus(ended)).toBe(`Invite ended ${formatShortDate(ended.invite?.ends_at)}`)
  })

  it('offers "Send an invite" to a person who has never signed in, and says a failed email', async () => {
    asLaptop()
    serve([{ ...BASE, password_shown: true }], {
      emailed: false,
      email_error: "Email isn't set up",
      link: NEW_LINK,
    })
    const { user } = renderWithProviders(<AdminPeopleTab />, { userEventOptions: { delay: null } })

    expect(await screen.findByText('Not yet')).toBeInTheDocument()
    await user.click(await screen.findByRole('button', { name: `${SEND_AN_INVITE} to Jo` }))
    expect(await screen.findByText(emailDidntGo("Email isn't set up"))).toBeInTheDocument()
  })

  it('an ended link has no Copy, and says it ended', async () => {
    asLaptop()
    const jo = invited(8, { ended: true, can_copy: false })
    serve([jo])
    renderWithProviders(<AdminPeopleTab />)

    expect(await screen.findAllByText(inviteStatus(jo) ?? '')).toHaveLength(2)
    expect(inviteStatus(jo)).toMatch(/^Invite ended /)
    expect(screen.queryByRole('button', { name: /Copy .* invite link/ })).toBeNull()
    expect(screen.getByRole('button', { name: `${SEND_AGAIN} to Jo` })).toBeInTheDocument()
  })

  it('shows the status under the email on a phone, where the column is hidden', async () => {
    asPhone()
    const jo = invited(0)
    serve([jo])
    renderWithProviders(<AdminPeopleTab />)

    const status = inviteStatus(jo) ?? ''
    await waitFor(() => {
      expect(screen.getAllByText(status).length).toBeGreaterThan(0)
    })
    const inName = screen
      .getAllByText(status)
      .find((node) => node.classList.contains('people-seen:hidden'))
    expect(inName).toBeDefined()
    expect(screen.getByRole('button', { name: `${SEND_AGAIN} to Jo` })).toBeInTheDocument()
  })
})

describe("a row's invite buttons, by keyboard (the review of T1-4)", () => {
  for (const [width, size] of [
    [1440, asLaptop],
    [390, asPhone],
  ] as const) {
    it(`keep the focus while they work, at ${String(width)} px`, async () => {
      size()
      const calls = serve([invited(0)])
      const { user } = renderWithProviders(<AdminPeopleTab />, {
        userEventOptions: { delay: null },
      })

      for (const [name, method] of [
        ["Copy Jo's invite link", 'GET'],
        [`${SEND_AGAIN} to Jo`, 'POST'],
      ] as const) {
        const button = await screen.findByRole('button', { name })
        await tabTo(user, button)
        const release = holdInviteCalls()
        await user.keyboard('{Enter}')
        // Busy: it says so, it keeps the focus, and a second press sends nothing more.
        await waitFor(() => {
          expect(button).toHaveAttribute('aria-disabled', 'true')
        })
        expect(button).toBeEnabled()
        expect(button).toHaveFocus()
        await user.keyboard('{Enter}')
        release()
        await waitFor(() => {
          expect(button).not.toHaveAttribute('aria-disabled')
        })
        expect(button).toHaveFocus()
        const asked = calls.filter(
          (call) => call.method === method && call.path === `/people/${JO_ID}/invite`,
        )
        expect(asked).toHaveLength(1)
      }
    })
  }
})

describe('isOutside', () => {
  it('flags an address whose domain is not one of Contour’s, once it has a domain', () => {
    const ours = ['contourinteriors.com.au']
    expect(isOutside('jo@example.com', ours)).toBe(true)
    expect(isOutside('Jo.Sample@ContourInteriors.com.au', ours)).toBe(false)
    expect(isOutside('jo@', ours)).toBe(false)
    expect(isOutside('jo@example', ours)).toBe(false)
    expect(isOutside('jo@example.com', undefined)).toBe(false)
  })
})
