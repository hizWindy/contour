/**
 * The mic's code, for Talk (PLAN-V38 choice 24: "V starts Talk, the app's voice key"). It is Log
 * call's and the Assistant's own mic (`apps/companies/call-notes/mic/`): the same clean sound, the
 * same voice tool, the same name fix and the same words for each problem. It loads late, the first
 * time Talk is pressed or rested on, so the meeting screen opens without it.
 */
export { MicSession } from '@/apps/companies/call-notes/mic/session'
export { problemWords } from '@/apps/companies/call-notes/mic/words'
