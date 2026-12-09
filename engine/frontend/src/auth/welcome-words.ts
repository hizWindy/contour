/**
 * The Welcome page's words, and how it reads the code (PLAN-V37 T1-3, "Words on screen"). Every
 * word is TBC at Al-khair's look (A4).
 */

export const SET_AND_SIGN_IN = 'Set password and sign in'
export const SIGN_OUT_AND_CARRY_ON = 'Sign out and carry on'
export const PASSWORD_RULE = 'Use 14 characters or more. A few words in a row work well.'
export const NO_CODE = "This link isn't whole. Open it from your email again."
export const ENDED_FALLBACK = 'This link has ended or was already used. Ask for a new one.'
export const FAILED = "This page couldn't reach Contour. Check your connection and try again."

export function welcomeTitle(firstName: string): string {
  return `Welcome to Contour, ${firstName}.`
}

export function signInWith(login: string): string {
  return `You'll sign in with ${login}.`
}

export function signedInAs(name: string): string {
  return `You're signed in as ${name} on this browser.`
}

/**
 * The code after the #, as the email's link has it. Nothing else is read from the address. A
 * broken one (a mail program cut it) reads as none.
 */
export function codeOf(hash: string): string {
  try {
    return decodeURIComponent(hash.replace(/^#/, '')).trim()
  } catch {
    return ''
  }
}
