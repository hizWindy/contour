/**
 * The Welcome page (PLAN-V37 T1-3, choice 5), against a fake backend: a good link, a used or
 * ended one, a weak password, someone else signed in on this browser, and no code at all. The code
 * after the # goes to the backend in a request's body only, never in an address. At 1440 and 390
 * px, and by keyboard alone. Made-up names only.
 */
import { screen, within } from '@testing-library/react'
import { Route, Routes, useLocation } from 'react-router'
import { describe, expect, it } from 'vitest'
import {
  loginOk,
  SAMPLE_USER,
  signedIn,
  signedOut,
  stubAuthBackend,
  type AuthBackend,
} from '@/test/fake-auth'
import { renderWithProviders } from '@/test/render'
import { asLaptop, asPhone } from '@/test/screen'
import WelcomePage from './welcome-page'
import {
  codeOf,
  NO_CODE,
  PASSWORD_RULE,
  SET_AND_SIGN_IN,
  SIGN_OUT_AND_CARRY_ON,
} from './welcome-words'

const CODE = 'Zm9yLXRoZS10ZXN0cy1vbmx5LW5vdC1hLXJlYWwtY29kZQ'
const ENDED = 'This link has ended or was already used. Ask Al-khair for a new one.'
const NEW = 'copper meadow lantern ninety'
const JO = {
  ...SAMPLE_USER,
  id: '22222222-3333-4444-5555-666666666666',
  email: 'jo.sample@contourinteriors.com.au',
  username: 'jo.sample',
  name: 'Jo Sample',
  role: 'staff' as const,
}

function Here() {
  const location = useLocation()
  return <output aria-label="Address">{`${location.pathname}${location.hash}`}</output>
}

function renderPage(hash = `#${CODE}`) {
  return renderWithProviders(
    <Routes>
      <Route path="/welcome" element={<WelcomePage />} />
      <Route
        path="*"
        element={
          <>
            <p>The app</p>
            <Here />
          </>
        }
      />
    </Routes>,
    { initialEntries: [{ pathname: '/welcome', hash }], userEventOptions: { delay: null } },
  )
}

function ended(): Response {
  return Response.json(
    { title: "This link doesn't work", status: 410, detail: ENDED, code: 'invite_ended' },
    { status: 410 },
  )
}

interface Answers {
  check?: () => Response
  welcome?: () => Response
}

/** The backend: nobody signed in, the check knows Jo, and setting the password signs Jo in. */
function serve(answers: Answers = {}, me: Response = signedOut()): AuthBackend {
  const backend = stubAuthBackend({
    me,
    other: (url) => {
      if (url.pathname.endsWith('/auth/welcome/check')) {
        return answers.check?.() ?? Response.json({ first_name: 'Jo', login: 'jo.sample' })
      }
      if (url.pathname.endsWith('/auth/welcome')) {
        if (answers.welcome) return answers.welcome()
        backend.handlers.me = signedIn(JO)
        return loginOk(JO)
      }
      return undefined
    },
  })
  return backend
}

/** No address the page asked for holds the code: it went in bodies only. */
function codeNeverInAnAddress(backend: AuthBackend): void {
  for (const call of backend.calls) expect(call.path).not.toContain(CODE)
}

