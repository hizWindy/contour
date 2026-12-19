/**
 * The script column's header (PLAN-V14 T2-2 and T2-4): the title, a status line beside it, and
 * "Research again" at the top right, where people look for it. The modal draws it above
 * `<SalesScript>`, inside the section it names.
 *
 * - **Research again** makes a new web check and a new script in one request (`refresh`). Its
 *   hint says what it does and what it costs (`prep_cap_usd`). No confirm box: it costs at most
 *   US$0.25 (**TBC** with Al-khair).
 * - **It is always there.** Call prep off: greyed out, and the hint says an admin can switch it
 *   on. Names off: it still writes a new script, with no web check. After a failure, "Try again".
 * - **While it runs,** the shared "AI is working" piece (PLAN-V31 T2-3): "Researching Northwind",
 *   its steps from the server's `stage`, the news it reads, the usual time, that you can leave,
 *   and how many are ahead at Claude (PLAN-V26 T1-2). With names off there is no web check, so
 *   its step isn't shown.
 * - **On a phone** the button is full width under the title.
 * - **Claude's script carries the AI-made mark** (PLAN-V31 T2-5): "Written by AI. Check it before
 *   you send it.", and "Edited by you" once the person changed a line of it (`scriptEdited`).
 * - **Written before the research report** (PLAN-V29 T3-4): a prep older than the company's fresh
 *   research report says so, as the tone hint does, and Research again writes one with it. It is
 *   never made again by itself (TBC with Al-khair: reuse the older one for free, or not).
 */
import { RefreshCw } from 'lucide-react'
import { useId } from 'react'
import type { ToneKey } from '@/api/hooks/script'
import { useAiWorkFollows } from '@/api/hooks/ai-work'
import { useIsDemo } from '@/api/hooks/demo'
import type { PrepOut, StyleUsed } from '@/api/types'
import { AiMadeMark, AiWorking, aiTask, readingNow } from '@/components/ai-working'
import { Button } from '@/components/ui/button'
import { formatRelative, formatTime } from '@/lib/format'
import { formatMoney } from '@/lib/money'
import type { CallGuide } from './playbook'
import { copyWords, toneHint } from './style-words'
import { beforeReportWords, noWebCheck, PREP_OFF } from './words'

/** The id of the title, for the section's `aria-labelledby`. */
export const SCRIPT_TITLE_ID = 'sales-script'

/** The server's `stage` while the web is checked: the step that names off leaves out. */
const WEB_STAGE = 1

/**
 * Call prep's steps and how many are done, as the server counts them (`stage`): 1 while the web is
 * checked, 2 while the script is written without the web, 3 once it is written. With names off
 * there is no web check, so its step goes, and the stage counts past it.
 */
function prepSteps(company: string, namesOk: boolean, stage: number) {
  const task = aiTask('call_prep', company)
  if (namesOk) return { ...task, stage }
  return {
    ...task,
    steps: task.steps.filter((_, index) => index !== WEB_STAGE),
    stage: stage > WEB_STAGE ? stage - 1 : stage,
  }
}

function styleWords(style: StyleUsed | undefined): string {
  if (!style) return ''
  const team = style.team_notes > 0
  if (team && style.mine) return ' Written with the team style and yours.'
  if (team) return ' Written with the team style.'
  if (style.mine) return ' Written with your style.'
  return ''
}

/** "Made 2 days ago by Tom. Written with the team style." */
function madeWords(prep: PrepOut, now: Date = new Date()): string {
  const style = styleWords(prep.style_used)
  if (prep.trigger === 'search_ahead') {
    return `Searched ahead at ${formatTime(prep.created_at)}.${style}`
  }
  // After a week, formatRelative gives a date: "Made on 3 Oct 2026".
  const when = formatRelative(prep.created_at, now)
  const at = /\d$/.test(when) ? `on ${when}` : when
  return `Made ${at}${prep.made_by ? ` by ${prep.made_by}` : ''}.${style}`
}

