/**
 * Which group each setting is in, on Admin's Settings (PLAN-V13 T1-9): Money, Claude, AI tasks
 * (PLAN-V31 T1-5), AI helpers (PLAN-V35 Part 5), Runs, Why now, Call prep, Research (PLAN-V29
 * T3-3), Sources (PLAN-V16 T3-6: Property Daily and Arealytics), Call notes, Deals (PLAN-V29
 * T5-5), Strategy meeting (PLAN-V38 T1-3), Reporting targets (PLAN-V30; named Dashboards targets
 * until PLAN-V31 T3-1), Calendar (PLAN-V35 T6-2) and Ops (PLAN-V35 T4-4: how far back a won deal
 * makes a job, and how long a variation waits before it needs someone). A setting the backend
 * adds later and nobody placed yet goes under Runs, so it is never hidden, but for an AI task's
 * own settings (below).
 *
 * Demo (PLAN-V39 choice 10) comes first, and only on the demo site: one switch for each project of
 * the menu, with "Reset now" under them (`settings-demo.tsx`). Live's settings hold none of those
 * switches, so the group never shows there.
 *
 * Call notes (PLAN-V17 T3-7) holds the switches: call notes on, Claude sorts them, and pre-meeting
 * forms on (shown again with Meetings, T3-9). Research holds how long a report opens at once and the
 * research style, which the Research tab and the Assistant share (PLAN-V29 choices 17 and 19; TBC
 * at Al-khair's look), and how many companies My accounts' monthly scan keeps and checks the news
 * of for each person (T4-2). The scan's monthly limit is with the other US$ limits, in Money, and
 * so is Core Signal's monthly tracking's share of the month's credits (PLAN-V30 T2-3), beside the
 * share of the run cap for discovery. Sources holds the newsletters' switch beside the lease
 * list's (PLAN-V34 choices 20 and 23), and their daily limit is in Money too.
 * AI helpers (PLAN-V35 choice 38) holds the five helpers' switches (the weekly report, who to call
 * today, what changed and why, ask your numbers, leads that worked), each beside its cap for one
 * day, the weekly report's three questions and who gets Monday's email. PLAN-V41's seven are here
 * too (choice 29: the week's summary, what we promised, the thank-you email, Plan my day, the
 * weekly report that fills itself in, the team summary and call tips), with how long Plan my day
 * keeps for a call, an email and any other task. All start off. Try again's three numbers (choice
 * 31) ask no AI, so they are with Call notes, beside the days that make a deal quiet.
 * Deals (PLAN-V29 T5-5) holds the deal review's three: on or off, its day cap and how long a review
 * is reused. Reporting targets (PLAN-V30 choice 5) holds the BD and Sales targets, the BD team's
 * name in HubSpot and the forecast's stage weights, each TBC with Levi (L2). A target may be blank:
 * then that number has no target line and no status. Its two switches (PLAN-V31 choice 30) show or
 * hide Sales' value at risk and BD's days to first meeting, each TBC with Levi too.
 * Finance (PLAN-V35 T2-5) holds the claim limit in A$ (a claim over it is flagged "Over the
 * limit") and the Claims report's goal for days to repay, each TBC in the side-by-side week. It
 * also holds Card coding's four (PLAN-V35 T3-5): the export's layout (Xero or MYOB), the working
 * day a month is due on, and the AI suggestions' switch beside their limit for one day, so
 * whoever sets Card coding up finds them in one place (TBC at Al-khair's look: the switch could
 * sit with AI helpers instead). The task's own model and effort are a row of AI tasks.
 *
 * Calendar (PLAN-V35 T6-2, choices 41 and 42) holds what the free times and the booking card
 * start from: when the working day starts and ends (24-hour times like 08:30, in each person's own
 * time zone), the travel time kept around a meeting somewhere else, how long a new meeting is, and
 * whether "Also log in HubSpot" starts ticked. The last group, after Reporting targets (TBC at
 * Al-khair's look: its place).
 *
 * Strategy meeting (PLAN-V38 T1-3, choices 5, 6, 14, 22 and 43), after Deals (TBC at Al-khair's
 * look: its place), holds the Platform admin's part of the tab: the field map (where each of the
 * tab's fields lives: a HubSpot deal field's internal name, or blank to keep it in Contour HQ), the
 * rules' numbers, "Project names in emails", and the ten AI tasks' switches, each beside its cap
 * for one day, all off to start. Choice 6 puts the switches here, with the rest of the tab's (TBC
 * at the look: they could sit with AI helpers instead). The meeting's own settings (its day, time,
 * how often, the week it counts from, the reminder and who also gets the minutes) are the Run
 * tick's, in the tab's Meeting settings, so they never show here (`HIDDEN_SETTINGS`). Each AI
 * task's model, effort, Think first and output limit are its row in AI tasks.
 *
 * AI tasks (PLAN-V31 T1-5, choice 11) holds each AI task's own model, effort, Think first and
 * output limit. Only `ai-tasks.tsx` draws them, as one row a task, so none of them is ever a plain
 * row in another group or under Runs. The Lead Finder's rows own the models and efforts it had
 * before (`model_discover`, `claude_effort_discover`, `model_search`, `model_extract` and
 * `model_why`), so those moved here from Claude and Why now. The shared ones a blank row follows,
 * like the main model, Claude effort and the model for call prep, stay where they were.
 */
