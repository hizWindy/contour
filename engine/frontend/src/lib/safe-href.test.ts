import { describe, expect, it } from 'vitest'
import { appPath, hostOf, namedSource, safeHref, websiteHref } from './safe-href'

describe('safeHref', () => {
  it('lets a plain http or https address through', () => {
    expect(safeHref('https://www.afr.com/property/office')).toBe(
      'https://www.afr.com/property/office',
    )
    expect(safeHref('http://example.com')).toBe('http://example.com/')
    expect(safeHref('HTTPS://Example.COM/A?b=c#d')).toBe('https://example.com/A?b=c#d')
  })

  it.each([
    'javascript:alert(1)',
    'JaVaScRiPt:alert(1)',
    'jav\tascript:alert(1)',
    ' javascript:alert(1)',
    'javascript://example.com/%0Aalert(1)',
    'data:text/html,<script>alert(1)</script>',
    'vbscript:msgbox(1)',
    'file:///etc/passwd',
    'ftp://example.com/file',
    'blob:https://example.com/uuid',
    'mailto:a@b.com',
    'tel:+61400000000',
  ])('refuses %s', (value) => {
    expect(safeHref(value)).toBeNull()
  })

  it('refuses addresses that are not whole, absolute web addresses', () => {
    for (const value of [
      '',
      '//example.com/x',
      '/relative/path',
      'example.com',
      'https://',
      'not a url',
    ]) {
      expect(safeHref(value), value).toBeNull()
    }
  })

  it('refuses a user name or password in the address', () => {
    expect(safeHref('https://user:pass@example.com/')).toBeNull()
    expect(safeHref('https://user@example.com/')).toBeNull()
  })

  it('refuses spaces and control characters, which can smuggle a second address', () => {
    expect(safeHref('https://example.com/a b')).toBeNull()
    expect(safeHref('https://example.com/\n')).toBeNull()
    expect(safeHref('https://example.com/\u0000')).toBeNull()
    expect(safeHref('https://example.com/\u007f')).toBeNull()
    expect(safeHref('https://example.com/\u0085')).toBeNull()
    expect(safeHref('https://example.com/ ')).toBeNull()
  })

  it('refuses more than 500 characters', () => {
    const long = `https://example.com/${'a'.repeat(480)}`
    expect(long.length).toBe(500)
    expect(safeHref(long)).toBe(long)
    expect(safeHref(`${long}a`)).toBeNull()
    // Unless its own route takes longer ones, like the link that joins a meeting.
    expect(safeHref(`${long}a`, { longest: 501 })).toBe(`${long}a`)
    expect(safeHref(`${long}aa`, { longest: 501 })).toBeNull()
  })

  it('refuses a value that is not text', () => {
    expect(safeHref(null)).toBeNull()
    expect(safeHref(undefined)).toBeNull()
    expect(safeHref(42)).toBeNull()
    expect(safeHref({ toString: () => 'https://example.com' })).toBeNull()
  })
})

describe('hostOf', () => {
  it('gives the host without www', () => {
    expect(hostOf('https://www.afr.com/a/b')).toBe('afr.com')
    expect(hostOf('https://news.example.com.au/x')).toBe('news.example.com.au')
  })

  it('keeps an internationalised name in its xn-- form', () => {
    expect(hostOf('https://bücher.example/')).toBe('xn--bcher-kva.example')
  })

  it('gives null for an unsafe link', () => {
    expect(hostOf('javascript:alert(1)')).toBeNull()
    expect(hostOf(null)).toBeNull()
  })
})

describe('websiteHref', () => {
  it('builds an https address from a bare domain', () => {
    expect(websiteHref('acme.com.au')).toBe('https://acme.com.au/')
    expect(websiteHref('Sub-Domain.Example.co')).toBe('https://sub-domain.example.co/')
  })

  it.each([
    'javascript:alert(1)',
    'https://acme.com',
    'acme.com/path',
    'acme',
    'a b.com',
    '-bad.com',
    'bad-.com',
    'acme.com:8080',
    'user@acme.com',
    '<img src=x onerror=alert(1)>',
    '',
  ])('refuses %s', (value) => {
    expect(websiteHref(value)).toBeNull()
  })

  it('refuses a domain over 100 characters', () => {
    expect(websiteHref(`${'a'.repeat(60)}.${'b'.repeat(60)}.com`)).toBeNull()
  })

  it('refuses a value that is not text', () => {
    expect(websiteHref(null)).toBeNull()
    expect(websiteHref(12)).toBeNull()
  })
})

describe('appPath (PLAN-V30 choice 15)', () => {
  it("lets a page of this app through, like a lead's card", () => {
    const lead = '/leads/3f2b9c1d-0000-4000-8000-000000000000'
    expect(appPath(lead)).toBe(lead)
    expect(appPath('/companies?q=Northwind#people')).toBe('/companies?q=Northwind#people')
  })

  it.each([
    '//example.com/leads/1',
    '/\\example.com/leads/1',
    '/leads\\1',
    'https://example.com/leads/1',
    'javascript:alert(1)',
    'leads/1',
    '',
    ' /leads/1',
    '/leads/1\n',
    '/leads/a b',
  ])('refuses %s, which is another site or not a path', (value) => {
    expect(appPath(value)).toBeNull()
  })

  it('refuses more than 500 characters, and a value that is not text', () => {
    const long = `/leads/${'a'.repeat(493)}`
    expect(long.length).toBe(500)
    expect(appPath(long)).toBe(long)
    expect(appPath(`${long}a`)).toBeNull()
    expect(appPath(null)).toBeNull()
    expect(appPath(undefined)).toBeNull()
    expect(appPath(42)).toBeNull()
  })
})

describe('namedSource (PLAN-V30 T2-4)', () => {
  it('names Core Signal for its home page: it has no page for each company', () => {
    expect(namedSource('https://coresignal.com/')).toBe('Core Signal')
    expect(namedSource('https://coresignal.com')).toBe('Core Signal')
    expect(namedSource('https://www.coresignal.com/')).toBe('Core Signal')
  })

  it('leaves every other address to be a link, or no link', () => {
    expect(namedSource('https://coresignal.com/company/123')).toBeNull()
    expect(namedSource('https://coresignal.com/?q=1')).toBeNull()
    expect(namedSource('https://notcoresignal.com/')).toBeNull()
    expect(namedSource('https://example.com/')).toBeNull()
    expect(namedSource('javascript:alert(1)')).toBeNull()
    expect(namedSource(null)).toBeNull()
  })
})
