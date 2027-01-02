/**
 * Short names for the types the pages use most. They all come from `schema.d.ts`, which
 * `npm run types` generates from `openapi.json`. Nothing here is written by hand, so a change in
 * the backend contract shows up as a type error here and in the pages.
 */
import type { components, operations, paths } from './schema'

export type { components, operations, paths }
export type Schemas = components['schemas']

// Runs
export type Run = Schemas['RunOut']
export type RunStatus = Run['status']
export type RunCaps = Schemas['RunCaps']
export type RunCounts = Schemas['RunCounts']
export type RunCreate = Schemas['RunCreate']
export type RunEstimate = Schemas['RunEstimate']
export type RunSourceId = NonNullable<Schemas['LeadFinderRunParams']['sources']>[number]
export type RunPage = Schemas['RunPage']
export type RunSummary = Schemas['RunSummary']
export type EventLog = Schemas['EventLog']

/** The events of a run. `type` tells them apart, and `data` is typed by `type`. */
export type RunEvent = Schemas['RunEvent']
export type RunEventType = RunEvent['type']
export type RunEventOf<T extends RunEventType> = Extract<RunEvent, { type: T }>

// Problems
export type ProblemDetails = Schemas['ProblemDetails']
export type FieldError = Schemas['FieldError']

// Leads
export type LeadRow = Schemas['LeadRow']
export type LeadDetail = Schemas['LeadDetail']
export type LeadPage = Schemas['LeadPage']
export type LeadFacets = Schemas['LeadFacets']
export type LeadPatch = Schemas['LeadPatch']
/**
 * How the leads that match a list's filters are marked (PLAN-V29 T1-4): Would call, Wouldn't call
 * with each reason, and not marked. `GET /leads/marks`.
 */
export type LeadMarkCounts = Schemas['LeadMarkCounts']
export type MarkReasonCount = Schemas['MarkReasonCount']
/** Why a person wouldn't call a lead: one word of the list (PLAN-V29 T1-4). */
export type UsefulReason = MarkReasonCount['reason']
/** Settles a possible HubSpot match: the same company as one candidate, or new (PLAN-V27 T1-3). */
export type HubSpotPick = Schemas['HubSpotPick']
export type MapPoint = Schemas['MapPoint']
export type MapOut = Schemas['MapOut']
export type LeadResult = LeadRow['result']
export type LeadStatus = LeadRow['status']
export type HubSpotStatus = LeadRow['hubspot_status']
/** Where the company came from: the HubSpot watchlist, found on the web, or typed by a person. */
export type LeadOrigin = LeadRow['origin']
/** One person on the lead card's Who to call (PLAN-V34 T5-2). Never an email or a phone. */
export type PersonRow = Schemas['PersonRow']
/** Core Signal's details for a lead's company, from the same read as its growth (PLAN-V34 T5-1). */
export type CompanyDetails = Schemas['CompanyDetails']
// Get email, Get phone and Save to HubSpot on the lead card (PLAN-V34 T5-3 to T5-5)
export type ContactsOffer = Schemas['ContactsOffer']
export type ContactPrice = Schemas['ContactPrice']
export type EmailOut = Schemas['EmailOut']
export type PhoneLookupOut = Schemas['PhoneLookupOut']
/** A phone's lookup: looking_up ("Looking up…"), found, none or failed. */
export type PhoneState = PhoneLookupOut['status']
export type ContactSaveOut = Schemas['ContactSaveOut']