import { DEMO_SWITCH } from '@/api/hooks/demo-site'
import type { AITask } from '@/api/types'
import { pluralise } from '@/lib/format'
import { AI_TASKS, effortWords, modelWords } from './ai-task-words'
import { DEMO_GROUP } from './settings-demo-words'

export type GroupId =
  | 'demo'
  | 'money'
  | 'claude'
  | 'ai_tasks'
  | 'ai_helpers'
  | 'runs'
  | 'why'
  | 'prep'
  | 'research'
  | 'sources'
  | 'notes'
  | 'deals'
  | 'strategy_meeting'
  | 'dashboards'
  | 'calendar'
  | 'ops'
  | 'finance'

/**
 * The two entries after the groups in Settings' side list (PLAN-V37 choice 18): the names the mic
 * learned, and the values only the server sets. They sat under the Settings card until then. Each
 * has its own address, like a group (`?group=learned`, `?group=server`).
 */
export const LEARNED_ENTRY = 'learned'
export const SERVER_ENTRY = 'server'
export type EntryId = GroupId | typeof LEARNED_ENTRY | typeof SERVER_ENTRY

/** The side list's name, and the one list that replaces it under 1024px (PLAN-V37 choice 18). */
export const GROUP_LIST = 'Settings groups'
export const GROUP_PICK = 'Settings group'
/** Said after a group's name, for a screen reader, beside the dot of a change not saved yet. */
export const NOT_SAVED = 'changes not saved'

export const LEARNED_TITLE = 'Names the mic learned'
export const LEARNED_PURPOSE =
  'Each is a name the mic misheard, and the company a rep picked for it. The mic tries these first, for the whole team. Remove one that is wrong.'
export const SERVER_PURPOSE = "These change only in the server's own settings, then a restart."

/**
 * The Save row's words, naming each group with a change not saved, so they are clear while another
 * group is open (PLAN-V37 T3-3): "1 change in Runs, saved together.", "3 changes in Money and
 * Runs, saved together.", "4 changes in Money, Runs and Deals, saved together."
 */
export function changesWords(count: number, groups: readonly string[]): string {
  const changes = pluralise(count, 'change')
  if (groups.length === 0) return `${changes}, saved together.`
  const last = groups[groups.length - 1] ?? ''
  const named = groups.length === 1 ? last : `${groups.slice(0, -1).join(', ')} and ${last}`
  return `${changes} in ${named}, saved together.`
}

export function serverEntryWords(count: number): string {
  return `Set on the server (${String(count)})`
}

/**
 * The Demo group (PLAN-V39 choice 10), apart from `GROUPS`: it shows only on the demo site, first
 * in the list, because there it is what an admin comes here to change. Live's settings hold none
 * of its switches, and its list of groups is the same as before.
 */
export const DEMO_ENTRY: { value: GroupId; label: string } = { value: 'demo', label: DEMO_GROUP }

export const GROUPS: { value: GroupId; label: string }[] = [
  { value: 'money', label: 'Money' },
  { value: 'claude', label: 'Claude' },
  { value: 'ai_tasks', label: AI_TASKS },
  { value: 'ai_helpers', label: 'AI helpers' },
  { value: 'runs', label: 'Runs' },
  { value: 'why', label: 'Why now' },
  { value: 'prep', label: 'Call prep' },
  { value: 'research', label: 'Research' },
  { value: 'sources', label: 'Sources' },
  { value: 'notes', label: 'Call notes' },
  { value: 'deals', label: 'Deals' },
  { value: 'strategy_meeting', label: 'Strategy meeting' },
  { value: 'dashboards', label: 'Reporting targets' },
  { value: 'calendar', label: 'Calendar' },
  { value: 'ops', label: 'Ops' },
  { value: 'finance', label: 'Finance' },
]

