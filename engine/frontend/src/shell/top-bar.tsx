import { PanelLeft } from 'lucide-react'
import { Fragment, lazy, Suspense, useEffect, useState, type ComponentType } from 'react'
import { Link, useMatches } from 'react-router'
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '@/components/ui/breadcrumb'
import { Button } from '@/components/ui/button'
import { useSidebar } from '@/components/ui/sidebar'
import { CommandMenu } from './command-menu'
import { crumbsOf } from './crumbs'
import { useBottomMenuShows } from './menu-list'
import { UserMenu } from './user-menu'
import { useVisibleModules } from './visible-modules'

const APP_NAME = 'Contour'

/** The sign's file couldn't be downloaded (an old file gone after a deploy): nothing shows. */
function NoSign(): null {
  return null
}

/**
 * The sign of AI work (PLAN-V31 T2-4) loads late, in a file of its own with its list, its notice
 * and their words. It shows only after a request, and only while something runs, so the first
 * visit stays as it was (the pattern of the Assistant's `parts.ts`).
 */
const AiWorkSign = lazy(async (): Promise<{ default: ComponentType }> => {
  try {
    const { AiWorkSign: Sign } = await import('./ai-work')
    return { default: Sign }
  } catch {
    return { default: NoSign }
  }
})

/**
 * The buttons the projects bring (`AppModule.topBar`), like the Assistant's "Speak (V)" (PLAN-V22
 * T3-1), each in its own `Suspense`: they may load late, and show nothing till then. They sit
 * before Ctrl+K, so their coming moves nothing on the right of the bar.
 */
function ProjectButtons() {
  const modules = useVisibleModules()
  return modules.map((app) => {
    const Part = app.topBar
    return Part ? (
      <Suspense key={app.id} fallback={null}>
        <Part />
      </Suspense>
    ) : null
  })
}

/**
 * The bar above every page: the menu button, where you are (breadcrumbs), the projects' own
 * buttons, and the command menu. It also keeps the browser tab's title in step with the page.
 *
 * On a phone it also holds the account menu, and it stays at the top while the page scrolls, so
 * the account is always one tap away (PLAN-V15 T2-5). Under 640px its menu button steps aside
 * while the Menu at the bottom shows, so a page has one menu button (PLAN-V33 choice 36). It
 * comes back while a page pins its own bar at the bottom, and opens the same sheet.
 */
export function TopBar() {
  const { toggleSidebar, open, isMobile, openMobile } = useSidebar()
  const bottomMenu = useBottomMenuShows()
  const crumbs = crumbsOf(useMatches())
  const here = crumbs.at(-1)?.label

  const [scrolled, setScrolled] = useState(
    () => typeof window !== 'undefined' && window.scrollY > 0,
  )

  useEffect(() => {
    document.title = here ? `${here} - ${APP_NAME}` : APP_NAME
  }, [here])

  useEffect(() => {
    const onScroll = () => {
      setScrolled(window.scrollY > 0)
    }
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      window.removeEventListener('scroll', onScroll)
    }
  }, [])

  const expanded = isMobile ? openMobile : open
  return (
    <header
      data-scrolled={scrolled ? 'true' : undefined}
      className={`sticky top-0 z-20 flex h-14 shrink-0 items-center gap-2 border-b px-3 sm:gap-3 sm:px-4 ${scrolled ? 'glass-bar' : 'bg-background'}`}
    >
      {bottomMenu ? null : (
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          className="shrink-0"
          aria-label="Show or hide the menu"
          aria-expanded={expanded}
          // The page's one menu button, for the bottom sheet to give the focus back to.
          data-menu-button=""
          onClick={toggleSidebar}
        >
          <PanelLeft aria-hidden="true" />
        </Button>
      )}
      {/* One line, however narrow: the earlier crumbs keep their words, and the page you are on
          shortens with "..." when it must. */}
      <Breadcrumb className="min-w-0 flex-1">
        <BreadcrumbList className="flex-nowrap gap-1.5 sm:gap-2">
          {crumbs.map((crumb, index) => (
            <Fragment key={crumb.to}>
              {index > 0 ? <BreadcrumbSeparator className="shrink-0" /> : null}
              <BreadcrumbItem className={index === crumbs.length - 1 ? 'min-w-0' : 'shrink-0'}>
                {index === crumbs.length - 1 ? (
                  <BreadcrumbPage className="block truncate">{crumb.label}</BreadcrumbPage>
                ) : (
                  <BreadcrumbLink asChild>
                    <Link to={crumb.to} className="touch:py-2.5">
                      {crumb.label}
                    </Link>
                  </BreadcrumbLink>
                )}
              </BreadcrumbItem>
            </Fragment>
          ))}
        </BreadcrumbList>
      </Breadcrumb>
      {/* The shell's own sign of AI work (PLAN-V31 T2-4): "AI working: 2" while something runs.
          It comes first after the breadcrumbs, so its coming moves nothing on its right. */}
      <Suspense fallback={null}>
        <AiWorkSign />
      </Suspense>
      <ProjectButtons />
      <CommandMenu />
      {/* From a tablet up, the account is at the foot of the left menu. */}
      <UserMenu className="md:hidden" />
    </header>
  )
}
