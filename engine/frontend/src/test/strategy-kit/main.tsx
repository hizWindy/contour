/**
 * The entry of the kit's page (`index.html` beside it), for `scripts/strategy-kit.js`.
 *
 *   ?view=projects   the tile rows, the sections and the projects (the default)
 *   ?view=status     Status updates' save bar over four drafts
 *   ?view=saved      the save bar once saved
 *   ?view=meeting    the meeting screen's frame
 *   &theme=dark      dark (light without it)
 *
 * It loads the app's fonts, styles and motion the way `src/main.tsx` does, and nothing else: no
 * sign-in, no API and no service worker.
 */
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createBrowserRouter, RouterProvider } from 'react-router'

import '@fontsource/titillium-web/400.css'
import '@fontsource/titillium-web/600.css'
import '@fontsource/ibm-plex-serif/latin-400.css'

import '@/styles/index.css'
// By its own file, as `src/main.tsx` takes it.
import { MotionRoot } from '@/components/motion/motion-root'
import { KitPage } from './views'

const theme = new URLSearchParams(window.location.search).get('theme') === 'dark' ? 'dark' : 'light'
document.documentElement.setAttribute('data-theme', theme)

const root = document.getElementById('root')
if (!root) throw new Error('The kit page has no #root element')

// A data router, as the app has: the bottom sheet adds a step to the browser's history.
const router = createBrowserRouter([{ path: '*', Component: KitPage }])

createRoot(root).render(
  <StrictMode>
    <MotionRoot>
      <RouterProvider router={router} />
    </MotionRoot>
  </StrictMode>,
)