/**
 * The seven AI helpers of a rep's own week (PLAN-V41 choice 29), as the backend names them
 * (`REP_AI_TASKS` in `core/config.py`). Each has its switch and its cap for one day in the AI
 * helpers group, and its row in AI tasks.
 */
export const REP_AI_TASKS: readonly string[] = [
  'week_summary',
  'promises',
  'thank_you',
  'day_plan',
  'weekly_fill',
  'team_summary',
  'call_tips',
]

/**
 * The Strategy meeting's ten AI tasks (PLAN-V38 choice 43), as the backend names them
 * (`STRATEGY_AI_TASKS` in `core/config.py`). Each has its switch and its cap for one day in the
 * Strategy meeting group, and its row in AI tasks.
 */
export const STRATEGY_AI_TASKS: readonly string[] = [
  'strategy_drafts',
  'strategy_question',
  'strategy_notes',
  'strategy_win_plan',
  'strategy_honest',
  'strategy_news',
  'strategy_list_check',
  'strategy_handover',
  'strategy_head_start',
  'strategy_total',
]

/**
 * The field map (PLAN-V38 choice 5): each of the tab's fields and its setting, which names a
 * HubSpot deal field, or is blank to keep the field in Contour HQ (`STRATEGY_FIELDS` in
 * `core/config.py`). Description and location are read from HubSpot only. The deal's "Strategy
 * meeting" field (choice 8) isn't here: nothing reads it until S2, so Admin doesn't offer it.
 */
const STRATEGY_FIELDS = [
  'status',
  'next_action',
  'cr_rep',
  'group',
  'focus',
  'rating',
  'strategy_date',
  'description',
  'location',
].map((field) => `strategy_meeting_field_${field}`)
const STRATEGY_READ_ONLY_FIELDS: ReadonlySet<string> = new Set([
  'strategy_meeting_field_description',
  'strategy_meeting_field_location',
])

/**
 * The meeting's own settings (PLAN-V38 choice 6, `MEETING_SETTINGS` in `core/config.py`): the
 * Run tick's, in the tab's Meeting settings, never on this page.
 */
export const MEETING_OWN_SETTINGS: readonly string[] = [
  'strategy_meeting_day',
  'strategy_meeting_time',
  'strategy_meeting_every',
  'strategy_meeting_count_from',
  'strategy_meeting_remind',
  'strategy_meeting_minutes_to',
]

/**
 * Each AI task's own four settings (PLAN-V31 T1-5), as the backend's rows name them
 * (`apps/companies/ai_tasks.py`, `apps/lead_finder/ai_tasks.py`). A row the backend adds later is
 * caught by its Think first and output limit keys (`AI_TASK_KEY`), and by the rows themselves once
 * they are read (`aiTaskKeys`).
 */
const AI_TASK_KEYS: readonly string[] = [
  ...[
    'deal_review',
    'prep_web',
    'prep_script',
    'meeting_form',
    'call_notes',
    'assistant',
    'account_news',
    // PLAN-V35 Part 5: the weekly report's draft and the morning's first calls.
    'weekly_report',
    'first_calls',
    // PLAN-V41 choice 29: the seven helpers of a rep's own week (`REP_AI_TASKS`, above).
    ...REP_AI_TASKS,
    // PLAN-V35 T3-3: Finance's code suggestions for a card statement.
    'card_coding',
    // PLAN-V38 choice 43: the Strategy meeting's ten (`STRATEGY_AI_TASKS` in `core/config.py`).
    ...STRATEGY_AI_TASKS,
  ].flatMap((task) => [
    `model_${task}`,
    `effort_${task}`,
    `think_first_${task}`,
    `max_tokens_${task}`,
  ]),
  // The Lead Finder's rows own the models and efforts they had before (PLAN-V21 T1-1, PLAN-V12).
  ...['model_discover', 'claude_effort_discover', 'think_first_discover', 'max_tokens_discover'],
  ...['model_search', 'effort_research', 'think_first_research', 'max_tokens_research'],
  ...['model_extract', 'effort_extract', 'think_first_extract', 'max_tokens_extract'],
  ...['model_why', 'effort_why', 'think_first_why', 'max_tokens_why'],
]

