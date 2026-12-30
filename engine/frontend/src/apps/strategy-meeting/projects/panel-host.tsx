/**
 * A project's panel on Actions, Status updates and Minutes (PLAN-V40 choice 43): a project's name
 * there is a link that opens the same panel in place, so nobody goes back to Key projects to look
 * something up.
 *
 * - **`ProjectPanelHost`** wraps the page. The open project is in the address (`?project=<id>`,
 *   with its tab at `?panel=`), as on Key projects, so Back, a link and a reload keep it. Opening
 *   adds a step for the browser's Back button; closing takes the project out in place.
 * - **`ProjectName`** is the name: a button that reads as a link, by click and by keyboard. The
 *   focus goes back to it as the panel closes. With no host around it, or no project, it is plain
 *   words.
 * - **The panel's code loads when a name is first pressed** (or when the page opens with a project
 *   in its address), never with the page, so these pages don't get slower. The pointer or the
 *   focus on a name starts it loading.
 * - **Previous and Next aren't here** (Key projects only): these pages have no list to follow.
 * - A project that's off the list says so in plain words, as the panel does on Key projects.
 */
import { lazy, Suspense, useCallback, useRef, useState, type ReactNode } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { cn } from '@/lib/utils'
import { OpenProjectContext, useOpenProject } from './open-project'
import { closePanel, openPanel, PROJECT_PARAM } from './panel-tab'

const loadPanel = () => import('./panel-anywhere')
const PanelAnywhere = lazy(loadPanel)

export function ProjectPanelHost({ children }: { children: ReactNode }) {
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  const openId = params.get(PROJECT_PARAM)
  // The name that opened it, to give the focus back to as it closes.
  const opener = useRef<HTMLElement | null>(null)
  const [lastOpen, setLastOpen] = useState<string | null>(openId)
  if (openId && openId !== lastOpen) setLastOpen(openId)
  // Drawn once opened, and kept, so it closes with its own motion.
  const seen = lastOpen !== null

  const search = params.toString()
  const open = useCallback(
    (id: string, from: HTMLElement): void => {
      opener.current = from
      const next = openPanel(new URLSearchParams(search), id)
      if (next.toString() === search) return
      void navigate({ search: `?${next.toString()}` }, { preventScrollReset: true })
    },
    [navigate, search],
  )

  const close = (): void => {
    setParams((current) => closePanel(current), { replace: true, preventScrollReset: true })
  }

  const returnFocus = (): HTMLElement | null => {
    const before = opener.current
    if (before?.isConnected && before.closest('[inert]') === null) return before
    // The name went, like a ticked action's row: the same project's name elsewhere on the page.
    return lastOpen
      ? document.querySelector<HTMLElement>(`[data-project-name="${CSS.escape(lastOpen)}"]`)
      : null
  }

  return (
    <OpenProjectContext value={open}>
      {children}
      {seen ? (
        <Suspense fallback={null}>
          <PanelAnywhere projectId={openId} onClose={close} returnFocus={returnFocus} />
        </Suspense>
      ) : null}
    </OpenProjectContext>
  )
}

const LOOKS = {
  /** In a line of small words: the link colour, a little heavier. */
  link: 'font-semibold text-link',
  /** A heading or a row's own name: as the Key projects list shows a company. */
  title: 'text-foreground',
} as const

export interface ProjectNameProps {
  /** The project's id. Null: plain words, like an action with no project. */
  id: string | null | undefined
  /** The company, or the deal when it has none. */
  name: string
  look?: keyof typeof LOOKS
  className?: string
}

export function ProjectName({ id, name, look = 'link', className }: ProjectNameProps) {
  const open = useOpenProject()
  if (!open || !id) return name
  const near = (): void => {
    void loadPanel()
  }
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      data-project-name={id}
      onClick={(event) => {
        open(id, event.currentTarget)
      }}
      onPointerEnter={near}
      onFocus={near}
      className={cn(
        // Where a finger can hit it grows to 44px without moving the words around it.
        "relative max-w-full rounded-sm text-left break-words underline-offset-4 after:absolute after:-inset-x-1 after:-inset-y-1 after:content-[''] hover:underline touch:after:-inset-y-3.5",
        LOOKS[look],
        className,
      )}
    >
      {name}
    </button>
  )
}