// Lead Finder
export type RunOptions = Schemas['RunOptions']
export type CityOption = Schemas['CityOption']
export type CityGroup = CityOption['group']
/** One of Levi's top industries a discovery run may search, with the roles it hires (PLAN-V29). */
export type IndustryOption = Schemas['IndustryOption']
export type LeadFinderRules = Schemas['LeadFinderRules']
export type SignStrength = Schemas['Sign']['strength']
export type Tier = NonNullable<LeadRow['tier']>
export type Confidence = NonNullable<LeadRow['confidence']>
export type Exclusion = Schemas['Excluded']
// The lead card's new parts (PLAN-V16 contract parts 1 and 3)
/** A property tool: checked for each company, and switched on Admin's Sources tab. */
export type PropertySource = keyof Schemas['SourceChecks']
/** Where a property record came from: a tool, or a newsletter's headline (PLAN-V34 T3-3). */
export type RecordSource = Schemas['PropertyRecord']['source']
export type SourceStatus = Schemas['SourceChecks']['property_daily']
export type PropertyRecord = Schemas['PropertyRecord']
export type RecordKind = Schemas['PropertyRecord']['kind']
export type Office = Schemas['Office']
export type ChangeKind = Schemas['WhatChanged']['kind']
export type FilterState = Schemas['FilterResult']['state']
export type DampenerStrength = NonNullable<Schemas['Dampener']['strength']>
// Sources for Admin (PLAN-V16 contract part 4)
export type ToolOut = Schemas['ToolOut']
export type ToolList = Schemas['ToolList']

// Settings, searches, memory, HubSpot, tests
export type SettingsOut = Schemas['SettingsOut']
export type SettingField = Schemas['SettingField']
export type SettingValue = Schemas['SettingValue']
export type RunEmailTestOut = Schemas['RunEmailTestOut']
/** Admin's AI tasks (PLAN-V31 T1-5): one row for each kind of request to Claude. */
export type AITasks = Schemas['AITasksOut']
export type AITask = Schemas['AITaskOut']
export type SearchPage = Schemas['SearchPage']
export type SearchOut = Schemas['SearchOut']
/** One run's requests, summed by step on the server (PLAN-V36 T3-3). */
export type RunSearchTotals = Schemas['RunSearchTotals']
export type StepTotal = Schemas['StepTotalOut']
export type MemoryHit = Schemas['MemoryHitOut']
export type HubSpotSummary = Schemas['HubSpotSummary']
/** The HubSpot connection (GET /hubspot/status). Not the lead's HubSpotStatus above. */
export type HubSpotConnection = Schemas['HubSpotStatus']
export type HubSpotScope = Schemas['ScopeOut']
export type HubSpotProject = Schemas['ProjectReadiness']
export type HubSpotSync = Schemas['SyncOut']
export type HubSpotWrite = Schemas['WriteOut']
export type HubSpotWritePlan = Schemas['WritePlan']
export type HubSpotFieldChange = Schemas['FieldChange']
export type HubSpotStep = Schemas['StepResult']
/** Many leads to HubSpot at once (PLAN-V27 T3-1, T3-2): the batch preview and the send's results. */
export type HubSpotBatchPreview = Schemas['BatchPreview']
export type HubSpotBatchPreviewItem = Schemas['BatchPreviewItem']
export type HubSpotBatchPair = Schemas['BatchSendPair']
export type HubSpotBatchSent = Schemas['BatchSendOut']
export type HubSpotBatchSentItem = Schemas['BatchSendItem']
export type ImportResult = Schemas['ImportResult']
export type WatchlistOut = Schemas['WatchlistOut']
export type TestPage = Schemas['TestPage']
export type TestReport = Schemas['TestReport']

// Schedules
export type Schedule = Schemas['ScheduleOut']
export type ScheduleEstimate = Schemas['ScheduleEstimate']
export type ScheduleEdit = Schemas['ScheduleEdit']
export type RunNow = Schemas['RunNow']
export type LeadFinderRound = Schemas['RoundOut']
export type LeadFinderRoundIn = Schemas['RoundIn']
export type RoundCity = Schemas['RoundCityOut']

// Health (PLAN-V13 T1-2)
export type HealthDetails = Schemas['HealthDetails']
export type SystemCheck = Schemas['SystemCheckOut']
export type HealthState = SystemCheck['state']
export type EndpointTraffic = Schemas['EndpointTrafficOut']
export type ApiTraffic = Schemas['ApiTrafficOut']

