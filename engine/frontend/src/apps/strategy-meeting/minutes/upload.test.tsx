/**
 * Upload a transcript (PLAN-V38 T4-6, choice 28): the three steps (the meeting, where it is from
 * with how to get its file, and the file or the pasted text), AI at work, and what it found, with
 * Add to the minutes, its Undo and Not now, and "Which project?" and "Who owns this?" before an
 * add that needs them. Each refusal in plain words: a PDF, another kind, a file over 1 MB, the
 * server's own, and AI that couldn't read it. Made-up names only.
 */
import { act, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { Feature } from '@/auth/can'
import type { Call } from '@/test/mock-api'
import { renderWithProviders } from '@/test/render'
import { asWidth } from '@/test/screen'
import { strategyPerson } from '../now-fixtures'
import {
  findingsOf,
  JO,
  minutesOf,
  NORTHWIND,
  serveMinutes,
  writesTo,
  type ServeMinutes,
} from './fixtures'
import MinutesPage from './index'
import { transcriptForm, type Minutes } from './queries'

const RUN: Feature = 'strategy_meeting.run'

function open(given: ServeMinutes = {}, width = 1440) {
  asWidth(width)
  const server = serveMinutes(strategyPerson('staff', [RUN]), given)
  const view = renderWithProviders(<MinutesPage />, {
    queryClient: server.queryClient,
    route: '/strategy-meeting/minutes',
    // The page checks a file's kind itself, in plain words: the picker lets any file through here.
    userEventOptions: { applyAccept: false },
  })
  return { ...server, ...view }
}

/** Opens the upload: from the page's header, or (`card`) from the invite beside the summary. */
async function startUpload(
  user: ReturnType<typeof open>['user'],
  from: 'header' | 'card' = 'header',
): Promise<HTMLElement> {
  await screen.findByRole('heading', { name: /^What goes out/ })
  const buttons = screen.getAllByRole('button', { name: 'Upload a transcript' })
  const button = from === 'header' ? buttons[0] : buttons.at(-1)
  if (!button) throw new Error('No upload button')
  await user.click(button)
  return screen.findByRole('dialog', { name: 'Upload a transcript' })
}

function file(name: string, size = 2_000, type = 'text/vtt'): File {
  return new File(['x'.repeat(size)], name, { type })
}

/** The minutes after a read: from a Teams transcript, with what AI found. */
function readMinutes(change: Partial<Minutes> = {}): Minutes {
  return minutesOf({
    findings: findingsOf(),
    transcript_source: 'teams',
    transcript_read_at: '2026-12-14T23:10:00Z',
    source_words: 'Live notes and Microsoft Teams transcript',
    ...change,
  })
}

describe('Upload a transcript', () => {
  it('goes through the three steps, and adds what AI found', async () => {
    let release: (answer: Minutes) => void = () => undefined
    const finding = findingsOf()
    let state = readMinutes()
    const moved = (id: string, to: 'new' | 'added' | 'not_now'): Minutes => {
      state = {
        ...state,
        findings: state.findings.map((each) => (each.id === id ? { ...each, state: to } : each)),
      }
      return state
    }
    const { user, calls } = open({
      transcript: () =>
        new Promise<Minutes>((resolve) => {
          release = resolve
        }),
      finding: (id, move) =>
        moved(id, move === 'add' ? 'added' : move === 'undo' ? 'new' : 'not_now'),
    })
    const dialog = await startUpload(user, 'card')
    const steps = within(dialog)
    expect(steps.getByText('Step 1 of 3')).toBeInTheDocument()
    expect(steps.getByRole('combobox', { name: 'Which meeting' })).toHaveTextContent(/Tue 15 Dec/)
    expect(steps.getByRole('radio', { name: 'Microsoft Teams' })).toHaveAttribute(
      'aria-checked',
      'true',
    )
    expect(
      steps.getByText(
        'In Teams, open the meeting chat, then Recap, then Transcript, and download it.',
      ),
    ).toBeInTheDocument()
    await user.click(steps.getByRole('radio', { name: 'Zoom' }))
    expect(
      steps.getByText('In Zoom, open Recordings, pick the meeting and download its transcript.'),
    ).toBeInTheDocument()
    expect(steps.getByText(/For a PDF, paste its text\./)).toBeInTheDocument()
    expect(
      steps.getByText("The transcript is read once and isn't kept. Only what AI found is saved."),
    ).toBeInTheDocument()
    const read = steps.getByRole('button', { name: 'Read it with AI' })
    expect(read).toBeDisabled()
    // One "Choose a file" for a screen reader: the hidden input behind the button isn't a second.
    expect(steps.getByLabelText('Choose a file')).toHaveAttribute('aria-hidden', 'true')

    await user.upload(steps.getByLabelText('Choose a file'), file('meeting.vtt'))
    expect(steps.getByText('meeting.vtt')).toBeInTheDocument()
    expect(steps.getByText('2 KB')).toBeInTheDocument()
    await user.click(read)

    expect(await steps.findByText('Step 2 of 3')).toBeInTheDocument()
    expect(steps.getByText('Reading the transcript')).toBeInTheDocument()
    expect(steps.getByText('About a minute for an hour of talk.')).toBeInTheDocument()
    const sent = writesTo(calls, '/transcript')[0]?.body as string
    expect(sent).toMatch(/name="source"\s+zoom/)
    // The file goes as `file` (`transcriptForm` keeps its name: its own test, below).
    expect(sent).toMatch(/name="file"/)

    await act(async () => {
      release(state)
      await Promise.resolve()
    })
    expect(await steps.findByText('Step 3 of 3')).toBeInTheDocument()
    expect(steps.getByRole('heading', { name: 'What AI found' })).toBeInTheDocument()
    expect(
      steps.getByText('1 action the live notes missed, and 2 recommendations.'),
    ).toBeInTheDocument()
    // AI wrote it: the mark says so, and to check it before using it.
    expect(steps.getByText('Written by AI. Check it before you use it.')).toBeInTheDocument()
    expect(
      steps.getByText('14 of 18 projects came up. Nothing goes to HubSpot until you send.'),
    ).toBeInTheDocument()

    // What the live notes missed: Add, then Undo.
    const missed = within(steps.getByText(finding[0]?.what ?? '').closest('li') as HTMLElement)
    expect(missed.getByText(/The second layout is what matters now/)).toHaveTextContent(
      '“The second layout is what matters now.” · Sam Sample, 24:00',
    )
    await user.click(missed.getByRole('button', { name: 'Add to the minutes' }))
    expect(await missed.findByText('Added to the minutes')).toBeInTheDocument()
    // The button pressed is gone: the focus moves to the one in its place.
    const undo = missed.getByRole('button', { name: `Undo: ${finding[0]?.what ?? ''}` })
    await waitFor(() => {
      expect(undo).toHaveFocus()
    })
    await user.click(undo)
    const again = await missed.findByRole('button', { name: 'Add to the minutes' })
    await waitFor(() => {
      expect(again).toHaveFocus()
    })

    // Put it first next week: which project first, as AI couldn't tell.
    const first = within(steps.getByText(finding[1]?.what ?? '').closest('li') as HTMLElement)
    const put = first.getByRole('button', { name: 'Put it first next week' })
    expect(put).toBeDisabled()
    await user.click(first.getByRole('combobox', { name: 'Which project?' }))
    await user.click(await screen.findByRole('option', { name: 'Northwind fit-out' }))
    await user.click(put)

    // An action nobody took: who owns it first.
    const owned = within(steps.getByText(finding[2]?.what ?? '').closest('li') as HTMLElement)
    expect(owned.getByRole('button', { name: 'Add to the minutes' })).toBeDisabled()
    await user.click(owned.getByRole('combobox', { name: 'Who owns this?' }))
    await user.click(await screen.findByRole('option', { name: JO.name }))
    await user.click(owned.getByRole('button', { name: 'Not now' }))
    // Left for now: the app's own "Not now" mark, and Undo shows it again.
    expect(
      await owned.findByRole('button', { name: `Undo: ${finding[2]?.what ?? ''}` }),
    ).toBeInTheDocument()
    expect(owned.queryByRole('button', { name: 'Not now' })).toBeNull()
    expect(owned.getByText('Not now').closest('[data-slot="badge"]')).not.toBeNull()

    await waitFor(() => {
      expect(
        writesTo(calls, '')
          .filter((call: Call) => call.path.includes('/findings/'))
          .map((call: Call) => [call.path.split('/').slice(-2).join('/'), call.body]),
      ).toEqual([
        [`${finding[0]?.id ?? ''}/add`, {}],
        [`${finding[0]?.id ?? ''}/undo`, null],
        [`${finding[1]?.id ?? ''}/add`, { project_id: NORTHWIND }],
        [`${finding[2]?.id ?? ''}/not-now`, null],
      ])
    })
    await user.click(steps.getByRole('button', { name: 'Done' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    // The invite that opened it is gone: the focus goes to the header's Upload.
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Upload a transcript' })).toHaveFocus()
    })
    // The page's card shows what AI found now, marked as AI's.
    const card = screen.getByRole('region', { name: 'AI recommends' })
    expect(within(card).getByText('Written by AI. Check it before you use it.')).toBeInTheDocument()
    expect(screen.getByText('From the Microsoft Teams transcript')).toBeInTheDocument()
    expect(screen.getByText('Live notes and Microsoft Teams transcript')).toBeInTheDocument()
  })

  it('keeps the focus on a finding’s button while its move goes, and a second press sends nothing', async () => {
    const [missed] = findingsOf()
    if (!missed) throw new Error('No finding')
    let state = readMinutes()
    let release: () => void = () => undefined
    const { user, calls } = open({
      minutes: state,
      finding: (id) =>
        new Promise<Minutes>((resolve) => {
          release = () => {
            state = {
              ...state,
              findings: state.findings.map((each) =>
                each.id === id ? { ...each, state: 'added' } : each,
              ),
            }
            resolve(state)
          }
        }),
    })
    const item = await waitFor(() => {
      const found = document.querySelector<HTMLElement>(`[data-finding="${missed.id}"]`)
      if (!found) throw new Error('Not shown yet')
      return within(found)
    })
    const add = item.getByRole('button', { name: 'Add to the minutes' })
    add.focus()
    await user.keyboard('{Enter}')
    await waitFor(() => {
      expect(add).toHaveAttribute('aria-disabled', 'true')
    })
    expect(add).not.toBeDisabled()
    expect(add).toHaveFocus()
    expect(item.getByRole('button', { name: 'Not now' })).toHaveAttribute('aria-disabled', 'true')
    await user.keyboard('{Enter}')
    const moves = () => writesTo(calls, '').filter((call: Call) => call.path.includes('/findings/'))
    expect(moves()).toHaveLength(1)

    // It went: the button pressed is gone, and the focus moves to Undo in its place.
    await act(async () => {
      release()
      await Promise.resolve()
    })
    const undo = await item.findByRole('button', { name: `Undo: ${missed.what}` })
    await waitFor(() => {
      expect(undo).toHaveFocus()
    })
    expect(moves()).toHaveLength(1)
  })

  it('refuses a PDF, another kind and a file over 1 MB, in plain words, before sending', async () => {
    const { user, calls } = open()
    const steps = within(await startUpload(user))
    const picker = steps.getByLabelText('Choose a file')
    const read = steps.getByRole('button', { name: 'Read it with AI' })
    for (const [given, words] of [
      [file('notes.pdf', 100, 'application/pdf'), 'For a PDF, paste its text.'],
      [
        file('notes.doc', 100, 'application/msword'),
        'Upload a .vtt, .srt, .txt or .docx file, or paste the text.',
      ],
      [
        file('long.txt', 1_000_001, 'text/plain'),
        'The file is over 1 MB. Upload a smaller one, or paste the part about the key projects.',
      ],
    ] as const) {
      await user.upload(picker, given)
      expect(steps.getByRole('alert')).toHaveTextContent(words)
      expect(read).toBeDisabled()
    }
    expect(writesTo(calls, '/transcript')).toEqual([])
  })

  it("shows the server's refusal at step 1, and pasted text goes with where it is from", async () => {
    const { user, calls } = open({
      transcript: () =>
        Response.json(
          {
            title: "Can't read the transcript",
            status: 422,
            detail: 'There are no words in it to read.',
            code: 'transcript_unreadable',
          },
          { status: 422 },
        ),
    })
    const steps = within(await startUpload(user))
    await user.click(steps.getByRole('button', { name: 'Or paste the text' }))
    await user.type(steps.getByLabelText('Paste the transcript'), 'Sam Sample 09:02: Hello.')
    await user.click(steps.getByRole('button', { name: 'Read it with AI' }))
    expect(await steps.findByRole('alert')).toHaveTextContent('There are no words in it to read.')
    expect(steps.getByText('Step 1 of 3')).toBeInTheDocument()
    const sent = writesTo(calls, '/transcript')[0]?.body as string
    expect(sent).toMatch(/name="source"\s+teams/)
    expect(sent).toMatch(/name="text"\s+Sam Sample 09:02: Hello\./)
    expect(sent).not.toMatch(/name="file"/)
  })

  it("says when AI couldn't read it, and Try again reads it again", async () => {
    let tries = 0
    const { user, calls } = open({
      transcript: () => {
        tries += 1
        return tries === 1
          ? Response.json(
              {
                title: "AI couldn't read it",
                status: 503,
                detail: 'AI took too long to read the transcript. Try again in a minute.',
                code: 'transcript_not_read',
              },
              { status: 503 },
            )
          : readMinutes()
      },
    })
    const steps = within(await startUpload(user))
    await user.upload(steps.getByLabelText('Choose a file'), file('meeting.srt'))
    await user.click(steps.getByRole('button', { name: 'Read it with AI' }))
    expect(await steps.findByText("Couldn't finish reading the transcript")).toBeInTheDocument()
    expect(
      steps.getByText('AI took too long to read the transcript. Try again in a minute.'),
    ).toBeInTheDocument()
    await user.click(steps.getByRole('button', { name: 'Try again' }))
    expect(await steps.findByText('Step 3 of 3')).toBeInTheDocument()
    expect(writesTo(calls, '/transcript')).toHaveLength(2)
  })

  it('works on a phone too', async () => {
    const { user } = open({ transcript: () => readMinutes() }, 390)
    const steps = within(await startUpload(user))
    await user.upload(steps.getByLabelText('Choose a file'), file('meeting.docx', 3_000, ''))
    await user.click(steps.getByRole('button', { name: 'Read it with AI' }))
    expect(await steps.findByRole('heading', { name: 'What AI found' })).toBeInTheDocument()
  })

  it('sends where it is from, and the file with its name or the pasted text, never both', () => {
    const vtt = file('meeting.vtt')
    const withFile = transcriptForm({
      meetingId: 'm1',
      source: 'teams',
      file: vtt,
      text: 'ignored',
    })
    expect(withFile.get('source')).toBe('teams')
    expect((withFile.get('file') as File).name).toBe('meeting.vtt')
    expect(withFile.has('text')).toBe(false)
    const pasted = transcriptForm({ meetingId: 'm1', source: 'other', file: null, text: 'Hello.' })
    expect(pasted.get('text')).toBe('Hello.')
    expect(pasted.has('file')).toBe(false)
  })
})
