// @vitest-environment node
/**
 * The company page's browser check (`scripts/company-page.js`) builds the website into a folder
 * of its own for each run (PLAN-V40 T4-5). It used one fixed folder in the system's temporary
 * folder and emptied it first, so two sessions running it at once wiped each other's build.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const script = readFileSync(join(import.meta.dirname, '../../../scripts/company-page.js'), 'utf8')

describe("the company page's browser check", () => {
  it('builds into a new temporary folder for each run, and removes it at the end', () => {
    expect(script).toMatch(/mkdtempSync\(join\(tmpdir\(\), 'contour-company-page-'\)\)/)
    expect(script).toMatch(/if \(!BUILT\) rmSync\(OUT, \{ recursive: true, force: true \}\)/)
    // No folder with a fixed name, which a second run would empty.
    expect(script).not.toMatch(/join\(tmpdir\(\), '[^']*-check'\)/)
  })

  it('never empties a folder it was given with DIST', () => {
    expect(script).toMatch(
      /const BUILT = process\.env\.DIST \? resolve\(process\.env\.DIST\) : null/,
    )
    expect(script).toMatch(/if \(!BUILT\) \{\s*await build\(/)
  })
})
