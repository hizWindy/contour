import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ResolvedConfig } from 'vite'
import { afterEach, describe, expect, it } from 'vitest'
import {
  assetsAskedFor,
  contourServiceWorker,
  describeBuild,
  filesUnder,
  serviceWorkerSource,
  versionOf,
} from '../../vite-pwa.ts'

/*
  The plugin that writes the service worker at the end of a build (Improvements 1, #9): what it
  reads from a finished build, and what it hands the worker.
*/

const temporary: string[] = []
afterEach(() => {
  for (const dir of temporary.splice(0)) rmSync(dir, { recursive: true, force: true })
})

/** A small finished build: index.html asking for three files, one more page, and the shell. */
function aBuild(): string {
  const dist = mkdtempSync(join(tmpdir(), 'contour-dist-'))
  temporary.push(dist)
  mkdirSync(join(dist, 'assets'))
  mkdirSync(join(dist, 'icons'))
  writeFileSync(
    join(dist, 'index.html'),
    '<link rel="modulepreload" href="/assets/framework-a.js"><script type="module" src="/assets/index-b.js"></script><link rel="stylesheet" href="/assets/index-c.css"><link rel="icon" href="/favicon.svg">',
  )
  for (const name of [
    'framework-a.js',
    'index-b.js',
    'index-c.css',
    'page-d.js',
    'page-d.js.map',
  ]) {
    writeFileSync(join(dist, 'assets', name), name)
  }
  writeFileSync(join(dist, 'manifest.webmanifest'), '{}')
  writeFileSync(join(dist, 'favicon.svg'), '<svg/>')
  writeFileSync(join(dist, 'icons', 'icon-192.png'), 'png')
  return dist
}

describe('reading a build', () => {
  it('reads the files a page asks for from its HTML, each once, in order, without a search or hash', () => {
    expect(
      assetsAskedFor(
        '<script src="/assets/a.js?v=1"></script><link href="/assets/b.css#top"><link href="/assets/a.js"><img src="/other/x.png"><a href="https://example.com/assets/z.js">',
      ),
    ).toEqual(['/assets/a.js', '/assets/b.css'])
  })

  it('lists every file under a folder as a website path, sorted, without source maps', () => {
    const dist = aBuild()
    expect(filesUnder(join(dist, 'assets'), '/assets')).toEqual([
      '/assets/framework-a.js',
      '/assets/index-b.js',
      '/assets/index-c.css',
      '/assets/page-d.js',
    ])
    expect(filesUnder(join(dist, 'nope'), '/nope')).toEqual([])
  })

  it('keeps what the first screen needs, lists every file for the tidy-up, and stamps a version', () => {
    const dist = aBuild()
    const build = describeBuild(dist)
    // The shell's own files that this build has, then what index.html asks for. No page-d: it is
    // kept the first time someone opens that page.
    expect(build.precache).toEqual([
      '/index.html',
      '/manifest.webmanifest',
      '/favicon.svg',
      '/icons/icon-192.png',
      '/assets/framework-a.js',
      '/assets/index-b.js',
      '/assets/index-c.css',
    ])
    expect(build.assets).toContain('/assets/page-d.js')
    expect(build.assets).toHaveLength(4)
    expect(build.version).toMatch(/^[0-9a-f]{12}$/)
  })

  it('changes its version when a file of the shell changes, and only then', () => {
    const dist = aBuild()
    const before = describeBuild(dist).version
    // A page that is not in the shell changes: the version, and so the update notice, stays.
    writeFileSync(join(dist, 'assets', 'page-d.js'), 'changed')
    expect(describeBuild(dist).version).toBe(before)
    writeFileSync(join(dist, 'assets', 'index-b.js'), 'changed')
    expect(describeBuild(dist).version).not.toBe(before)
    expect(versionOf(dist, ['/favicon.svg'])).toMatch(/^[0-9a-f]{12}$/)
  })
})

/** The website's folder, where the plugin finds the worker's code (src/pwa/sw.js). */
const FRONTEND = join(import.meta.dirname, '..', '..')

/** The plugin's two steps, as Vite runs them at the end of a build into `dist`. */
async function endOfBuild(dist: string, write: boolean): Promise<void> {
  const plugin = contourServiceWorker()
  const config = { root: FRONTEND, build: { outDir: dist, write } } as unknown as ResolvedConfig
  const resolved = plugin.configResolved
  const close = plugin.closeBundle
  if (typeof resolved !== 'function' || typeof close !== 'object') {
    throw new Error('The plugin no longer has its two steps.')
  }
  await resolved.call({} as never, config)
  await close.handler.call({} as never)
}

describe('writing the worker', () => {
  it('writes sw.js into a build that wrote its files', async () => {
    const dist = aBuild()
    await endOfBuild(dist, true)
    expect(readFileSync(join(dist, 'sw.js'), 'utf8')).toMatch(/^const __BUILD__ = \{"version":/)
  })

  it('reads and writes nothing for a build that writes no files, like the bundle report (T5-5)', async () => {
    // A fresh checkout: no dist at all, so there is nothing to read.
    const fresh = mkdtempSync(join(tmpdir(), 'contour-fresh-'))
    temporary.push(fresh)
    const missing = join(fresh, 'dist')
    await expect(endOfBuild(missing, false)).resolves.toBeUndefined()
    expect(existsSync(join(missing, 'sw.js'))).toBe(false)
    // An older build's dist: its worker stays as it was.
    const dist = aBuild()
    writeFileSync(join(dist, 'sw.js'), 'the older build’s worker')
    await endOfBuild(dist, false)
    expect(readFileSync(join(dist, 'sw.js'), 'utf8')).toBe('the older build’s worker')
  })

  it('puts the build in front of the worker, as plain data the worker reads as __BUILD__', () => {
    const source = serviceWorkerSource('self.noop()', {
      version: 'abc',
      precache: ['/x'],
      assets: [],
    })
    expect(source).toBe(
      'const __BUILD__ = {"version":"abc","precache":["/x"],"assets":[]};\nself.noop()',
    )
  })
})