/** Only an AI task's row has a Think first or an output limit of its own. */
const AI_TASK_KEY = /^(?:think_first|max_tokens)_/

/** The settings these rows own: each one's model, effort, Think first and output limit. */
export function aiTaskKeys(tasks: readonly AITask[]): string[] {
  return tasks.flatMap((task) => [
    task.model.setting,
    task.effort.setting,
    task.think_first.setting,
    task.output_limit.setting,
  ])
}

const GROUP_OF: Record<string, GroupId> = {
  ...Object.fromEntries(AI_TASK_KEYS.map((key) => [key, 'ai_tasks'] as const)),
  run_cap_usd: 'money',
  scheduled_run_cap_usd: 'money',
  lead_finder_round_cap_usd: 'money',
  daily_cap_usd: 'money',
  company_cap_usd: 'money',
  live_voice_month_cap_usd: 'money', // PLAN-V28 T1-1: with the other US$ limits
  account_scan_cap_usd: 'money', // PLAN-V29 T4-2: My accounts' monthly scan, every person together
  request_reserve_usd: 'money',
  slice_reserve_usd: 'money',
  discovery_share: 'money',
  coresignal_tracking_share: 'money', // PLAN-V30 T2-3: the tracking's share of Core Signal's month
  newsletters_cap_usd: 'money', // PLAN-V34 choice 23: Claude's read of the headlines, a day
  claude_model: 'claude',
  claude_effort: 'claude',
  claude_effort_research: 'claude', // the blank effort of Research, Answer form and Why now
  claude_people_concurrency: 'claude', // PLAN-V26 T1-1: the three lanes
  claude_runs_concurrency: 'claude',
  claude_jobs_concurrency: 'claude',
  model_deep: 'claude', // PLAN-V27 Part 5: Quick Deep Research's questions
  // PLAN-V29 T3-3: "Research style", for the Research tab and the Assistant, and how many days a
  // report opens at once (`research_reuse_days`, 30, TBC).
  assistant_research_style: 'research',
  research_reuse_days: 'research',
  // PLAN-V29 T4-2: My accounts' scan keeps 50 a person (TBC) and checks the news of 150 (TBC).
  account_picks_per_owner: 'research',
  account_news_per_owner: 'research',
  run_max_companies: 'runs',
  target_companies_default: 'runs', // PLAN-V21 T1-4: the target and the sweeps
  discovery_max_sweeps: 'runs',
  lead_finder_goal_good_leads: 'runs',
  company_max_searches: 'runs',
  searches_per_request: 'runs',
  fetches_per_request: 'runs',
  slice_max_searches: 'runs',
  run_company_concurrency: 'runs',
  run_discover_concurrency: 'runs',
  max_concurrent_runs: 'runs',
  memory_fresh_days: 'runs',
  match_fuzzy_min: 'runs',
  match_profile_min: 'runs',
  hubspot_quiet_months: 'runs', // PLAN-V27 choice 3; 0 since PLAN-V36: no HubSpot company is new
  why_now_enabled: 'why',
  prep_enabled: 'prep',
  prep_cap_usd: 'prep',
  prep_max_searches: 'prep',
  prep_reuse_days: 'prep',
  model_prep: 'prep',
  search_ahead_cap_usd: 'prep',
  // PLAN-V16: the property tools. The switches and the paces; the two "to Claude" approvals and
  // Arealytics' switch are env-only, so they show here read-only.
  property_daily_enabled: 'sources',
  arealytics_enabled: 'sources',
  source_pages_per_day: 'sources',
  source_pages_per_run: 'sources',
  property_lookup_days: 'sources',
  property_daily_to_claude_ok: 'sources',
  arealytics_to_claude_ok: 'sources',
  tool_feeds_find_companies: 'sources', // PLAN-V27 choice 8: the tools' items as companies found
  lease_list_finds_companies: 'sources', // PLAN-V34 choice 20: the lease list's own switch
  newsletters_find_companies: 'sources', // PLAN-V34 choice 23: the newsletters' growth companies
  call_notes_enabled: 'notes',
  call_notes_ai_enabled: 'notes',
  meeting_forms_enabled: 'notes',
  voice_tool: 'notes', // PLAN-V18: which voice to text tool the mic uses
  today_quiet_days: 'notes', // PLAN-V22 T2-2: the days without contact that make a deal quiet on Today
  // PLAN-V41 choice 31: Try again, a tab of Call logs. No AI.
  try_again_days: 'notes',
  try_again_most: 'notes',
  try_again_gap_hours: 'notes',
  name_hints_max: 'notes', // PLAN-V23 T2-4: the most names the mic listens for (T1-1)
  notify_owner_calls: 'notes', // PLAN-V23 T2-4: the owner's FYI task for someone else's call (T2-2)
  // PLAN-V29 T5-3: the deal review on the Deals tab. Off by default, and reuse (A2). Its day cap
  // is under Money, with every other US$ cap (M1's review).
  deal_review_enabled: 'deals',
  deal_review_cap_usd: 'money',
  deal_review_reuse_days: 'deals',
  deal_reviews_ahead_cap_usd: 'money', // PLAN-V31 T1-4: the morning deal reviews' own cap
  deal_reviews_ahead_at_once: 'deals',
  // PLAN-V35 choice 38: the AI helpers. Each one's switch sits with its cap for one day (0 asks
  // Claude nothing), then the weekly report's three questions and who gets Monday's email. Their
  // caps are here and not in Money, so a helper's two settings read together (TBC).
  ai_weekly_report_enabled: 'ai_helpers',
  ai_weekly_report_cap_usd: 'ai_helpers',
  ai_first_calls_enabled: 'ai_helpers',
  ai_first_calls_cap_usd: 'ai_helpers',
  ai_what_changed_enabled: 'ai_helpers',
  ai_what_changed_cap_usd: 'ai_helpers',
  ai_ask_numbers_enabled: 'ai_helpers',
  ai_ask_numbers_cap_usd: 'ai_helpers',
  ai_leads_worked_enabled: 'ai_helpers',
  ai_leads_worked_cap_usd: 'ai_helpers',
  // PLAN-V41 choices 29 and 37: the seven of a rep's own week, and how long Plan my day keeps for
  // each kind of task.
  ...Object.fromEntries(
    [
      ...REP_AI_TASKS.flatMap((task) => [`ai_${task}_enabled`, `ai_${task}_cap_usd`]),
      'plan_call_minutes',
      'plan_email_minutes',
      'plan_task_minutes',
    ].map((key) => [key, 'ai_helpers'] as const),
  ),
  weekly_report_question_wins: 'ai_helpers',
  weekly_report_question_help: 'ai_helpers',
  weekly_report_question_focus: 'ai_helpers',
  weekly_report_to: 'ai_helpers',
  // PLAN-V30 choice 5: Reporting's targets, each TBC with Levi (L2). The BD team's name is the
  // first text setting: a normal text box.
  bd_team_name: 'dashboards',
  bd_target_first_meetings: 'dashboards',
  bd_target_calls: 'dashboards',
  bd_target_call_to_meeting_pct: 'dashboards',
  sales_target_quarter_aud: 'dashboards',
  sales_target_cover: 'dashboards',
  sales_target_win_rate_pct: 'dashboards',
  sales_weight_early_pct: 'dashboards',
  sales_weight_proposal_pct: 'dashboards',
  sales_weight_negotiation_pct: 'dashboards',
  // PLAN-V31 choice 30: the two new numbers, each on to start and TBC with Levi (L2).
  sales_show_value_at_risk: 'dashboards',
  bd_show_days_to_first_meeting: 'dashboards',
  // PLAN-V35 T6-2 (choices 41 and 42): what the free times and the booking card start from. The
  // two times of day are text settings, 24-hour times like 08:30.
  calendar_day_start: 'calendar',
  calendar_day_end: 'calendar',
  calendar_travel_minutes: 'calendar',
  calendar_meeting_minutes: 'calendar',
  calendar_log_to_hubspot: 'calendar',
  // PLAN-V35 T4-4: Ops' two numbers.
  ops_won_deal_days: 'ops',
  ops_variation_waiting_days: 'ops',
  // Finance (PLAN-V35 T2-5): the claim limit a claim is flagged over, and Claims' days-to-repay goal.
  claim_limit_aud: 'finance',
  claims_days_to_repay_target: 'finance',
  // Card coding (PLAN-V35 T3-5): the export, the due day, and the AI suggestions with their limit.
  card_export_format: 'finance',
  card_export_working_day: 'finance',
  ai_card_coding_enabled: 'finance',
  ai_card_coding_cap_usd: 'finance',
  // The Strategy meeting (PLAN-V38 T1-3): the field map, the rules' numbers, "Project names in
  // emails", then each AI task's switch beside its cap for one day. The meeting's own are placed
  // here too, so they land in the group if they ever show (`HIDDEN_SETTINGS`).
  ...Object.fromEntries(
    [
      ...STRATEGY_FIELDS,
      'strategy_meeting_min_value_aud',
      'strategy_meeting_first_cards',
      'strategy_meeting_quiet_weeks',
      'strategy_meeting_moved_times',
      'strategy_meeting_project_names_in_emails',
      ...STRATEGY_AI_TASKS.flatMap((task) => [`ai_${task}_enabled`, `ai_${task}_cap_usd`]),
      ...MEETING_OWN_SETTINGS,
    ].map((key) => [key, 'strategy_meeting'] as const),
  ),
}