describe('the Welcome page', () => {
  it('greets the person, sets their password and signs them in, with the code in bodies only', async () => {
    asLaptop()
    const backend = serve()
    const { user } = renderPage()

    expect(
      await screen.findByRole('heading', { name: 'Welcome to Contour, Jo.' }),
    ).toBeInTheDocument()
    expect(screen.getByText("You'll sign in with jo.sample.")).toBeInTheDocument()
    expect(screen.getByText(PASSWORD_RULE)).toBeInTheDocument()
    // Opening the page only asked who the link is for: the code isn't used yet.
    expect(backend.calls.filter((call) => call.path === '/auth/welcome')).toEqual([])
    expect(backend.calls.find((call) => call.path === '/auth/welcome/check')?.body).toEqual({
      code: CODE,
    })

    const password = screen.getByLabelText('Your password')
    expect(password).toHaveFocus()
    await user.type(password, NEW)
    await user.click(screen.getByRole('button', { name: SET_AND_SIGN_IN }))

    expect(await screen.findByText('The app')).toBeInTheDocument()
    // Home opens, and the address with the code is gone.
    expect(screen.getByLabelText('Address')).toHaveTextContent(/^\/$/)
    expect(backend.calls.find((call) => call.path === '/auth/welcome')?.body).toEqual({
      code: CODE,
      password: NEW,
      keep_signed_in: false,
    })
    codeNeverInAnAddress(backend)
  })

  it('works by keyboard alone: the password, Show, Keep me signed in, then the button', async () => {
    asLaptop()
    const backend = serve()
    const { user } = renderPage()

    expect(await screen.findByLabelText('Your password')).toHaveFocus()
    await user.keyboard(NEW)
    await user.tab()
    expect(screen.getByRole('button', { name: 'Show password' })).toHaveFocus()
    await user.keyboard('{Enter}')
    expect(screen.getByLabelText('Your password')).toHaveAttribute('type', 'text')
    await user.tab()
    expect(screen.getByRole('checkbox', { name: /Keep me signed in/ })).toHaveFocus()
    await user.keyboard(' ')
    await user.tab()
    expect(screen.getByRole('button', { name: SET_AND_SIGN_IN })).toHaveFocus()
    await user.keyboard('{Enter}')

    expect(await screen.findByText('The app')).toBeInTheDocument()
    expect(backend.calls.find((call) => call.path === '/auth/welcome')?.body).toEqual({
      code: CODE,
      password: NEW,
      keep_signed_in: true,
    })
  })

  it('says a used, ended or unknown link has ended, and names who to ask', async () => {
    asLaptop()
    const backend = serve({ check: ended })
    renderPage()

    expect(await screen.findByRole('alert')).toHaveTextContent(ENDED)
    expect(screen.getByRole('link', { name: 'Go to sign in' })).toHaveAttribute('href', '/login')
    expect(screen.queryByLabelText('Your password')).not.toBeInTheDocument()
    expect(backend.calls.filter((call) => call.path === '/auth/welcome')).toEqual([])
  })

  it('says so when the link ends between opening the page and setting the password', async () => {
    asLaptop()
    serve({ welcome: ended })
    const { user } = renderPage()

    await user.type(await screen.findByLabelText('Your password'), `${NEW}{Enter}`)
    expect(await screen.findByRole('alert')).toHaveTextContent(ENDED)
    expect(screen.queryByText('The app')).not.toBeInTheDocument()
  })

  it("gives today's password words, and the link still works for the next try", async () => {
    asLaptop()
    let tries = 0
    const backend = serve({
      welcome: () => {
        tries += 1
        if (tries > 1) {
          backend.handlers.me = signedIn(JO)
          return loginOk(JO)
        }
        return Response.json(
          {
            title: 'Pick a stronger password',
            status: 422,
            detail: "Look at the password's problems.",
            code: 'password_refused',
            errors: [{ field: 'body.password', message: 'Use 14 characters or more.' }],
          },
          { status: 422 },
        )
      },
    })
    const { user } = renderPage()

    const password = await screen.findByLabelText('Your password')
    await user.type(password, 'short{Enter}')
    expect(await screen.findByText('Use 14 characters or more.')).toBeInTheDocument()
    expect(password).toHaveAttribute('aria-invalid', 'true')
    expect(screen.queryByText('The app')).not.toBeInTheDocument()

    await user.clear(password)
    await user.type(password, `${NEW}{Enter}`)
    expect(await screen.findByText('The app')).toBeInTheDocument()
  })

  it('asks someone signed in on this browser to sign out first, then carries on', async () => {
    asLaptop()
    const backend = serve({}, signedIn())
    const { user } = renderPage()

    expect(
      await screen.findByText("You're signed in as Sample Admin on this browser."),
    ).toBeInTheDocument()
    // Nothing about the link is asked while someone else is signed in.
    expect(backend.calls.filter((call) => call.path.startsWith('/auth/welcome'))).toEqual([])

    backend.handlers.me = signedOut()
    await user.click(screen.getByRole('button', { name: SIGN_OUT_AND_CARRY_ON }))
    expect(
      await screen.findByRole('heading', { name: 'Welcome to Contour, Jo.' }),
    ).toBeInTheDocument()
    expect(backend.calls.some((call) => call.path === '/auth/logout')).toBe(true)
  })

  it('says a link without its code is not whole, and asks nothing', async () => {
    asLaptop()
    const backend = serve()
    renderPage('')

    expect(await screen.findByRole('alert')).toHaveTextContent(NO_CODE)
    expect(backend.calls.filter((call) => call.path.startsWith('/auth/welcome'))).toEqual([])
  })

  it('fits a phone at 390px: the band on top, then the card with its one button', async () => {
    asPhone()
    serve()
    renderPage()

    const heading = await screen.findByRole('heading', { name: 'Welcome to Contour, Jo.' })
    expect(screen.getByRole('banner')).toBeInTheDocument() // the brand band across the top
    const card = heading.closest('section')
    expect(card).not.toBeNull()
    expect(within(card as HTMLElement).getByRole('button', { name: SET_AND_SIGN_IN })).toHaveClass(
      'w-full',
    )
  })
})

describe('codeOf', () => {
  it('reads the code after the #, and nothing else', () => {
    expect(codeOf(`#${CODE}`)).toBe(CODE)
    expect(codeOf('')).toBe('')
    expect(codeOf('#')).toBe('')
    expect(codeOf(`#${CODE}%20`)).toBe(CODE)
    expect(codeOf('#%E0%A4%A')).toBe('')
  })
})
