/**
 * A minutes email's plain text, read back into its parts for the preview (`preview.tsx`). The
 * server writes it as pieces split by a blank line (`core/email/frame.py`): the title, "Hi Jo,",
 * the lead, a heading, "- " lists and the button, as its label over the link.
 */
export type EmailBlock =
  | { kind: 'title' | 'heading' | 'paragraph'; text: string }
  | { kind: 'bullets'; items: string[] }
  | { kind: 'link'; label: string }

/**
 * The email's plain text, read back into its parts: its pieces are split by a blank line; the
 * first is the title, a piece of "- " lines is a list, a short line that doesn't end a sentence is
 * a heading, and the button is its label over the link (the link isn't shown: it is the page
 * itself).
 */
export function emailBlocks(text: string): EmailBlock[] {
  return text
    .split(/\n\s*\n/)
    .map((piece) => piece.trim())
    .filter((piece) => piece !== '')
    .map((piece, index): EmailBlock => {
      const lines = piece.split('\n').map((line) => line.trim())
      if (index === 0) return { kind: 'title', text: piece }
      if (lines.every((line) => line.startsWith('- '))) {
        return { kind: 'bullets', items: lines.map((line) => line.slice(2)) }
      }
      if (lines.length === 2 && lines[0]?.endsWith(':') && /^https?:\/\//.test(lines[1] ?? '')) {
        return { kind: 'link', label: (lines[0] ?? '').slice(0, -1) }
      }
      if (lines.length === 1 && !/[.,:;!?]$/.test(piece)) return { kind: 'heading', text: piece }
      return { kind: 'paragraph', text: piece }
    })
}
