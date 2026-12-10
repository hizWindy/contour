import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

// Fonts come from Fontsource, so the app serves them itself (the CSP allows only our own files).
// Titillium Web: Regular 400 and SemiBold 600. IBM Plex Serif: empty states, welcome, quotes.
import '@fontsource/titillium-web/400.css'
import '@fontsource/titillium-web/600.css'
import '@fontsource/ibm-plex-serif/latin-400.css'
import '@fontsource/ibm-plex-serif/latin-ext-400.css'

import './styles/index.css'
import { meQueryOptions } from './api/hooks'
import { createQueryClient } from './api/query'
import { App } from './App'
// By its own file, not the kit's index: the first visit then carries only MotionRoot.
import { MotionRoot } from './components/motion/motion-root'
import { watchInstall } from './pwa/install'
import { registerServiceWorker } from './pwa/register'
import { takeSplash, whenStarted } from './pwa/splash'
import { MODULES } from './modules'
import { createAppRouter, routes } from './router'
import { preloadOnIntent } from './shell/intent'
import { prefetchOnNavigation, prefetchPage } from './shell/prefetch'
import { preloadNextPages } from './shell/preload'
import { applyTheme, readThemeChoice, watchBrowserBar } from './shell/theme'
import { warmModulePages } from './shell/warm-module'

// A light or dark choice made in the command menu, kept from the last visit.
applyTheme(readThemeChoice())
// The browser's own bar follows the computer's switch to dark and back, in "follow the computer".
watchBrowserBar()
// The browser says once, soon after the page loads, that the site can be installed as an app.
watchInstall()
// The installed app's splash (pwa/splash/): its first frame is already up. Taken in hand before
// the router reads the address, which can ask for it in a browser tab (?splash).
const splash = takeSplash()

const root = document.getElementById('root')
if (!root) {
  throw new Error('index.html has no #root element')
}

// The page's data starts downloading with the page's code, not after it (PLAN-V7 C1). That needs
// the router and the cache before the first draw, so they are made here and handed to the app.
const queryClient = createQueryClient()
const router = createAppRouter()
prefetchOnNavigation(router, queryClient)
// Every page waits for "who is signed in", so that goes out first too, then any initial route
// prefetch runs with the person's ticks known (never firing 403s on blocked URLs).
const signedIn = queryClient.ensureQueryData(meQueryOptions())
void signedIn.then(
  () => {
    prefetchPage(router.routes, router.state.location, queryClient)
  },
  () => undefined,
)

// MotionRoot loads the motion kit's features once, for every page (PLAN-V13 T2-4).
createRoot(root).render(
  <StrictMode>
    <MotionRoot>
      <App queryClient={queryClient} router={router} />
    </MotionRoot>
  </StrictMode>,
)

// The splash lifts away once the page knows who is signed in and has its own code.
splash?.play(Promise.allSettled([signedIn, whenStarted(router)]))

// The website as an app (Improvements 1, #9): the service worker, once the page has loaded.
registerServiceWorker()

// Once the first screen is up and the browser is idle: the code of the pages people open next.
preloadNextPages(routes)
// And a page's code and data as soon as someone points at its link (PLAN-V7 C2).
preloadOnIntent(routes, queryClient)
// And, in a project that opts in, the other pages of the project someone is working in, so a
// switch between them has nothing left to wait for (Improvements 1, #10).
warmModulePages(router, queryClient, MODULES)