// Core Signal (PLAN-V30): the Growth part every screen shows, and the month's use for Admin.
export type GrowthPart = Schemas['GrowthPart']
export type GrowthSummary = Schemas['GrowthSummary']
export type GrowthFacts = Schemas['GrowthFacts']
export type MonthCount = Schemas['MonthCount']
export type CoreSignalUsage = Schemas['CoreSignalUsage']
export type CoreSignalMonth = Schemas['MonthUse']
export type CoreSignalPurpose = Schemas['PurposeUse']['purpose']

// Companies (PLAN-V10)
export type CompanyRow = Schemas['CompanyRow']
export type CompanyPage = Schemas['CompanyPage']
export type CompanyFacets = Schemas['CompanyFacets']
export type CompanyDetail = Schemas['CompanyDetail']
export type CompanyOffice = Schemas['CompanyOffice']
export type CompanyDeal = Schemas['CompanyDeal']
export type CompanyNote = Schemas['CompanyNote']
export type CompanySign = Schemas['CompanySign']
export type CompanyPerson = Schemas['CompanyPerson']
export type CompanyCall = Schemas['CompanyCall']
export type CompanyLead = Schemas['CompanyLead']
export type CompanySearch = Schemas['CompanySearch']
export type CompanyHit = Schemas['CompanyHit']
export type PersonHit = Schemas['PersonHit']
export type DealState = CompanyRow['deal']
export type PrepFacts = Schemas['PrepFacts']
export type PrepFact = Schemas['PrepFact']
export type PrepSource = Schemas['PrepSource']
export type PrepOut = Schemas['PrepOut']
export type PrepScript = Schemas['PrepScript']
export type ScriptLine = Schemas['ScriptLine']
export type PrepChip = Schemas['PrepChip']
export type PrepAsk = Schemas['PrepAsk']
// Script edits and style notes (PLAN-V14 T1-3).
export type NewsLine = Schemas['NewsLine']
export type StyleUsed = Schemas['StyleUsed']
export type ScriptEditIn = Schemas['ScriptEditIn']
export type ScriptEditOut = Schemas['ScriptEditOut']
export type ScriptStyleOut = Schemas['ScriptStyleOut']
export type StyleNoteOut = Schemas['StyleNoteOut']
export type StyleNoteStatus = StyleNoteOut['status']

/** The query string of an operation, by its operationId. */
export type QueryOf<Name extends keyof operations> = operations[Name]['parameters']['query']