export interface ScriptHeaderProps {
  madeFrom: CallGuide['madeFrom']
  /** The person changed a line of Claude's script: its mark says "Edited by you". */
  edited?: boolean
  /** The company's name, for "Researching Northwind". */
  company: string
  /** Call prep's prep for this call, once there is one. */
  prep: PrepOut | undefined
  /** Call prep is switched on, or null before the facts say. */
  enabled: boolean | null
  /** HubSpot names may go to Claude, so there is a web check. */
  namesOk: boolean
  /** The most one prep may cost (`prep_cap_usd`), or null before the facts say. */
  capUsd: string | null
  /** Call prep is checking now: the first prep, or a Research again. */
  running: boolean
  /**
   * How many of call prep's steps are done, as the server's `stage` counts them, while it runs. 0
   * while a Research again is on its way, as the prep on screen is the last one.
   */
  stage: number
  /** The last try failed: the request was refused, or the prep failed. */
  failed: boolean
  /** The tone my scripts use now (PLAN-V15), or null before the style loads. */
  toneNow?: ToneKey | null
  /** When the last HubSpot sync finished (`copy_at`), or null when not known. */
  copyAt?: string | null
  /**
   * The prep was written before the company's fresh research report (`facts.report_id` set, the
   * prep's `report_used` false): a line says so. Only people with the Research tick get either.
   */
  beforeReport?: boolean
  /** False for Viewer / accounts without Companies Call prep write access. Defaults to true. */
  canResearch?: boolean
  onResearch: () => void
}

function hintWords(
  { enabled, namesOk, capUsd, running }: ScriptHeaderProps,
  demo: boolean,
): string {
  // "Words for when things go wrong" (PLAN-V18, call prep): what happened, what still works, and
  // the one thing to do.
  if (enabled === false) return PREP_OFF
  if (running) return 'Call prep is checking the web and writing a new script.'
  const cost = capUsd === null ? '' : ` Costs up to ${formatMoney(capUsd)}.`
  if (!namesOk) return `${noWebCheck(demo).full}${cost}`
  return `New news, a new "still there?" check and a new script.${cost}`
}

function statusWords({ madeFrom, prep, running }: ScriptHeaderProps): string {
  if (madeFrom === 'claude' && prep) return madeWords(prep)
  if (running) return 'Written from our HubSpot copy until the new one is ready.'
  return 'Written from our HubSpot copy.'
}

export function ScriptHeader(props: ScriptHeaderProps) {
  const { enabled, running, stage, failed, canResearch = true, onResearch } = props
  const hint = useId()
  const demo = useIsDemo()
  // "We'll tell you when it's done" only when the top bar follows it: the person's own prep.
  const followed = useAiWorkFollows('call_prep', running ? props.prep?.id : null)
  const work = prepSteps(props.company, props.namesOk, stage)
  const tone = props.madeFrom === 'claude' ? toneHint(props.prep?.tone_used, props.toneNow) : null
  const copy = copyWords(props.copyAt)
  const before =
    props.madeFrom === 'claude' && props.beforeReport === true
      ? beforeReportWords(canResearch && enabled === true)
      : null
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1">
          <h3 id={SCRIPT_TITLE_ID} className="text-body font-semibold text-foreground">
            Sales script
          </h3>
          <p role="status" className="text-caption text-muted-foreground">
            {statusWords(props)}
          </p>
          {props.madeFrom === 'claude' ? (
            <AiMadeMark edited={props.edited} className="basis-full" />
          ) : null}
          {copy ? <p className="basis-full text-caption text-foreground">{copy}</p> : null}
          {tone ? <p className="basis-full text-caption text-foreground">{tone}</p> : null}
          {before ? <p className="basis-full text-caption text-foreground">{before}</p> : null}
        </div>
        {canResearch ? (
          <div className="flex shrink-0 flex-col gap-1 sm:w-64 sm:items-end">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="max-sm:w-full"
              disabled={enabled !== true || running}
              aria-describedby={hint}
              onClick={onResearch}
            >
              <RefreshCw aria-hidden="true" />
              {running ? 'Researching…' : failed ? 'Try again' : 'Research again'}
            </Button>
            <p id={hint} className="text-caption text-muted-foreground">
              {hintWords(props, demo)}
            </p>
          </div>
        ) : null}
      </div>
      {running ? (
        <AiWorking
          {...work}
          state="working"
          now={readingNow(props.prep?.stage_count)}
          usualSeconds={props.prep?.usual_seconds}
          ahead={props.prep?.waiting_ahead}
          canLeave={followed}
        />
      ) : null}
    </div>
  )
}