/**
 * A choice's words, where its value would mean nothing to a person (PLAN-V18 T3-5: the voice tool).
 * A Claude model and an effort read as words (PLAN-V31 T1-5), as they do in the AI tasks: "Claude
 * Sonnet 5.5", "Extra high". Any other choice shows as it is.
 */
const CHOICE_WORDS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  voice_tool: {
    // PLAN-V24 choice 27: the model runs on each device, phone or laptop.
    browser_model: 'A free model on the device: the voice never leaves the device',
    browser_service: "The browser's speech service: the voice goes to Google or Microsoft",
    typing: 'Typing only: no mic button',
  },
  // PLAN-V27 Part 5: how the Assistant researches a new company.
  assistant_research_style: {
    standard: 'Standard: the four searches a run uses',
    deep: 'Deep: a short loop of questions (a test)',
  },
  // PLAN-V35 T3-5: the layout Card coding's export offers first.
  card_export_format: { xero: 'Xero', myob: 'MYOB' },
}

/**
 * What a blank value means, where "Not set" would say too little: a field of the Strategy
 * meeting's field map left blank is kept in Contour HQ, and a read-only one shows nothing (PLAN-V38
 * choice 5). Null for every other setting.
 */
export function blankWordsOf(key: string): string | null {
  if (STRATEGY_READ_ONLY_FIELDS.has(key)) return 'Not shown'
  if (STRATEGY_FIELDS.includes(key)) return 'Kept in Contour HQ'
  return null
}