// Call notes, meetings and the pre-read (PLAN-V17). Track 3 typed them by hand until the
// tracks met; the names stay, so the pages didn't change.
export type CallNoteSource = CallNoteOut['source']
export type CallNoteStatus = CallNoteOut['status']
export type CallNoteState = NonNullable<CallNoteQuery['state']>
/** History's "how it went" filter: one of the outcomes, or `none` for a call with none (PLAN-V18). */
export type CallNoteOutcomeFilter = NonNullable<CallNoteQuery['outcome']>
export type TaskKind = Schemas['CallNoteTask']['kind']
export type NoteField = Schemas['NoteFieldOption']
export type CallNoteOptions = Schemas['CallNoteOptions']
/** Which voice to text tool the mic uses (PLAN-V18, the contract part 4). */
export type VoiceToolKind = CallNoteOptions['voice_tool']
export type CallNoteIn = Schemas['CallNoteIn']
export type CallNotePerson = Schemas['PrepPerson']
export type CallNoteChange = Schemas['CallNoteChange']
export type CallNoteTask = Schemas['CallNoteTask']
export type CallNoteStep = Schemas['CallNoteStep']
export type CallNoteOut = Schemas['CallNoteOut']
export type CallNotePage = Schemas['CallNotePage']
export type CallNoteChangeIn = Schemas['CallNoteChangeIn']
export type CallNoteTaskIn = Schemas['CallNoteTaskIn']
export type CallNotePatch = Schemas['CallNotePatch']
export type CallNoteIds = Schemas['CallNoteIds']
export type CallNoteSkipped = Schemas['CallNoteSkipped']
export type CallNotePreview = Schemas['CallNotePreview']
export type CallNoteConfirm = Schemas['CallNoteConfirm']
export type CallNoteResolve = Schemas['CallNoteResolve']
export type CallNoteSummary = Schemas['CallNoteSummary']
export type MyLastNote = Schemas['MyLastNote']
export type MeetingWhere = Schemas['FormMeeting']['where']
export type Meeting = Schemas['Meeting']
export type MeetingGroup = NonNullable<MeetingItem['group']>
export type MeetingFormStatus = MeetingFormOut['status']
export type MeetingFormState = Schemas['MeetingFormState']
export type MeetingItem = Schemas['MeetingItem']
export type MeetingsState = MeetingPage['meetings_state']
export type MeetingWhen = NonNullable<MeetingQuery['when']>
/** Whose meetings a list shows: everyone's (the default), the rep's own, or their team's (PLAN-V18). */
export type MeetingWho = NonNullable<MeetingQuery['who']>
export type MeetingQuery = NonNullable<operations['list_meetings']['parameters']['query']>
export type MeetingPage = Schemas['MeetingPage']
/** A person who owns a meeting in the list's window, for the Owner filter (Improvements 1, #5). */
export type MeetingOwner = Schemas['MeetingOwner']
/** Where "My team" stands for the rep. `none_in_hubspot`: HubSpot has no teams, so it is hidden. */
export type TeamState = MeetingPage['team_state']
/** What a press of Sync on Meetings answers (PLAN-V18 T1-5). */
export type MeetingsSyncOut = Schemas['MeetingsSyncOut']
export type FormMeeting = Schemas['FormMeeting']
export type FormFact = Schemas['FormFact']
export type SummaryBy = FormSummary['by']
export type FormSummary = Schemas['FormSummary']
export type FormSummaries = Schemas['FormSummaries']
export type FormRecipient = Schemas['FormRecipient']
export type TaskSendState = FormRecipient['task']
export type TeamMember = Schemas['TeamMember']
export type HubSpotCopy = Schemas['HubSpotCopy']
export type MeetingFormOut = Schemas['MeetingFormOut']
export type MeetingDetail = Schemas['MeetingDetail']
export type MeetingFormStart = Schemas['MeetingFormStart']
export type FormSummariesPatch = Schemas['FormSummariesPatch']
export type MeetingFormPatch = Schemas['MeetingFormPatch']
export type FormPreviewIn = Schemas['FormPreviewIn']
export type FormPerson = Schemas['FormPerson']
export type FormEmailPreview = Schemas['FormEmailPreview']
export type FormSendIn = Schemas['FormSendIn']
export type MeetingSummary = Schemas['MeetingSummary']
export type MeetingTranscriptIn = Schemas['MeetingTranscriptIn']
export type HubSpotOwnerLink = Schemas['HubSpotOwnerLink']
export type HubSpotOwnerOption = Schemas['HubSpotOwnerChoice']
export type HubSpotOwnerList = Schemas['HubSpotOwnerList']
export type HubSpotOwnerIn = Schemas['HubSpotOwnerIn']
export type CallNoteQuery = NonNullable<operations['list_call_notes']['parameters']['query']>

// The Assistant (PLAN-V22): the command step (T1-1, the contract part 1)
export type AssistantCommand = Schemas['AssistantCommand']
export type AssistantCommandIn = Schemas['AssistantCommandIn']
export type AssistantOnPage = Schemas['AssistantOnPage']
export type AssistantOpen = Schemas['AssistantOpen']
// PLAN-V25 T5-1: the conversation's last turn, sent with the next command
export type AssistantLastTurn = Schemas['AssistantLastTurn']
export type CommandSource = AssistantCommandIn['source']

