import { useCommandState } from 'cmdk'
import { Download, Moon, Monitor, PanelLeft, Search, Sun } from 'lucide-react'
import { Suspense, useEffect, type ReactNode } from 'react'
import { useNavigate } from 'react-router'
import { Button } from '@/components/ui/button'
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from '@/components/ui/command'
import { Kbd, KbdGroup } from '@/components/ui/kbd'
import { useSidebar } from '@/components/ui/sidebar'
import { useMe } from '@/api/hooks'
import { isPlatformAdmin } from '@/auth/can'
import { PLANNED } from '@/modules'
import { install, INSTALL_STEPS, useInstallWay } from '@/pwa/install'
import { byBestMatch, pageValue } from './command-order'
import { COMMAND_MENU, useOpenState } from './open-state'
import { useVisibleModules, visiblePages } from './visible-modules'
import { ADMIN_TABS, HOME, type AppModule, type CommandsProps, type NavItem } from './nav'
import { applyTheme, type ThemeChoice } from './theme'

/** True for Ctrl+K, or Cmd+K on a Mac. */
function isOpenShortcut(event: KeyboardEvent): boolean {
  return (event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'k'
}

interface ThemeAction {
  choice: ThemeChoice
  label: string
  icon: typeof Sun
}

const THEME_ACTIONS: readonly ThemeAction[] = [
  { choice: 'light', label: 'Use light colours', icon: Sun },
  { choice: 'dark', label: 'Use dark colours', icon: Moon },
  { choice: 'system', label: "Follow the computer's colours", icon: Monitor },
]

function PageItem({ item, onSelect }: { item: NavItem; onSelect: (to: string) => void }) {
  const Icon = item.icon
  return (
    <CommandItem
      value={pageValue(item)}
      keywords={item.keywords}
      onSelect={() => {
        onSelect(item.to)
      }}
    >
      <Icon aria-hidden="true" />
      <span>{item.label}</span>
    </CommandItem>
  )
}

/**
 * Home, then each project's pages and its own actions, a group each, in the menu's order: a project
 * drawn above Home in the menu (`aboveHome`; none since PLAN-V31) comes before Home here too. While
 * something is typed, Home comes first and the projects go best match first (`command-order.ts`),
 * since Enter takes the first entry that matches at all. It reads what is typed from the menu
 * itself, so it is drawn inside the `Command`.
 */
function ProjectGroups({ go, run }: CommandsProps) {
  const me = useMe().data
  const modules = useVisibleModules()
  const search = useCommandState((state) => state.search)
  const ordered = byBestMatch(modules, me, search)
  const typing = search.trim() !== ''
  const group = (app: AppModule) => {
    const Commands = app.commands
    return (
      <CommandGroup key={app.id} heading={app.name}>
        {visiblePages(me, app.pages, app.app).map((item) => (
          <PageItem key={item.to} item={item} onSelect={go} />
        ))}
        {Commands ? (
          // A module's own entries may load late (the Assistant's do): nothing shows till then.
          <Suspense fallback={null}>
            <Commands go={go} run={run} />
          </Suspense>
        ) : null}
      </CommandGroup>
    )
  }
  const above = typing ? [] : ordered.filter((app) => app.aboveHome === true)
  const rest = typing ? ordered : ordered.filter((app) => app.aboveHome !== true)
  return (
    <>
      {above.map(group)}
      <CommandGroup heading="Pages">
        <PageItem item={HOME} onSelect={go} />
      </CommandGroup>
      {rest.map(group)}
    </>
  )
}

/**
 * Jump to any page, or run an action, from the keyboard: Ctrl+K (Cmd+K on a Mac) opens it from
 * anywhere, also while typing in a field. It lists Home, each project's pages and its own actions
 * in the menu's order (Reporting first, PLAN-V31 choice 24; the Assistant's "Log a call",
 * PLAN-V17 T3-7, PLAN-V22 T2-1), the projects still to be developed, the Admin tabs, and a few
 * actions. Only the projects this person may use are listed.
 *
 * Whether it is open is kept in a small store (`open-state.ts`), so the phone Home's top row, which
 * draws this same menu in its own place, opens the same one (PLAN-V33 T5-2).
 */
export function CommandMenu(): ReactNode {
  const [open, setOpen] = useOpenState(COMMAND_MENU)
  const me = useMe().data
  const showAdmin = isPlatformAdmin(me)
  const navigate = useNavigate()
  const { toggleSidebar } = useSidebar()
  // Install Contour as an app: the browser's own dialog, or the steps on an iPhone. Only while it
  // can still be done (Improvements 1, #9).
  const installWay = useInstallWay()

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (isOpenShortcut(event)) {
        event.preventDefault() // the browser's own Ctrl+K (a search box) stays out of the way
        COMMAND_MENU.toggle()
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [])

  const run = (action: () => void): void => {
    setOpen(false)
    action()
  }
  // As it closes, the menu puts the focus back nowhere (Radix's dialog returns it only to its own
  // trigger, and this one has none), so a page that takes the focus keeps it: Log a call's picker.
  const go: CommandsProps['go'] = (to) => {
    run(() => {
      void navigate(to)
    })
  }

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        // On a phone it is a search icon, 44px square: the words and the keys would crowd the bar.
        // A touch screen has no Ctrl key, so the keys go there too, and it is 44px tall there.
        className="gap-2 text-muted-foreground touch:h-11 max-sm:w-11 max-sm:px-0"
        onClick={() => {
          setOpen(true)
        }}
      >
        <Search aria-hidden="true" />
        <span className="max-sm:sr-only">Go to a page</span>
        <KbdGroup className="ml-2 touch:hidden" aria-hidden="true">
          <Kbd>Ctrl</Kbd>
          <Kbd>K</Kbd>
        </KbdGroup>
      </Button>
      <CommandDialog
        open={open}
        onOpenChange={setOpen}
        title="Go to a page"
        description="Type a page name or an action, then press Enter."
      >
        {/* This CommandDialog does not add the <Command> that holds cmdk's state, so it is here. */}
        <Command>
          <CommandInput placeholder="Type a page or an action" />
          <CommandList>
            <CommandEmpty>Nothing matches. Try another word.</CommandEmpty>
            <ProjectGroups go={go} run={run} />
            <CommandGroup heading="To be developed">
              {PLANNED.map(({ to, name, icon }) => (
                <PageItem key={to} item={{ to, label: name, icon }} onSelect={go} />
              ))}
            </CommandGroup>
            {showAdmin ? (
              <CommandGroup heading="Admin">
                {ADMIN_TABS.map((item) => (
                  <PageItem key={item.to} item={item} onSelect={go} />
                ))}
              </CommandGroup>
            ) : null}
            <CommandSeparator />
            <CommandGroup heading="Actions">
              <CommandItem
                value="Show or hide the menu"
                keywords={['sidebar']}
                onSelect={() => {
                  run(toggleSidebar)
                }}
              >
                <PanelLeft aria-hidden="true" />
                <span>Show or hide the menu</span>
              </CommandItem>
              {installWay ? (
                <CommandItem
                  value="Install Contour as an app"
                  keywords={['app', 'home screen', 'phone', 'desktop']}
                  onSelect={() => {
                    run(() => {
                      void install()
                    })
                  }}
                >
                  <Download aria-hidden="true" />
                  <span>
                    {installWay === 'prompt' ? 'Install Contour on this device' : INSTALL_STEPS}
                  </span>
                </CommandItem>
              ) : null}
              {THEME_ACTIONS.map(({ choice, label, icon: Icon }) => (
                <CommandItem
                  key={choice}
                  value={label}
                  keywords={['theme', 'dark mode', 'light mode']}
                  onSelect={() => {
                    run(() => {
                      applyTheme(choice)
                    })
                  }}
                >
                  <Icon aria-hidden="true" />
                  <span>{label}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </CommandDialog>
    </>
  )
}