export function choiceWords(key: string, choice: string): string {
  const own = CHOICE_WORDS[key]?.[choice]
  if (own !== undefined) return own
  return key.includes('effort') ? effortWords(choice) : modelWords(choice)
}

/**
 * A switch's words, where Yes and No would read oddly: most switches are named as a statement
 * ("HubSpot names may go to Claude": No), but one named as a thing reads On or Off (PLAN-V30 T2-5:
 * "Core Signal's change alerts": Off). So do the Strategy meeting's, as their own words say
 * (PLAN-V38: "AI: News that matters": Off, "Project names in emails": On).
 */
const SWITCH_WORDS: Readonly<Record<string, readonly [on: string, off: string]>> = {
  coresignal_alerts_enabled: ['On', 'Off'],
  strategy_meeting_project_names_in_emails: ['On', 'Off'],
  ...Object.fromEntries(
    STRATEGY_AI_TASKS.map((task) => [`ai_${task}_enabled`, ['On', 'Off'] as const] as const),
  ),
}

export function switchWords(key: string, on: boolean): string {
  const [yes, no] = SWITCH_WORDS[key] ?? ['Yes', 'No']
  return on ? yes : no
}

export function groupOf(key: string): GroupId {
  // The demo site's switches, one for each project (PLAN-V39 choice 10): `demo_show_ops`.
  if (key.startsWith(DEMO_SWITCH)) return 'demo'
  return GROUP_OF[key] ?? (AI_TASK_KEY.test(key) ? 'ai_tasks' : 'runs')
}

/**
 * Settings the page doesn't show. Each is still placed in a group above, so it lands there if it
 * ever shows. `meeting_forms_enabled` was here through PLAN-V17 Stage A, and shows again with
 * Meetings (T3-9). The Strategy meeting's own six are here since PLAN-V38 T1-3: whoever runs the
 * meeting changes them in the tab's Meeting settings (choice 6), not the Platform admin here.
 */
export const HIDDEN_SETTINGS: ReadonlySet<string> = new Set<string>(MEETING_OWN_SETTINGS)

export function isShown(key: string): boolean {
  return !HIDDEN_SETTINGS.has(key)
}

/** The first sentence of a description: the one line a row shows until "Show the details". */
export function firstSentence(text: string): string {
  const match = /^.*?[.!?](?=\s|$)/.exec(text.trim())
  return match ? match[0] : text.trim()
}