// The review card (PLAN-V22 T3-3): what it shows, and what it sends (the contract parts 1, 3, 4)
export type AssistantCardIn = Schemas['AssistantCardIn']
export type AssistantChange = Schemas['AssistantChange']
export type AssistantRecipient = Schemas['AssistantRecipient']
export type AssistantTask = Schemas['AssistantTask']
export type AssistantMeetingHit = Schemas['AssistantMeetingHit']
/** PLAN-V29 T5-6: `open_deal`, the deal a command means, or the choices. */
export type AssistantDeal = Schemas['AssistantDeal']
export type AssistantDealHit = Schemas['AssistantDealHit']
// PLAN-V25 T1-1 and T2-1: a company or a person to pick, with its reason (and its detail)
export type AssistantChoice = Schemas['AssistantChoice']
export type AssistantPersonHit = Schemas['AssistantPersonHit']
export type AssistantTaskIn = Schemas['AssistantTaskIn']
export type AssistantEmailIn = Schemas['AssistantEmailIn']
export type TeamEmail = Schemas['TeamEmail']

// PLAN-V27 T4-2: research in the Assistant. What we know of a company, free, and a research
// started. Its `said` is the rep's words as heard: the server works out the run's name from them,
// so a HubSpot name never reaches Claude while that is off.
export type AssistantResearch = Schemas['AssistantResearch']
export type ResearchFact = Schemas['ResearchFact']
export type AssistantResearchIn = Schemas['AssistantResearchIn']
export type AssistantResearchStarted = Schemas['AssistantResearchStarted']

// PLAN-V29 T3-3: the Research tab, on T3-2's routes. A research as lists show it, one with its
// report, a page of them, what we already have on a company (free), a start, and the report's parts
// (core's `CompanyReport`: the facts with their sources, the signs, Why now and the findings).
export type ReportRow = Schemas['ReportRow']
/** One company in the Research list: its newest research, and its earlier tries (PLAN-V36 T4-2). */
export type ReportListRow = Schemas['ReportListRow']
export type ReportOut = Schemas['ReportOut']
export type ReportPage = Schemas['ReportPage']
export type ReportWho = ReportPage['who']
export type ReportStatus = ReportRow['status']
export type CurrentReport = Schemas['CurrentReport']
export type ResearchStartIn = Schemas['ResearchStartIn']
export type ResearchStarted = Schemas['ResearchStarted']
export type CompanyReport = Schemas['CompanyReport']
export type ReportFact = Schemas['ReportFact']
export type ReportSign = Schemas['ReportSign']
export type ReportWhyNow = Schemas['ReportWhyNow']
export type ReportFinding = Schemas['ReportFinding']
export type ReportSource = ReportFact['source']

// PLAN-V32 T3-4: the Research report read as a brief. The saved report's new parts (T3-1, T3-2:
// the likely project, the room each person has, the boosters and dampeners), and the answer's side
// panel (T3-3): who to call, with each person's HubSpot mark, and the company in our HubSpot copy.
export type ReportSize = Schemas['ReportSize']
export type ReportRoom = Schemas['ReportRoom']
export type ReportBooster = Schemas['ReportBooster']
export type ReportDampener = Schemas['ReportDampener']
export type WhoToCall = Schemas['WhoToCall']
export type HubSpotMark = NonNullable<WhoToCall['hubspot_mark']>
export type ReportHubSpot = Schemas['ReportHubSpot']

// PLAN-V29 T4-2: My accounts, the monthly scan's picks (choices 26 and 27). A page of picks, one
// pick with its reasons, a reason (each with its source, day and link), and the month's scan.
export type AccountPicksPage = Schemas['AccountPicksPage']
export type AccountPick = Schemas['AccountPickOut']
export type AccountReason = Schemas['AccountReason']
export type AccountReasonKind = AccountReason['kind']
export type AccountScan = Schemas['AccountScanOut']

// The Assistant's names (PLAN-V23 Part 1): the hint list, learned names and adding a company
export type AssistantName = Schemas['AssistantName']
export type AssistantNames = Schemas['AssistantNames']
export type LearnedNameIn = Schemas['LearnedNameIn']
export type LearnedName = Schemas['LearnedNameOut']
export type LearnedNamePage = Schemas['LearnedNamePage']
export type AssistantCompanyIn = Schemas['AssistantCompanyIn']
export type AssistantCompanyPreview = Schemas['AssistantCompanyPreview']
export type AssistantCompanyAdded = Schemas['AssistantCompanyAdded']
// The card's own find for a company said or entered again (PLAN-V24 T3-2, choice 19)
export type AssistantCompanyFind = Schemas['AssistantCompanyFind']

// Live voice (PLAN-V28): a talk's start, its socket's messages (T1-3) and the month (T1-5)
export type VoiceSessionIn = Schemas['VoiceSessionIn']
export type VoiceSessionOut = Schemas['VoiceSessionOut']
export type VoiceLimits = Schemas['VoiceLimits']
export type VoiceMonth = Schemas['VoiceMonth']
/** What the browser sends on the socket: `pause`, `stop` and `tool_answer`. */
export type VoiceBrowserMessage = Schemas['VoiceBrowserMessage']
export type VoiceToolAnswer = Schemas['VoiceToolAnswer']
/** What the relay sends on the socket, told apart by `type`. */
export type VoiceRelayMessage = Schemas['VoiceRelayMessage']
export type VoiceRelayType = VoiceRelayMessage['type']
export type VoiceHeard = Schemas['VoiceHeard']
export type VoiceToolCall = Schemas['VoiceToolCall']
export type VoiceEnded = Schemas['VoiceEnded']
export type VoiceEndReason = VoiceEnded['reason']

// The Assistant (PLAN-V22): Today (T1-3, the contract part 2) and its tasks (T1-4)
export type Today = Schemas['Today']
export type TodayPart = Today['parts'][number]
export type TodayTask = Schemas['TodayTask']
export type TodayMeeting = Schemas['TodayMeeting']
export type TodayDeal = Schemas['TodayDeal']
export type TodayCompany = Schemas['TodayCompany']
/** PLAN-V29 T5-6: a deal's top check and one action, in Today's Deals part, and its Not now. */
export type TodayDealStep = Schemas['TodayDealStep']
/** PLAN-V30 T2-3: a big move Core Signal saw at one of my companies: "Jump on this now". */
export type TodayMove = Schemas['TodayMove']
/** PLAN-V33 T4-1: what Next up says under an item, Since yesterday, and My week. */
export type TodayContext = Schemas['TodayContext']
export type TodaySince = Schemas['TodaySince']
export type TodayWeek = Schemas['TodayWeek']
/** PLAN-V41 T1-4: my next client meeting after today, or why there is none to show. */
export type TodayNextMeeting = Schemas['TodayNextMeeting']
/** PLAN-V35 T1-4: what another project adds to Today, and the same list for anyone signed in. */
export type TodayItem = Schemas['TodayItemOut']
export type TodayItems = Schemas['TodayItemsOut']
export type DealNotNowOut = Schemas['DealNotNowOut']

// The Tasks page (PLAN-V33 T3-2 and T3-3): one view's open tasks in five groups and Done lately,
// one task's side panel, and Move it to
export type AssistantTasks = Schemas['AssistantTasks']
export type TasksView = AssistantTasks['view']
export type AssistantTaskItem = Schemas['AssistantTaskItem']
export type TaskGroup = AssistantTaskItem['group']
export type TaskOwner = Schemas['TaskOwner']
export type TaskDeal = Schemas['TaskDeal']
export type AssistantTaskPanel = Schemas['AssistantTaskPanel']
export type AssistantTaskMoveIn = Schemas['AssistantTaskMoveIn']
export type AssistantTaskMoved = Schemas['AssistantTaskMoved']
// Plan my day, at the top of Tasks (PLAN-V41 T3-5)
export type MyDayPlan = Schemas['MyDayPlan']
export type PlannedItem = Schemas['PlannedItem']
export type PlannedTask = Schemas['PlannedTask']

// The Deals tab (PLAN-V29 T5-5): the owner picker, the list of active deals (red first), one
// deal's page, its review (T5-3) and the review's fills for HubSpot (T5-4)
export type DealOwners = Schemas['DealOwners']
export type OwnerChoice = Schemas['OwnerChoice']
export type DealPage = Schemas['DealPage']
export type DealRow = Schemas['DealRow']
export type DealRating = DealRow['rating']
export type DealFlag = Schemas['DealFlag']
export type DealOut = Schemas['DealOut']
export type DealCheck = Schemas['DealCheck']
export type DealPerson = Schemas['DealPerson']
export type DealLink = Schemas['DealLink']
export type DealReviewOut = Schemas['DealReviewOut']
export type ReviewBody = Schemas['ReviewBody']
export type ReviewLine = Schemas['ReviewLine']
export type ReviewFill = Schemas['ReviewFill']
export type ReviewEmail = Schemas['ReviewEmail']
export type ReviewSource = Schemas['ReviewSource']
export type DealFillOut = Schemas['DealFillOut']
export type DealFillLine = Schemas['DealFillLine']

// A deal's page that starts with the action (PLAN-V32 T2-4 and T2-5, lane D): the review's new
// lines (This week and each next step with a kind, a step's why, a missing field's line by its
// field), Since your last contact, and the deal's fields and missing must-haves
export type ReviewAction = Schemas['ReviewAction']
export type ReviewStep = Schemas['ReviewStep']
export type ReviewMissing = Schemas['ReviewMissing']
/** What a line asks the rep to do: write, phone, or anything else. None on an old review. */
export type ReviewKind = NonNullable<ReviewAction['kind']>
export type SinceLastContact = Schemas['SinceLastContact']
export type SinceItem = Schemas['SinceItem']
export type DealField = Schemas['DealField']
export type DealMissing = Schemas['MissingOut']

// The Dashboards tab (PLAN-V30 T3-1, T4-1 to T4-3): the modules open to me with my star, one module
// (the question, today's answer, the KPIs, the charts with their click lists, and Do next), and the
// star. BD's charts are a funnel and bars; Sales' are the pace and the stages; the Overview has none.
export type DashboardsOut = Schemas['DashboardsOut']
export type DashboardModule = Schemas['ModuleOut']
export type DashboardOut = Schemas['DashboardOut']
export type DashboardKey = DashboardOut['key']
export type DashboardScope = DashboardOut['scope']
export type DashboardKpi = Schemas['KpiOut']
export type DashboardChart = DashboardOut['charts'][number]
export type DashboardFunnel = Schemas['FunnelChart']
export type DashboardFunnelStep = Schemas['FunnelStep']
export type DashboardBars = Schemas['BarsChart']
export type DashboardBar = Schemas['BarOut']
export type DashboardPace = Schemas['PaceChart']
export type DashboardPacePoint = Schemas['PacePoint']
export type DashboardStages = Schemas['StagesChart']
export type DashboardStageBar = Schemas['StageBar']
export type DashboardStageSlice = Schemas['StageSlice']
export type DashboardProgress = Schemas['ProgressChart']
export type DashboardProgressBar = Schemas['ProgressBar']
export type DashboardDeal = Schemas['DealRef']
export type DashboardRow = Schemas['RowOut']
export type DashboardAction = Schemas['ActionOut']
export type DashboardReminder = Schemas['ReminderOut']
export type DashboardBulk = Schemas['BulkActionOut']
export type DashboardAnswer = Schemas['AnswerOut']
export type DashboardStar = Schemas['StarOut']
