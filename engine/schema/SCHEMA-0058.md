# Database schema 0058

Migration `0058_v41_calendar_assistant`, the newest one applied to the database `leadfinder_v41_tbl`.

- **Tables:** 95 in 9 schemas (`core`, `lead_finder`, `langgraph`, `calendar`, `companies`, `dashboards`, `finance`, `ops`, `strategy_meeting`).
- **Links:** 128 foreign keys and 29 soft links.
- **Extensions:** `vector`.
- **Made by** `engine/backend/scripts/schema_map.py` from the live database. Don't edit it by hand. Run the script after every migration. `--check` says whether this file is out of date.

## Changes since 0057

- New table `companies.call_rests` (7 columns).
- New table `companies.call_tips` (14 columns).
- New table `companies.day_plans` (22 columns).
- New table `companies.promise_reads` (13 columns).
- New table `companies.promises` (22 columns).
- New table `companies.thank_yous` (26 columns).
- New table `companies.week_summaries` (26 columns).
- New table `companies.weekly_summaries` (15 columns).
- `calendar.bookings`: new check `ck_bookings_about`.
- `calendar.bookings`: new check `ck_bookings_join_url`.
- `calendar.bookings`: new check `ck_bookings_online_with`.
- `calendar.bookings`: new column `about_in_invite` (boolean).
- `calendar.bookings`: new column `about` (text).
- `calendar.bookings`: new column `join_url` (text).
- `calendar.bookings`: new column `online_with` (varchar(16)).
- `calendar.connections`: new check `ck_connections_teams_ok`.
- `calendar.connections`: new column `teams_checked_at` (timestamptz).
- `calendar.connections`: new column `teams_ok` (boolean).
- `companies.meeting_forms`: new check `ck_meeting_forms_about`.
- `companies.meeting_forms`: new column `about` (text).
- `companies.weekly_reports`: new column `filled_at` (timestamptz).
- `companies.weekly_reports`: new column `so_far` (jsonb).
- `core.hubspot_calls`: new index `ix_hubspot_calls_owner_called_at`.

## Diagram

```mermaid
%%{init: {"theme": "base", "themeVariables": {"primaryColor": "#E5E8DB", "primaryTextColor": "#26231B", "primaryBorderColor": "#233A56", "lineColor": "#6F829C", "secondaryColor": "#F4F5EE", "tertiaryColor": "#FFFFFF", "attributeBackgroundColorOdd": "#FFFFFF", "attributeBackgroundColorEven": "#F4F5EE"}}}%%
erDiagram
    core_hubspot_companies ||--o{ core_hubspot_offices : "hubspot_company_id"
    core_hubspot_companies ||--o{ core_hubspot_deals : "hubspot_company_id"
    core_runs ||--o{ core_run_events : "run_id"
    core_runs |o--o{ lead_finder_leads : "run_id"
    core_users ||--o{ core_sessions : "user_id"
    core_users |o--o{ core_audit_log : "user_id"
    core_schedules |o--o{ core_runs : "schedule_id"
    lead_finder_leads ||--o{ lead_finder_rivals : "lead_id"
    core_runs |o--o{ lead_finder_rivals : "run_id"
    core_users |o--o{ companies_preps : "made_by"
    core_users |o--o{ companies_script_edits : "user_id"
    core_users |o--o{ companies_script_styles : "user_id"
    core_users |o--o{ companies_script_styles : "decided_by"
    core_users |o--o{ companies_script_prefs : "user_id"
    core_users |o--o{ companies_call_notes : "made_by"
    companies_preps |o--o{ companies_call_notes : "prep_id"
    core_hubspot_writes |o--o{ companies_call_notes : "write_id"
    core_users |o--o{ companies_meeting_forms : "sent_by"
    core_hubspot_writes |o--o{ companies_meeting_forms : "hubspot_write_id"
    core_users |o--o{ companies_meeting_forms : "made_by"
    core_users |o--o{ companies_learned_names : "made_by"
    core_users |o--o{ core_searches : "user_id"
    core_users |o--o{ core_runs : "started_by"
    core_users |o--o{ core_admin_edits : "admin_id"
    core_admin_edits |o--o{ core_admin_edits : "undoes"
    core_users |o--o{ companies_voice_sessions : "user_id"
    core_runs |o--o{ companies_research_reports : "run_id"
    core_users |o--o{ companies_research_reports : "made_by"
    core_hubspot_deals ||--o{ core_hubspot_deal_contacts : "hubspot_deal_id"
    core_users |o--o{ companies_deal_reviews : "made_by"
    core_users |o--o{ companies_deal_not_now : "user_id"
    core_users ||--o{ core_user_prefs : "user_id"
    core_users |o--o{ lead_finder_leads : "deleted_by"
    core_users |o--o{ core_runs : "reset_by"
    core_users |o--o{ core_runs : "deleted_by"
    core_users |o--o{ core_contact_clicks : "user_id"
    core_users ||--o{ finance_claims : "person_id"
    core_users |o--o{ finance_claims : "decided_by"
    core_users |o--o{ finance_claims : "paid_by"
    finance_categories ||--o{ finance_claims : "category"
    finance_claims ||--o{ finance_receipts : "claim_id"
    core_users |o--o{ finance_card_exports : "made_by"
    core_users |o--o{ finance_column_maps : "saved_by"
    core_users |o--o{ finance_statements : "loaded_by"
    core_users |o--o{ finance_statements : "suggest_by"
    finance_accounts |o--o{ finance_card_lines : "account_code"
    finance_accounts |o--o{ finance_card_lines : "answer_a_code"
    finance_accounts |o--o{ finance_card_lines : "answer_b_code"
    core_users |o--o{ finance_card_lines : "coded_by"
    finance_card_exports |o--o{ finance_card_lines : "export_id"
    finance_statements ||--o{ finance_card_lines : "statement_id"
    finance_accounts |o--o{ finance_card_lines : "suggested_code"
    core_users |o--o{ finance_card_receipts : "added_by"
    finance_card_lines ||--o{ finance_card_receipts : "line_id"
    core_users |o--o{ ops_jobs : "manager_id"
    core_users |o--o{ ops_jobs : "created_by"
    core_users |o--o{ ops_jobs : "deleted_by"
    ops_jobs ||--o{ ops_variations : "job_id"
    core_users |o--o{ ops_variations : "created_by"
    ops_jobs ||--o{ ops_job_changes : "job_id"
    core_users |o--o{ ops_job_changes : "changed_by"
    core_users |o--o{ ops_csv_layouts : "saved_by"
    core_users ||--o{ companies_weekly_reports : "user_id"
    core_users |o--o{ companies_weekly_reports : "made_by"
    core_users ||--o{ companies_call_picks : "user_id"
    core_users |o--o{ calendar_bookings : "user_id"
    core_users ||--o{ calendar_connections : "user_id"
    core_users |o--o{ core_users : "deleted_by"
    core_users |o--o{ strategy_meeting_meetings : "chair_id"
    core_users |o--o{ strategy_meeting_meetings : "summary_edited_by"
    core_users |o--o{ strategy_meeting_projects : "cr_rep_id"
    core_users |o--o{ strategy_meeting_projects : "added_by"
    core_users |o--o{ strategy_meeting_projects : "removed_by"
    core_users |o--o{ strategy_meeting_reminders : "person_id"
    core_users |o--o{ strategy_meeting_reminders : "sent_by"
    strategy_meeting_meetings ||--o{ strategy_meeting_meeting_projects : "meeting_id"
    strategy_meeting_projects |o--o{ strategy_meeting_meeting_projects : "project_id"
    core_users |o--o{ strategy_meeting_meeting_projects : "owner_id"
    core_users |o--o{ strategy_meeting_meeting_projects : "cr_rep_id"
    strategy_meeting_meetings ||--o{ strategy_meeting_notes : "meeting_id"
    strategy_meeting_projects |o--o{ strategy_meeting_notes : "project_id"
    core_users |o--o{ strategy_meeting_notes : "author_id"
    strategy_meeting_projects ||--o{ strategy_meeting_updates : "project_id"
    core_users |o--o{ strategy_meeting_updates : "owner_id"
    core_users |o--o{ strategy_meeting_updates : "next_action_owner_id"
    core_users |o--o{ strategy_meeting_updates : "saved_next_action_owner_id"
    core_users |o--o{ strategy_meeting_updates : "saved_by"
    core_hubspot_writes |o--o{ strategy_meeting_updates : "hubspot_write_id"
    strategy_meeting_meetings ||--o{ strategy_meeting_actions : "meeting_id"
    strategy_meeting_projects |o--o{ strategy_meeting_actions : "project_id"
    strategy_meeting_notes |o--o{ strategy_meeting_actions : "note_id"
    strategy_meeting_actions |o--o{ strategy_meeting_actions : "replaced_by_id"
    core_users |o--o{ strategy_meeting_actions : "owner_id"
    core_users |o--o{ strategy_meeting_actions : "done_by"
    core_users |o--o{ strategy_meeting_actions : "created_by"
    strategy_meeting_projects ||--o{ strategy_meeting_project_changes : "project_id"
    strategy_meeting_updates |o--o{ strategy_meeting_project_changes : "update_id"
    strategy_meeting_meetings |o--o{ strategy_meeting_project_changes : "meeting_id"
    core_users |o--o{ strategy_meeting_project_changes : "changed_by"
    strategy_meeting_updates ||--o{ strategy_meeting_update_fields : "update_id"
    strategy_meeting_meetings ||--o{ strategy_meeting_agreed_changes : "meeting_id"
    strategy_meeting_projects |o--o{ strategy_meeting_agreed_changes : "project_id"
    strategy_meeting_notes |o--o{ strategy_meeting_agreed_changes : "note_id"
    strategy_meeting_actions |o--o{ strategy_meeting_agreed_changes : "action_id"
    core_users |o--o{ strategy_meeting_agreed_changes : "created_by"
    strategy_meeting_meetings ||--o{ strategy_meeting_findings : "meeting_id"
    strategy_meeting_projects |o--o{ strategy_meeting_findings : "project_id"
    strategy_meeting_actions |o--o{ strategy_meeting_findings : "action_id"
    core_users |o--o{ strategy_meeting_findings : "decided_by"
    strategy_meeting_projects |o--o{ strategy_meeting_written_ahead : "project_id"
    strategy_meeting_actions |o--o{ strategy_meeting_written_ahead : "action_id"
    core_users |o--o{ strategy_meeting_written_ahead : "edited_by"
    strategy_meeting_meetings ||--o{ strategy_meeting_sends : "meeting_id"
    strategy_meeting_actions |o--o{ strategy_meeting_sends : "action_id"
    strategy_meeting_agreed_changes |o--o{ strategy_meeting_sends : "change_id"
    strategy_meeting_projects |o--o{ strategy_meeting_sends : "project_id"
    core_users |o--o{ strategy_meeting_sends : "person_id"
    core_hubspot_writes |o--o{ strategy_meeting_sends : "hubspot_write_id"
    core_users ||--o{ companies_week_summaries : "user_id"
    core_users |o--o{ companies_week_summaries : "made_by"
    companies_promise_reads ||--o{ companies_promises : "read_id"
    core_users |o--o{ companies_promises : "user_id"
    core_users |o--o{ companies_promises : "decided_by"
    core_users |o--o{ companies_thank_yous : "user_id"
    core_users ||--o{ companies_day_plans : "user_id"
    core_users |o--o{ companies_day_plans : "made_by"
    core_users ||--o{ companies_call_tips : "user_id"
    core_users ||--o{ companies_call_rests : "user_id"
    core_hubspot_companies |o..o{ lead_finder_leads : "hubspot_id (soft)"
    core_runs |o..o{ core_searches : "run_id (soft)"
    core_hubspot_owners |o..o{ core_hubspot_companies : "owner_id (soft)"
    core_hubspot_owners |o..o{ core_hubspot_deals : "owner_id (soft)"
    core_hubspot_companies |o..o{ core_hubspot_meetings : "hubspot_company_id (soft)"
    core_hubspot_owners |o..o{ core_hubspot_owner_teams : "owner_id (soft)"
    core_hubspot_deal_stages |o..o{ core_hubspot_deals : "stage_id (soft)"
    core_hubspot_contacts |o..o{ core_hubspot_deal_contacts : "hubspot_contact_id (soft)"
    core_hubspot_deals |o..o{ companies_deal_reviews : "hubspot_deal_id (soft)"
    core_hubspot_deals |o..o{ companies_deal_not_now : "hubspot_deal_id (soft)"
    lead_finder_leads |o..o{ companies_research_reports : "lead_id (soft)"
    core_hubspot_companies |o..o{ companies_research_reports : "hubspot_id (soft)"
    core_hubspot_companies |o..o{ companies_account_news : "hubspot_id (soft)"
    core_hubspot_companies |o..o{ companies_account_picks : "hubspot_id (soft)"
    core_hubspot_owners |o..o{ companies_account_picks : "owner_id (soft)"
    core_hubspot_owners |o..o{ companies_promises : "owner_id (soft)"
    calendar_bookings |o..o{ companies_thank_yous : "booking_id (soft)"
    core_hubspot_meetings |o..o{ companies_thank_yous : "meeting_id (soft)"
    core_hubspot_contacts |o..o{ companies_thank_yous : "contact_id (soft)"
    core_hubspot_contacts |o..o{ companies_call_rests : "contact_id (soft)"
    core_runs |o..o{ core_coresignal_calls : "run_id (soft)"
    core_hubspot_companies |o..o{ core_company_growth : "hubspot_company_id (soft)"
    core_hubspot_companies |o..o{ core_coresignal_changes : "hubspot_company_id (soft)"
    core_hubspot_companies |o..o{ finance_claims : "job_id (soft)"
    core_hubspot_deals |o..o{ strategy_meeting_projects : "hubspot_deal_id (soft)"
    core_hubspot_deals |o..o{ strategy_meeting_meeting_projects : "hubspot_deal_id (soft)"
    core_hubspot_deals |o..o{ strategy_meeting_actions : "hubspot_deal_id (soft)"
    core_hubspot_deals |o..o{ strategy_meeting_agreed_changes : "hubspot_deal_id (soft)"
    core_hubspot_deals |o..o{ strategy_meeting_sends : "hubspot_deal_id (soft)"
    core_abn_lookups {
        varchar kind PK
        varchar asked PK
        varchar abn
        varchar name
        varchar status
        date status_since
        varchar entity_type
        varchar state
        timestamptz read_at
    }
    core_admin_edits {
        uuid id PK
        timestamptz created_at
        uuid admin_id FK
        varchar table_name
        varchar row_id
        varchar action
        jsonb before
        jsonb after
        varchar row_after
        uuid undoes FK
    }
    core_audit_log {
        bigint id PK
        timestamptz created_at
        uuid user_id FK
        varchar event
        varchar ip
        varchar user_agent
        jsonb details
    }
    core_company_growth {
        varchar domain PK
        date month PK
        bigint coresignal_id
        varchar hubspot_company_id "soft link"
        varchar name
        integer headcount
        integer headcount_12m_ago
        integer headcount_au
        integer open_jobs
        jsonb record
        varchar purpose
        timestamptz read_at
    }
    core_contact_clicks {
        bigint id PK
        timestamptz at
        uuid user_id FK
        varchar app
        varchar ref
        varchar company
        varchar kind
        varchar status
        integer credits
    }
    core_coresignal_calls {
        bigint id PK
        timestamptz at
        varchar purpose
        varchar kind
        smallint status
        integer credits
        integer credits_left
        varchar error
        uuid run_id "soft link"
        integer ms
    }
    core_coresignal_changes {
        bigint id PK
        timestamptz received_at
        bigint coresignal_id
        varchar domain
        jsonb changed
        jsonb numbers
        timestamptz handled_at
        varchar note
        varchar source
        varchar hubspot_company_id "soft link"
        varchar app
        varchar name
        varchar link
        jsonb moves
    }
    core_hubspot_calls {
        varchar hubspot_id PK
        varchar hubspot_company_id
        varchar hubspot_contact_id
        timestamptz called_at
        integer duration_seconds
        varchar outcome
        varchar title
        text note
        varchar owner
        varchar owner_id
        text hubspot_url
        timestamptz imported_at
    }
    core_hubspot_companies {
        varchar hubspot_id PK
        varchar name
        varchar website
        varchar domain
        varchar phone
        varchar street
        varchar city
        varchar state
        varchar state_raw
        varchar postal_code
        varchar country
        varchar industry
        integer employees
        integer linkedin_staff_au
        text offices_on_record
        varchar lifecycle_stage
        varchar owner
        date created_in_hubspot
        date last_contacted
        integer contacts_count
        text description
        text linkedin_url
        text hubspot_url
        varchar source
        timestamptz imported_at
        varchar owner_id "soft link"
        timestamptz hubspot_updated_at
        timestamptz last_activity
    }
    core_hubspot_contacts {
        varchar hubspot_id PK
        varchar hubspot_company_id
        varchar first_name
        varchar last_name
        varchar name
        varchar job_title
        varchar phone
        varchar mobile
        varchar email
        timestamptz last_activity
        text hubspot_url
        timestamptz hubspot_updated_at
        timestamptz imported_at
    }
    core_hubspot_deal_contacts {
        varchar hubspot_deal_id PK, FK
        varchar hubspot_contact_id PK "soft link"
        timestamptz synced_at
    }
    core_hubspot_deal_stages {
        varchar pipeline_id PK
        varchar stage_id PK
        varchar pipeline
        varchar label
        integer display_order
        boolean closed
        timestamptz synced_at
    }
    core_hubspot_deals {
        varchar hubspot_deal_id PK
        varchar hubspot_company_id FK
        varchar name
        varchar stage
        numeric amount_aud
        date close_date
        varchar owner
        date created_in_hubspot
        date last_contacted
        text next_step
        text hubspot_url
        varchar stage_id "soft link"
        varchar pipeline
        varchar owner_id "soft link"
        timestamptz hubspot_updated_at
        varchar source
        timestamptz imported_at
        varchar pipeline_id
        timestamptz stage_entered_at
        timestamptz last_activity
        timestamptz next_activity_at
        integer contacts_count
        jsonb custom_fields
        jsonb field_changed_at
    }
    core_hubspot_meeting_reads {
        integer id PK
        varchar kind
        varchar state
        text sentence
        integer changed
        timestamptz started_at
        timestamptz finished_at
    }
    core_hubspot_meetings {
        varchar hubspot_id PK
        varchar hubspot_company_id "soft link"
        boolean more_companies
        varchar[] contact_ids
        varchar owner_id
        varchar[] attendee_owner_ids
        varchar title
        timestamptz starts_at
        timestamptz ends_at
        varchar where
        text location
        varchar outcome
        text notes
        text hubspot_url
        timestamptz hubspot_updated_at
        timestamptz imported_at
    }
    core_hubspot_offices {
        integer id PK
        varchar hubspot_company_id FK
        varchar label
        varchar level
        varchar street
        varchar city
        varchar postal_code
        varchar phone
        date last_moved
        date lease_expiry
        integer linkedin_staff
        numeric office_m2
        varchar size_bracket
        varchar quality
        varchar staff_count_text
    }
    core_hubspot_owner_teams {
        varchar owner_id PK "soft link"
        varchar team_id PK
        varchar team_name
        boolean is_primary
        timestamptz synced_at
    }
    core_hubspot_owners {
        varchar owner_id PK
        varchar name
        boolean archived
        timestamptz synced_at
    }
    core_hubspot_syncs {
        integer id PK
        varchar mode
        varchar trigger
        varchar status
        timestamptz changed_since
        integer companies_read
        integer deals_read
        integer owners_read
        integer companies_saved
        integer offices_saved
        integer deals_saved
        integer deals_skipped
        integer companies_removed
        integer deals_removed
        integer profiles_rebuilt
        text error
        jsonb warnings
        timestamptz started_at
        timestamptz finished_at
        timestamptz heartbeat_at
        timestamptz cancel_requested_at
        varchar phase
        integer people_saved
        integer profiles_done
        integer profiles_total
        boolean profiles_skipped
    }
    core_hubspot_writes {
        uuid id PK
        varchar app
        varchar subject
        varchar status
        jsonb plan
        jsonb result
        varchar hubspot_company_id
        text hubspot_url
        text error
        timestamptz created_at
        timestamptz applied_at
        timestamptz finished_at
    }
    core_memory {
        uuid id PK
        varchar app
        varchar kind
        varchar subject
        text content
        text url
        date source_date
        jsonb meta
        vector embedding
        timestamptz created_at
    }
    core_newsletter_items {
        uuid id PK
        varchar outlet
        text title
        text link
        timestamptz published_at
        text summary
        timestamptz read_at
        timestamptz checked_at
    }
    core_property_lookups {
        varchar source PK
        text company_key PK
        text company
        text city
        varchar status
        integer records
        timestamptz looked_up_at
        uuid run_id
    }
    core_property_records {
        uuid id PK
        varchar source
        varchar kind
        varchar via
        text company
        text company_key
        text city
        text address
        text building
        text floor
        integer area_m2
        date lease_start
        date lease_end
        date happened_on
        date published_on
        text summary
        text url
        varchar ref
        varchar record_key
        timestamptz read_at
        timestamptz created_at
    }
    core_run_events {
        uuid run_id PK, FK
        integer seq PK
        varchar type
        jsonb data
        timestamptz created_at
    }
    core_runs {
        uuid id PK
        varchar app
        varchar mode
        varchar status
        jsonb params
        jsonb caps
        varchar rules_version
        varchar prompt_versions
        numeric cost_usd
        integer web_searches
        integer claude_requests
        jsonb counts
        varchar stop_reason
        text error
        varchar error_id
        varchar idempotency_key
        timestamptz cancel_requested_at
        timestamptz created_at
        timestamptz started_at
        timestamptz finished_at
        uuid schedule_id FK
        uuid started_by FK
        timestamptz reset_at
        uuid reset_by FK
        timestamptz deleted_at
        uuid deleted_by FK
    }
    core_schedules {
        uuid id PK
        varchar project
        varchar job
        varchar name
        jsonb settings
        integer every
        varchar unit
        smallint weekday
        time_without_time_zone at_time
        varchar timezone
        boolean enabled
        timestamptz next_run_at
        timestamptz last_run_at
        varchar last_status
        varchar last_ref
        text last_error
        timestamptz created_at
        timestamptz updated_at
    }
    core_searches {
        uuid id PK
        varchar app
        uuid job_id
        varchar subject
        varchar step
        varchar model
        varchar prompt_version
        jsonb queries
        jsonb sources
        integer web_searches
        integer web_fetches
        integer input_tokens
        integer output_tokens
        integer cache_read_tokens
        integer cache_write_tokens
        numeric cost_usd
        varchar stop_reason
        boolean answer_ok
        varchar request_id
        text note
        timestamptz created_at
        uuid run_id "soft link"
        uuid user_id FK
        integer duration_ms
        varchar effort
    }
    core_sessions {
        uuid id PK
        varchar token_hash
        uuid user_id FK
        timestamptz created_at
        timestamptz last_seen_at
        timestamptz expires_at
        boolean remember
        varchar ip
        varchar user_agent
        timestamptz ended_at
    }
    core_settings {
        varchar key PK
        jsonb value
        timestamptz updated_at
    }
    core_source_reads {
        bigint id PK
        varchar source
        varchar kind
        timestamptz at
        boolean ok
        varchar outcome
        integer ms
        uuid run_id
    }
    core_source_state {
        varchar source PK
        timestamptz paused_until
        varchar pause_reason
        varchar last_problem
        timestamptz last_problem_at
        timestamptz signed_in_at
        timestamptz updated_at
    }
    core_user_prefs {
        uuid user_id PK, FK
        varchar key PK
        jsonb value
        timestamptz updated_at
    }
    core_users {
        uuid id PK
        varchar email
        varchar username
        varchar name
        varchar role
        text password_hash
        timestamptz password_changed_at
        boolean active
        integer failed_attempts
        timestamptz locked_until
        timestamptz created_at
        timestamptz last_signed_in_at
        varchar[] apps
        varchar hubspot_owner_id
        varchar hubspot_owner_matched_by
        varchar position
        varchar[] features
        boolean no_hubspot_user
        boolean live_voice
        timestamptz expires_at
        text shown_password
        boolean weekly_report
        varchar invite_hash
        text invite_sealed
        timestamptz invite_sent_at
        timestamptz invite_ends_at
        boolean invite_send_failed
        timestamptz deleted_at
        uuid deleted_by FK
        varchar department
    }
    lead_finder_coresignal_details {
        varchar domain PK
        jsonb details
        timestamptz fetched_at
    }
    lead_finder_leads {
        uuid id PK
        varchar company
        varchar city
        varchar result
        integer score
        varchar status
        varchar hubspot_status
        varchar hubspot_id "soft link"
        jsonb card
        numeric cost_usd
        integer web_searches
        varchar rules_version
        varchar prompt_version
        timestamptz created_at
        uuid run_id FK
        varchar origin
        boolean is_test
        varchar company_key
        varchar domain
        varchar suburb
        varchar industry
        varchar industry_group
        integer staff_in_city
        integer office_m2
        boolean office_m2_estimated
        varchar trigger_id
        text[] trigger_ids
        date trigger_date
        varchar contact_role
        text reject_reason
        text note
        boolean useful
        timestamptz updated_at
        integer score_checked
        text reject_note
        varchar tier
        varchar confidence
        text useful_reason
        timestamptz reset_at
        timestamptz deleted_at
        uuid deleted_by FK
        jsonb found_by
    }
    lead_finder_rivals {
        uuid id PK
        uuid lead_id FK
        varchar lead_company
        varchar name
        varchar company_key
        varchar website
        varchar city
        text url
        text why
        varchar status
        uuid run_id FK
        timestamptz found_at
        timestamptz decided_at
    }
    lead_finder_signalhire_details {
        bigint signalhire_id PK
        varchar slug
        jsonb details
        timestamptz fetched_at
    }
    calendar_bookings {
        uuid id PK
        uuid user_id FK
        varchar source
        varchar source_ref
        varchar send_key
        varchar status
        varchar title
        timestamptz starts_at
        timestamptz ends_at
        varchar time_zone
        varchar place_kind
        text place
        text outlook_event_id
        text outlook_link
        varchar hubspot_company_id
        varchar hubspot_deal_id
        varchar hubspot_contact_id
        varchar company_name
        varchar contact_name
        varchar hubspot_state
        varchar hubspot_meeting_id
        uuid hubspot_write_id
        uuid meeting_form_id
        varchar follow_up
        jsonb pending_change
        varchar last_change_key
        text error
        timestamptz cancelled_at
        timestamptz created_at
        timestamptz updated_at
        text about
        boolean about_in_invite
        varchar online_with
        text join_url
    }
    calendar_connections {
        uuid user_id PK, FK
        varchar status
        varchar email
        varchar microsoft_id
        text access_token
        text refresh_token
        timestamptz expires_at
        varchar time_zone
        text last_error
        timestamptz last_error_at
        timestamptz connected_at
        varchar state_hash
        varchar state_browser_hash
        text state_verifier
        timestamptz state_expires_at
        timestamptz created_at
        timestamptz updated_at
        boolean teams_ok
        timestamptz teams_checked_at
    }
    companies_account_news {
        uuid id PK
        date month
        varchar hubspot_id "soft link"
        jsonb items
        boolean answered
        numeric cost_usd
        timestamptz checked_at
    }
    companies_account_picks {
        uuid id PK
        date month
        varchar owner_id "soft link"
        varchar hubspot_id "soft link"
        varchar company_name
        integer rank
        integer score
        boolean jump
        jsonb reasons
        timestamptz created_at
    }
    companies_account_scans {
        uuid id PK
        date month
        varchar status
        varchar news
        integer owners
        jsonb owner_ids
        integer companies
        integer picks
        integer news_planned
        integer news_checked
        integer news_unknown
        numeric cost_usd
        numeric cap_usd
        text error
        timestamptz started_at
        timestamptz finished_at
    }
    companies_call_notes {
        uuid id PK
        uuid made_by FK
        varchar idempotency_key
        varchar company_key
        varchar company_name
        varchar contact_id
        varchar person_name
        varchar person_title
        uuid prep_id FK
        text text
        varchar source
        timestamptz called_at
        varchar status
        varchar sorted_by
        jsonb sorted
        jsonb card
        boolean left_out
        numeric cost_usd
        uuid write_id FK
        varchar hubspot_url
        text error
        timestamptz created_at
        timestamptz updated_at
        timestamptz sorted_at
        timestamptz confirmed_at
        timestamptz finished_at
        varchar meeting_id
        varchar company_heard
        integer stage
    }
    companies_call_picks {
        uuid id PK
        uuid user_id FK
        date day
        varchar status
        jsonb candidates
        jsonb picks
        jsonb facts
        boolean ai_written
        numeric cost_usd
        text error
        timestamptz created_at
        timestamptz finished_at
    }
    companies_call_rests {
        uuid id PK
        uuid user_id FK
        varchar contact_id "soft link"
        varchar company_key
        varchar person_name
        varchar company_name
        timestamptz stopped_at
    }
    companies_call_tips {
        uuid id PK
        uuid user_id FK
        varchar status
        jsonb tips
        smallint best_calls
        jsonb facts
        timestamptz copied_at
        numeric cost_usd
        text error
        timestamptz started_at
        timestamptz finished_at
        timestamptz written_at
        timestamptz created_at
        timestamptz updated_at
    }
    companies_day_plans {
        uuid id PK
        uuid user_id FK
        date day
        varchar status
        varchar trigger
        uuid made_by FK
        integer stage
        jsonb items
        jsonb did_not_fit
        jsonb facts
        boolean tasks_missing
        timestamptz copied_at
        timestamptz planned_from
        smallint remakes
        boolean ai_written
        numeric cost_usd
        text error
        timestamptz started_at
        timestamptz finished_at
        timestamptz written_at
        timestamptz created_at
        timestamptz updated_at
    }
    companies_deal_not_now {
        uuid id PK
        uuid user_id FK
        varchar hubspot_deal_id "soft link"
        timestamptz hidden_until
        timestamptz created_at
    }
    companies_deal_reviews {
        uuid id PK
        varchar hubspot_deal_id "soft link"
        varchar status
        jsonb facts
        jsonb review
        jsonb sources
        boolean report_used
        numeric cost_usd
        text error
        uuid made_by FK
        timestamptz created_at
        timestamptz finished_at
        integer stage
    }
    companies_learned_names {
        uuid id PK
        varchar heard
        varchar heard_key
        varchar company_key
        varchar company_name
        uuid made_by FK
        timestamptz created_at
    }
    companies_meeting_forms {
        uuid id PK
        varchar meeting_id
        varchar company_key
        varchar company_name
        varchar title
        timestamptz starts_at
        timestamptz ends_at
        varchar where
        varchar status
        jsonb facts
        jsonb summaries
        text next_step
        text going
        jsonb sent_to
        timestamptz sent_at
        uuid sent_by FK
        integer version
        varchar hubspot_copy
        text hubspot_copy_sentence
        uuid hubspot_write_id FK
        numeric cost_usd
        text error
        uuid made_by FK
        varchar trigger
        timestamptz created_at
        timestamptz updated_at
        timestamptz drafted_at
        text about
    }
    companies_preps {
        uuid id PK
        varchar company_key
        varchar company_name
        varchar contact_id
        varchar person_name
        varchar person_title
        varchar kind
        varchar trigger
        varchar status
        integer stage
        jsonb facts
        jsonb script
        jsonb sources
        numeric cost_usd
        integer web_searches
        text error
        uuid made_by FK
        timestamptz created_at
        timestamptz finished_at
    }
    companies_promise_reads {
        uuid id PK
        varchar source
        varchar source_id
        varchar company_key
        varchar status
        smallint tries
        smallint found
        jsonb facts
        numeric cost_usd
        text error
        timestamptz started_at
        timestamptz finished_at
        timestamptz created_at
    }
    companies_promises {
        uuid id PK
        uuid read_id FK
        smallint position
        varchar source
        varchar source_id
        varchar company_key
        varchar company_name
        uuid user_id FK
        varchar owner_id "soft link"
        text words
        text quote
        date due_on
        timestamptz said_at
        varchar state
        uuid decided_by FK
        timestamptz decided_at
        varchar hubspot_task_id
        varchar task_link
        varchar task_state
        timestamptz task_checked_at
        timestamptz created_at
        timestamptz updated_at
    }
    companies_research_reports {
        uuid id PK
        varchar company_key
        varchar company_name
        varchar city
        varchar domain
        varchar hubspot_id "soft link"
        varchar name_key
        varchar city_key
        varchar status
        varchar style
        uuid run_id FK
        uuid lead_id "soft link"
        varchar result
        varchar tier
        integer score
        jsonb report
        numeric cost_usd
        text error
        uuid made_by FK
        timestamptz created_at
        timestamptz finished_at
    }
    companies_script_edits {
        uuid id PK
        uuid user_id FK
        varchar company_key
        varchar contact_id
        varchar slot
        text text
        timestamptz created_at
        timestamptz updated_at
    }
    companies_script_prefs {
        uuid id PK
        varchar scope
        uuid user_id FK
        varchar tone
        timestamptz updated_at
    }
    companies_script_styles {
        uuid id PK
        varchar scope
        uuid user_id FK
        text text
        varchar status
        uuid decided_by FK
        timestamptz decided_at
        timestamptz created_at
        timestamptz updated_at
    }
    companies_thank_yous {
        uuid id PK
        varchar meeting_id "soft link"
        uuid booking_id "soft link"
        uuid user_id FK
        varchar trigger
        varchar company_key
        varchar company_name
        varchar contact_id "soft link"
        varchar person_name
        varchar title
        timestamptz held_at
        varchar status
        integer stage
        jsonb draft
        varchar subject
        text body
        timestamptz edited_at
        jsonb facts
        boolean ai_written
        numeric cost_usd
        text error
        timestamptz started_at
        timestamptz finished_at
        timestamptz written_at
        timestamptz created_at
        timestamptz updated_at
    }
    companies_voice_sessions {
        uuid id PK
        uuid user_id FK
        varchar status
        varchar end_reason
        varchar service
        varchar model
        varchar prompt_version
        text resume_handle
        timestamptz created_at
        timestamptz opened_at
        timestamptz ended_at
        timestamptz updated_at
        bigint tokens_in_audio
        bigint tokens_in_text
        bigint tokens_in_other
        bigint tokens_out_audio
        bigint tokens_out_text
        bigint tokens_out_other
        bigint tokens_thinking
        bigint tokens_tool
        bigint tokens_cached
        bigint tokens_other
        integer listen_seconds
        integer speak_seconds
        integer talk_seconds
        integer tool_calls
        integer reconnects
        numeric cost_usd
    }
    companies_week_summaries {
        uuid id PK
        uuid user_id FK
        date week_start
        varchar status
        varchar trigger
        uuid made_by FK
        integer stage
        text headline
        jsonb meetings
        jsonb sources
        jsonb facts
        boolean tasks_missing
        timestamptz copied_at
        varchar fingerprint
        timestamptz changed_at
        date rewrites_on
        smallint change_rewrites
        smallint person_rewrites
        boolean ai_written
        numeric cost_usd
        text error
        timestamptz started_at
        timestamptz finished_at
        timestamptz written_at
        timestamptz created_at
        timestamptz updated_at
    }
    companies_weekly_reports {
        uuid id PK
        uuid user_id FK
        date week_start
        varchar status
        varchar trigger
        integer stage
        jsonb numbers
        timestamptz counted_at
        jsonb questions
        jsonb facts
        jsonb draft
        jsonb answers
        boolean ai_written
        numeric cost_usd
        text error
        uuid made_by FK
        timestamptz nudged_at
        timestamptz edited_at
        timestamptz sent_at
        timestamptz created_at
        timestamptz updated_at
        timestamptz draft_started_at
        timestamptz drafted_at
        jsonb so_far
        timestamptz filled_at
    }
    companies_weekly_summaries {
        uuid id PK
        date week_start
        varchar status
        jsonb lines
        jsonb report_ids
        smallint reports_due
        jsonb facts
        boolean ai_written
        numeric cost_usd
        text error
        timestamptz started_at
        timestamptz finished_at
        timestamptz written_at
        timestamptz created_at
        timestamptz updated_at
    }
    dashboards_notes {
        uuid id PK
        varchar module
        varchar kind
        date period_start
        varchar status
        jsonb facts
        jsonb lines
        jsonb code_lines
        jsonb extra
        boolean ai_written
        numeric cost_usd
        text error
        timestamptz created_at
        timestamptz finished_at
    }
    finance_accounts {
        varchar code PK
        varchar name
        varchar kind
        boolean active
        timestamptz updated_at
    }
    finance_card_exports {
        uuid id PK
        date month
        varchar format
        integer line_count
        bigint total_cents
        uuid made_by FK
        timestamptz made_at
    }
    finance_card_lines {
        uuid id PK
        uuid statement_id FK
        integer row
        date spent_on
        varchar description
        integer amount_cents
        varchar card_holder
        varchar merchant_key
        varchar line_key
        varchar suggestion
        varchar suggested_by
        varchar suggested_code FK
        varchar question
        varchar answer_a_code FK
        varchar answer_b_code FK
        varchar account_code FK
        uuid coded_by FK
        timestamptz coded_at
        text note
        varchar status
        uuid export_id FK
        integer version
        timestamptz created_at
        timestamptz updated_at
    }
    finance_card_receipts {
        uuid id PK
        uuid line_id FK
        bytea content
        varchar content_type
        integer size_bytes
        varchar sha256
        uuid added_by FK
        timestamptz created_at
    }
    finance_categories {
        varchar key PK
        varchar name
        integer position
        boolean active
        timestamptz updated_at
    }
    finance_claims {
        uuid id PK
        uuid person_id FK
        date spent_on
        varchar what_for
        varchar category FK
        varchar job_kind
        varchar job_id "soft link"
        varchar job_label
        integer amount_cents
        integer gst_cents
        text note
        varchar status
        timestamptz sent_at
        uuid decided_by FK
        timestamptz decided_at
        text send_back_note
        date paid_on
        uuid paid_by FK
        timestamptz paid_at
        timestamptz deleted_at
        timestamptz created_at
        timestamptz updated_at
    }
    finance_column_maps {
        varchar header_hash PK
        jsonb columns
        varchar spend_sign
        uuid saved_by FK
        timestamptz saved_at
    }
    finance_receipts {
        uuid id PK
        uuid claim_id FK
        bytea content
        varchar content_type
        integer size_bytes
        varchar sha256
        timestamptz created_at
    }
    finance_statements {
        uuid id PK
        date month
        varchar label
        integer line_count
        uuid loaded_by FK
        timestamptz loaded_at
        timestamptz exported_at
        varchar export_format
        varchar suggest_status
        uuid suggest_by FK
        timestamptz suggest_started_at
        timestamptz suggest_finished_at
        text suggest_note
        numeric suggest_cost_usd
        timestamptz created_at
    }
    ops_csv_layouts {
        varchar header_hash PK
        jsonb columns
        uuid saved_by FK
        timestamptz saved_at
    }
    ops_job_changes {
        uuid id PK
        uuid job_id FK
        uuid changed_by FK
        timestamptz changed_at
        varchar field
        text from_value
        text to_value
    }
    ops_jobs {
        uuid id PK
        varchar client_name
        varchar hubspot_company_id
        varchar hubspot_deal_id
        varchar deal_name
        text site_address
        uuid manager_id FK
        varchar stage
        date start_on
        date agreed_handover
        date expected_handover
        date handed_over_on
        bigint budget_cents
        bigint spent_cents
        smallint percent_done
        text note
        varchar source
        integer version
        uuid created_by FK
        timestamptz created_at
        timestamptz updated_at
        timestamptz deleted_at
        uuid deleted_by FK
    }
    ops_variations {
        uuid id PK
        uuid job_id FK
        text description
        bigint amount_cents
        date sent_on
        varchar status
        date decided_on
        uuid created_by FK
        timestamptz created_at
        timestamptz updated_at
    }
    strategy_meeting_actions {
        uuid id PK
        uuid meeting_id FK
        uuid project_id FK
        uuid note_id FK
        varchar hubspot_deal_id "soft link"
        text what
        uuid owner_id FK
        date due_on
        varchar status
        timestamptz done_at
        uuid done_by FK
        uuid replaced_by_id FK
        varchar hubspot_task_id
        timestamptz task_gone_at
        text looks_done
        timestamptz looks_done_at
        timestamptz looks_done_dismissed_at
        uuid created_by FK
        integer version
        timestamptz created_at
        timestamptz updated_at
    }
    strategy_meeting_agreed_changes {
        uuid id PK
        uuid meeting_id FK
        uuid project_id FK
        uuid note_id FK
        uuid action_id FK
        varchar hubspot_deal_id "soft link"
        varchar kind
        varchar field
        text from_value
        text to_value
        uuid created_by FK
        timestamptz created_at
    }
    strategy_meeting_findings {
        uuid id PK
        uuid meeting_id FK
        uuid project_id FK
        varchar source
        varchar kind
        varchar recommend_kind
        text what
        text why
        text quote
        varchar said_by
        integer said_at_seconds
        varchar state
        uuid action_id FK
        uuid decided_by FK
        timestamptz decided_at
        timestamptz created_at
        timestamptz updated_at
    }
    strategy_meeting_meeting_projects {
        uuid id PK
        uuid meeting_id FK
        uuid project_id FK
        varchar hubspot_deal_id "soft link"
        varchar deal_name
        varchar company_name
        varchar section
        integer position
        bigint amount_cents
        date close_on
        date strategy_on
        smallint rating
        text status_text
        text next_action
        date next_action_on
        uuid owner_id FK
        varchar owner_name
        uuid cr_rep_id FK
        varchar cr_rep_name
        jsonb flags
        boolean ready
        timestamptz discussed_at
        boolean nothing_to_discuss
        timestamptz created_at
    }
    strategy_meeting_meetings {
        uuid id PK
        date meeting_on
        uuid chair_id FK
        varchar state
        timestamptz started_at
        timestamptz ended_at
        integer at_step
        jsonb came
        text ai_summary
        text summary
        uuid summary_edited_by FK
        timestamptz summary_edited_at
        text ai_note
        varchar transcript_source
        timestamptz transcript_read_at
        timestamptz minutes_sent_at
        timestamptz summary_sent_at
        numeric cost_usd
        integer version
        timestamptz created_at
        timestamptz updated_at
    }
    strategy_meeting_notes {
        uuid id PK
        uuid meeting_id FK
        uuid project_id FK
        uuid author_id FK
        varchar client_key
        text body
        varchar ai_state
        jsonb ai_result
        text ai_note
        numeric cost_usd
        timestamptz created_at
        timestamptz updated_at
    }
    strategy_meeting_project_changes {
        uuid id PK
        uuid project_id FK
        uuid changed_by FK
        timestamptz changed_at
        varchar field
        text from_value
        text to_value
        varchar via
        uuid update_id FK
        uuid meeting_id FK
    }
    strategy_meeting_projects {
        uuid id PK
        varchar hubspot_deal_id "soft link"
        varchar deal_name
        varchar company_name
        varchar group_key
        boolean focus
        smallint rating
        date strategy_on
        uuid cr_rep_id FK
        date talk_first_on
        uuid added_by FK
        timestamptz added_at
        uuid removed_by FK
        timestamptz removed_at
        integer version
        timestamptz created_at
        timestamptz updated_at
    }
    strategy_meeting_reminders {
        uuid id PK
        uuid person_id FK
        uuid sent_by FK
        date sent_on
        date meeting_on
        timestamptz sent_at
    }
    strategy_meeting_sends {
        uuid id PK
        uuid meeting_id FK
        varchar kind
        varchar key
        uuid action_id FK
        uuid change_id FK
        uuid project_id FK
        uuid person_id FK
        varchar hubspot_deal_id "soft link"
        varchar state
        uuid hubspot_write_id FK
        text error
        smallint tries
        timestamptz sent_at
        timestamptz created_at
        timestamptz updated_at
    }
    strategy_meeting_update_fields {
        uuid id PK
        uuid update_id FK
        varchar field
        varchar source
        date value_on
        bigint value_cents
        smallint value_int
        varchar value_text
        boolean value_flag
        text old_text
        text why
        boolean fill
        timestamptz created_at
        timestamptz updated_at
    }
    strategy_meeting_updates {
        uuid id PK
        uuid project_id FK
        date meeting_on
        uuid owner_id FK
        varchar state
        varchar choice
        text ai_text
        text ai_next_action
        date ai_next_action_on
        jsonb ai_sources
        text ai_note
        timestamptz ai_made_at
        text code_text
        text own_text
        text next_action
        date next_action_on
        uuid next_action_owner_id FK
        text saved_text
        text saved_next_action
        date saved_next_action_on
        uuid saved_next_action_owner_id FK
        uuid saved_by FK
        timestamptz saved_at
        uuid hubspot_write_id FK
        text error
        numeric cost_usd
        integer version
        timestamptz created_at
        timestamptz updated_at
    }
    strategy_meeting_written_ahead {
        uuid id PK
        varchar kind
        varchar subject
        uuid project_id FK
        uuid action_id FK
        varchar status
        jsonb facts
        varchar facts_key
        jsonb lines
        jsonb code_lines
        jsonb sources
        jsonb extra
        boolean ai_written
        text edited_text
        uuid edited_by FK
        timestamptz edited_at
        text error
        numeric cost_usd
        timestamptz made_at
        timestamptz created_at
        timestamptz updated_at
    }
```

How to read it:

- A **solid line** is a foreign key. The database enforces it. `cascade` means the child row is deleted with its parent row.
- A **dotted line** is a soft link. A column holds another table's key, but there is no foreign key, so nothing enforces it.
- The end with three prongs is the *many* side. A circle on an end means *optional*.
- Every column is drawn with its type. `PK` is the primary key and `FK` a foreign key. LangGraph's own tables are left out. The lists below add the notes, indexes and checks.

## Tables in core

Shared by every project.

### core.abn_lookups

ABN Lookup's answers (PLAN-V34 T6-2), each used again for a month: an ABN's record (kind abn: the official name, active or cancelled and since when, the entity type and the state) and a search by name in one state (kind name: the ABN it matched, or none). Public register data about a business, with no contact details.

| Column | Type | Null | Key | Note |
|---|---|---|---|---|
| `kind` | varchar(8) | no | PK |  |
| `asked` | varchar(220) | no | PK | An ABN's 11 digits (kind abn), or a name as compared and a state, like "northwind|VIC" (kind name). |
| `abn` | varchar(11) | yes |  | The ABN the answer is about. Empty: the ABR has no such ABN, or the name search found no sure match. |
| `name` | varchar(200) | yes |  |  |
| `status` | varchar(10) | yes |  |  |
| `status_since` | date | yes |  | When the status began: for an active ABN, when it became active (the years trading). |
| `entity_type` | varchar(200) | yes |  |  |
| `state` | varchar(3) | yes |  |  |
| `read_at` | timestamptz | no |  |  |

**Checks**

- `ck_abn_lookups_kind`: (((kind) = ANY ((ARRAY['abn', 'name']))))
- `ck_abn_lookups_status`: (((status IS NULL) OR ((status) = ANY ((ARRAY['active', 'cancelled'])))))

### core.admin_edits

(no description yet)

| Column | Type | Null | Key | Note |
|---|---|---|---|---|
| `id` | uuid | no | PK |  |
| `created_at` | timestamptz | no |  |  |
| `admin_id` | uuid | yes | FK -> core.users.id (set null) |  |
| `table_name` | varchar(64) | no |  |  |
| `row_id` | varchar(64) | no |  |  |
| `action` | varchar(8) | no |  |  |
| `before` | jsonb | yes |  |  |
| `after` | jsonb | yes |  |  |
| `row_after` | varchar(64) | yes |  |  |
| `undoes` | uuid | yes | FK -> core.admin_edits.id |  |

**Indexes**

- `ix_admin_edits_created_at`: btree (created_at DESC)
- `uq_admin_edits_undoes`: unique btree (undoes)

**Checks**

- `ck_admin_edits_action`: (((action) = ANY ((ARRAY['change', 'delete', 'undo']))))
- `ck_admin_edits_undoes`: ((((action) = 'undo') = (undoes IS NOT NULL)))

### core.audit_log

The sign-in log: every sign-in, failure, lock, sign-out and password change, with the time and the IP address. Never a password or a token.

| Column | Type | Null | Key | Note |
|---|---|---|---|---|
| `id` | bigint | no | PK |  |
| `created_at` | timestamptz | no |  |  |
| `user_id` | uuid | yes | FK -> core.users.id (set null) |  |
| `event` | varchar(32) | no |  |  |
| `ip` | varchar(45) | yes |  |  |
| `user_agent` | varchar(300) | yes |  |  |
| `details` | jsonb | no |  | Facts about the entry. Never a password, a token or a typed login. |

**Indexes**

- `ix_audit_log_created_at`: btree (created_at DESC)
- `ix_audit_log_ip_created_at`: btree (ip, created_at DESC)

**Checks**

- `ck_audit_log_event`: (((event) = ANY ((ARRAY['sign_in', 'sign_in_failed', 'account_locked', 'sign_out', 'sign_out_everywhere', 'password_changed', 'account_created', 'account_changed', 'invite_sent', 'invite_used', 'account_deleted', 'account_restored']))))

### core.company_growth

One snapshot of a company's Core Signal numbers each Melbourne month, by its website (PLAN-V30): headcount now, 12 months ago and in Australia, job ads, and the whole kept record. Company numbers only, never a person.

| Column | Type | Null | Key | Note |
|---|---|---|---|---|
| `domain` | varchar(100) | no | PK |  |
| `month` | date | no | PK |  |
| `coresignal_id` | bigint | yes |  |  |
| `hubspot_company_id` | varchar(32) | yes | soft -> core.hubspot_companies.hubspot_id | a HubSpot record can be merged or deleted in HubSpot |
| `name` | varchar(200) | yes |  |  |
| `headcount` | integer | yes |  |  |
| `headcount_12m_ago` | integer | yes |  |  |
| `headcount_au` | integer | yes |  |  |
| `open_jobs` | integer | yes |  |  |
| `record` | jsonb | no |  |  |
| `purpose` | varchar(12) | no |  |  |
| `read_at` | timestamptz | no |  |  |

**Indexes**

- `ix_company_growth_coresignal_id`: btree (coresignal_id) WHERE (coresignal_id IS NOT NULL)
- `ix_company_growth_hubspot_company_id`: btree (hubspot_company_id) WHERE (hubspot_company_id IS NOT NULL)

**Checks**

- `ck_company_growth_counts`: ((((headcount IS NULL) OR (headcount >= 0)) AND ((headcount_12m_ago IS NULL) OR (headcount_12m_ago >= 0)) AND ((headcount_au IS NULL) OR (headcount_au >= 0)) AND ((open_jobs IS NULL) OR (open_jobs >= 0))))
- `ck_company_growth_month`: ((EXTRACT(day FROM month) = (1)))
- `ck_company_growth_purpose`: (((purpose) = ANY ((ARRAY['research', 'trigger', 'tracking', 'check', 'alerts', 'contacts']))))

### core.contact_clicks

The click log of Get email and Get phone (PLAN-V34): who asked, when, the project and its own reference (a lead's id), the company's name, the kind, how it went and the credits. A month's credits of each kind are counted from it for its cap. Never the email, the phone or the person's name.

| Column | Type | Null | Key | Note |
|---|---|---|---|---|
| `id` | bigint | no | PK |  |
| `at` | timestamptz | no |  |  |
| `user_id` | uuid | yes | FK -> core.users.id (set null) | Who asked. Empty where sign-in is off, or once removed. |
| `app` | varchar(40) | no |  |  |
| `ref` | varchar(80) | no |  | The project's own reference, like the lead's id. |
| `company` | varchar(200) | no |  |  |
| `kind` | varchar(8) | no |  |  |
| `status` | varchar(12) | no |  | asked (a phone's answer not in yet), found, none (nothing found) or failed. |
| `credits` | integer | no |  | What it cost: its price while asked, when found, or when it may have been charged; else 0. |

**Indexes**

- `ix_contact_clicks_kind_at`: btree (kind, at)

**Checks**

- `ck_contact_clicks_credits`: ((credits >= 0))
- `ck_contact_clicks_kind`: (((kind) = ANY ((ARRAY['email', 'phone']))))
- `ck_contact_clicks_status`: (((status) = ANY ((ARRAY['asked', 'found', 'none', 'failed']))))

### core.coresignal_calls

Every request to Core Signal, free or paid (PLAN-V30): when, why, what kind, its answer, the credits it was charged, the credits Core Signal said were left, the error in our own words and the run that asked. The month's credit budget is counted from it.

| Column | Type | Null | Key | Note |
|---|---|---|---|---|
| `id` | bigint | no | PK |  |
| `at` | timestamptz | no |  |  |
| `purpose` | varchar(12) | no |  |  |
| `kind` | varchar(12) | no |  |  |
| `status` | smallint | yes |  |  |
| `credits` | integer | no |  |  |
| `credits_left` | integer | yes |  |  |
| `error` | varchar(200) | yes |  |  |
| `run_id` | uuid | yes | soft -> core.runs.id | a log row outlives its run |
| `ms` | integer | yes |  |  |

**Indexes**

- `ix_coresignal_calls_at`: btree (at)
- `ix_coresignal_calls_run_id`: btree (run_id) WHERE (run_id IS NOT NULL)

**Checks**

- `ck_coresignal_calls_credits`: ((credits >= 0))
- `ck_coresignal_calls_credits_left`: (((credits_left IS NULL) OR (credits_left >= 0)))
- `ck_coresignal_calls_kind`: (((kind) = ANY ((ARRAY['search', 'enrich', 'collect', 'job_search', 'job_read', 'subscribe', 'contact']))))
- `ck_coresignal_calls_ms`: (((ms IS NULL) OR (ms >= 0)))
- `ck_coresignal_calls_purpose`: (((purpose) = ANY ((ARRAY['research', 'trigger', 'tracking', 'check', 'alerts', 'contacts']))))
- `ck_coresignal_calls_status`: (((status IS NULL) OR ((status >= 100) AND (status <= 599))))

### core.coresignal_changes

What changed at a company we follow (PLAN-V30 T2-3 and T2-5): Core Signal's change alerts as they come, and the monthly tracking's big moves. The company (website, Core Signal id, HubSpot id, or the project whose tick opens it), which fields changed, the numbers kept, and its big moves, which make "Jump on this now". Company numbers and job titles only, never a person.

| Column | Type | Null | Key | Note |
|---|---|---|---|---|
| `id` | bigint | no | PK |  |
| `received_at` | timestamptz | no |  |  |
| `coresignal_id` | bigint | yes |  |  |
| `domain` | varchar(100) | yes |  |  |
| `changed` | jsonb | no |  |  |
| `numbers` | jsonb | no |  |  |
| `handled_at` | timestamptz | yes |  |  |
| `note` | varchar(300) | yes |  |  |
| `source` | varchar(12) | no |  |  |
| `hubspot_company_id` | varchar(32) | yes | soft -> core.hubspot_companies.hubspot_id | the same reason |
| `app` | varchar(32) | yes |  |  |
| `name` | varchar(200) | yes |  |  |
| `link` | varchar(200) | yes |  |  |
| `moves` | jsonb | no |  |  |

**Indexes**

- `ix_coresignal_changes_coresignal_id`: btree (coresignal_id)
- `ix_coresignal_changes_domain`: btree (domain) WHERE (domain IS NOT NULL)
- `ix_coresignal_changes_hubspot_company_id`: btree (hubspot_company_id) WHERE (hubspot_company_id IS NOT NULL)
- `ix_coresignal_changes_moves`: btree (received_at) WHERE (moves <> '[]'::jsonb)
- `ix_coresignal_changes_waiting`: btree (received_at) WHERE (handled_at IS NULL)

**Checks**

- `ck_coresignal_changes_moves`: ((jsonb_typeof(moves) = 'array'))
- `ck_coresignal_changes_source`: (((source) = ANY ((ARRAY['alerts', 'tracking']))))

### core.hubspot_calls

(no description yet)

| Column | Type | Null | Key | Note |
|---|---|---|---|---|
| `hubspot_id` | varchar(32) | no | PK |  |
| `hubspot_company_id` | varchar(32) | yes |  |  |
| `hubspot_contact_id` | varchar(32) | yes |  |  |
| `called_at` | timestamptz | yes |  |  |
| `duration_seconds` | integer | yes |  |  |
| `outcome` | varchar(64) | yes |  |  |
| `title` | varchar(300) | yes |  |  |
| `note` | text | yes |  |  |
| `owner` | varchar(120) | yes |  |  |
| `owner_id` | varchar(32) | yes |  |  |
| `hubspot_url` | text | yes |  |  |
| `imported_at` | timestamptz | no |  |  |

**Indexes**

- `ix_hubspot_calls_company_called_at`: btree (hubspot_company_id, called_at DESC)
- `ix_hubspot_calls_contact`: btree (hubspot_contact_id)
- `ix_hubspot_calls_owner_called_at`: btree (owner_id, called_at DESC)

### core.hubspot_companies

Our copy of HubSpot's companies, from the sync (source api) or an export upload (source export).

| Column | Type | Null | Key | Note |
|---|---|---|---|---|
| `hubspot_id` | varchar(32) | no | PK |  |
| `name` | varchar(300) | no |  |  |
| `website` | varchar(300) | yes |  |  |
| `domain` | varchar(255) | yes |  |  |
| `phone` | varchar(64) | yes |  |  |
| `street` | varchar(300) | yes |  |  |
| `city` | varchar(120) | yes |  |  |
| `state` | varchar(3) | yes |  |  |
| `state_raw` | varchar(64) | yes |  | The state as typed in HubSpot. |
| `postal_code` | varchar(16) | yes |  |  |
| `country` | varchar(80) | yes |  |  |
| `industry` | varchar(120) | yes |  |  |
| `employees` | integer | yes |  |  |
| `linkedin_staff_au` | integer | yes |  |  |
| `offices_on_record` | text | yes |  |  |
| `lifecycle_stage` | varchar(64) | yes |  |  |
| `owner` | varchar(120) | yes |  |  |
| `created_in_hubspot` | date | yes |  |  |
| `last_contacted` | date | yes |  |  |
| `contacts_count` | integer | yes |  |  |
| `description` | text | yes |  |  |
| `linkedin_url` | text | yes |  |  |
| `hubspot_url` | text | yes |  |  |
| `source` | varchar(16) | no |  | "api" from the sync, "export" from an upload. |
| `imported_at` | timestamptz | no |  |  |
| `owner_id` | varchar(32) | yes | soft -> core.hubspot_owners.owner_id | HubSpot's owner list may lack an id, and one bad row must not stop a sync |
| `hubspot_updated_at` | timestamptz | yes |  |  |
| `last_activity` | timestamptz | yes |  | HubSpot's Last activity date. Never moves back; a call that lands moves it at once. |

**Indexes**

- `ix_hubspot_companies_domain`: btree (domain)

**Checks**

- `ck_hubspot_companies_source`: (((source) = ANY ((ARRAY['export', 'api']))))

### core.hubspot_contacts

(no description yet)

| Column | Type | Null | Key | Note |
|---|---|---|---|---|
| `hubspot_id` | varchar(32) | no | PK |  |
| `hubspot_company_id` | varchar(32) | yes |  |  |
| `first_name` | varchar(120) | yes |  |  |
| `last_name` | varchar(120) | yes |  |  |
| `name` | varchar(240) | no |  |  |
| `job_title` | varchar(200) | yes |  |  |
| `phone` | varchar(64) | yes |  |  |
| `mobile` | varchar(64) | yes |  |  |
| `email` | varchar(254) | yes |  |  |
| `last_activity` | timestamptz | yes |  |  |
| `hubspot_url` | text | yes |  |  |
| `hubspot_updated_at` | timestamptz | yes |  |  |
| `imported_at` | timestamptz | no |  |  |

**Indexes**

- `ix_hubspot_contacts_company`: btree (hubspot_company_id)
- `ix_hubspot_contacts_name`: btree (lower((name)::text))

### core.hubspot_deal_contacts

Which contacts are on each HubSpot deal: two ids, nothing else. Saved once the key may read contacts. A link goes with its deal (PLAN-V29).

| Column | Type | Null | Key | Note |
|---|---|---|---|---|
| `hubspot_deal_id` | varchar(32) | no | PK, FK -> core.hubspot_deals.hubspot_deal_id (cascade) |  |
| `hubspot_contact_id` | varchar(32) | no | PK, soft -> core.hubspot_contacts.hubspot_id | our copy of contacts is replaced at each sync, and needs the contacts scope |
| `synced_at` | timestamptz | no |  |  |

### core.hubspot_deal_stages

Every stage of every HubSpot deal pipeline, with its labels, its place and HubSpot's own closed flag. A deal is active when its stage isn't closed. The sync replaces them all each time (PLAN-V29).

| Column | Type | Null | Key | Note |
|---|---|---|---|---|
| `pipeline_id` | varchar(64) | no | PK |  |
| `stage_id` | varchar(64) | no | PK |  |
| `pipeline` | varchar(120) | no |  |  |
| `label` | varchar(120) | no |  |  |
| `display_order` | integer | no |  |  |
| `closed` | boolean | no |  |  |
| `synced_at` | timestamptz | no |  |  |

### core.hubspot_deals

HubSpot deals: the stage label, the pipeline, amount and close date, and for the Deals tab the time in stage, the last and next activity, the count of contacts and Contour's own fields (PLAN-V29).

| Column | Type | Null | Key | Note |
|---|---|---|---|---|
| `hubspot_deal_id` | varchar(32) | no | PK |  |
| `hubspot_company_id` | varchar(32) | no | FK -> core.hubspot_companies.hubspot_id (cascade) |  |
| `name` | varchar(300) | no |  |  |
| `stage` | varchar(64) | yes |  | The stage's label from its pipeline, never guessed from the id. |
| `amount_aud` | numeric(14,2) | yes |  |  |
| `close_date` | date | yes |  |  |
| `owner` | varchar(120) | yes |  |  |
| `created_in_hubspot` | date | yes |  |  |
| `last_contacted` | date | yes |  |  |
| `next_step` | text | yes |  |  |
| `hubspot_url` | text | yes |  |  |
| `stage_id` | varchar(64) | yes | soft -> core.hubspot_deal_stages.stage_id | with pipeline_id: a stage HubSpot removes must not stop a sync |
| `pipeline` | varchar(120) | yes |  |  |
| `owner_id` | varchar(32) | yes | soft -> core.hubspot_owners.owner_id | the same reason |
| `hubspot_updated_at` | timestamptz | yes |  |  |
| `source` | varchar(16) | no |  |  |
| `imported_at` | timestamptz | no |  |  |
| `pipeline_id` | varchar(64) | yes |  | With stage_id, finds the stage and its closed flag. |
| `stage_entered_at` | timestamptz | yes |  | When it entered its stage: its time in stage. |
| `last_activity` | timestamptz | yes |  |  |
| `next_activity_at` | timestamptz | yes |  |  |
| `contacts_count` | integer | yes |  |  |
| `custom_fields` | jsonb | no |  | Contour's own deal fields by our name, as HubSpot shows them. No email or phone number. |
| `field_changed_at` | jsonb | no |  | When HubSpot last changed the next step, overview, amount and close date. Times only. |

**Indexes**

- `ix_hubspot_deals_hubspot_company_id`: btree (hubspot_company_id)
- `ix_hubspot_deals_owner_id`: btree (owner_id)

**Checks**

- `ck_hubspot_deals_source`: (((source) = ANY ((ARRAY['export', 'api']))))

### core.hubspot_meeting_reads

One row for each read of HubSpot's meetings (the daily one, or a refresh): how it ended and how many changed. The 15-minute rule and the meetings' status read it.

| Column | Type | Null | Key | Note |
|---|---|---|---|---|
| `id` | integer | no | PK |  |
| `kind` | varchar(16) | no |  |  |
| `state` | varchar(16) | no |  |  |
| `sentence` | text | yes |  |  |
| `changed` | integer | no |  |  |
| `started_at` | timestamptz | no |  |  |
| `finished_at` | timestamptz | no |  |  |

**Indexes**

- `ix_hubspot_meeting_reads_started_at`: btree (started_at DESC)

**Checks**

- `ck_hubspot_meeting_reads_kind`: (((kind) = ANY ((ARRAY['full', 'changes']))))
- `ck_hubspot_meeting_reads_state`: (((state) = ANY ((ARRAY['done', 'waiting', 'failed']))))

### core.hubspot_meetings

Our copy of HubSpot's meetings from 90 days back to 60 days ahead (TBC): the company, the people as ids only, when, where, the outcome and the internal notes, with emails and phone numbers left out (PLAN-V17).

| Column | Type | Null | Key | Note |
|---|---|---|---|---|
| `hubspot_id` | varchar(32) | no | PK |  |
| `hubspot_company_id` | varchar(32) | yes | soft -> core.hubspot_companies.hubspot_id | a meeting's company may not be in our copy, and one must not stop a read |
| `more_companies` | boolean | no |  |  |
| `contact_ids` | varchar(32)[] | no |  |  |
| `owner_id` | varchar(32) | yes |  |  |
| `attendee_owner_ids` | varchar(32)[] | no |  | Contour's other people on it, as owner ids. |
| `title` | varchar(300) | no |  |  |
| `starts_at` | timestamptz | no |  |  |
| `ends_at` | timestamptz | yes |  |  |
| `where` | varchar(16) | no |  |  |
| `location` | text | yes |  |  |
| `outcome` | varchar(32) | yes |  |  |
| `notes` | text | yes |  |  |
| `hubspot_url` | text | yes |  |  |
| `hubspot_updated_at` | timestamptz | yes |  |  |
| `imported_at` | timestamptz | no |  |  |

**Indexes**

- `ix_hubspot_meetings_company_starts_at`: btree (hubspot_company_id, starts_at)
- `ix_hubspot_meetings_starts_at`: btree (starts_at)

**Checks**

- `ck_hubspot_meetings_where`: ((("where") = ANY ((ARRAY['online', 'in_person', 'unknown']))))

### core.hubspot_offices

One row per office of a HubSpot company. In HubSpot these are company fields, one group per city, so an office is replaced with its company.

| Column | Type | Null | Key | Note |
|---|---|---|---|---|
| `id` | integer | no | PK |  |
| `hubspot_company_id` | varchar(32) | no | FK -> core.hubspot_companies.hubspot_id (cascade) |  |
| `label` | varchar(64) | no |  |  |
| `level` | varchar(64) | yes |  |  |
| `street` | varchar(300) | yes |  |  |
| `city` | varchar(120) | yes |  |  |
| `postal_code` | varchar(16) | yes |  |  |
| `phone` | varchar(64) | yes |  |  |
| `last_moved` | date | yes |  |  |
| `lease_expiry` | date | yes |  |  |
| `linkedin_staff` | integer | yes |  |  |
| `office_m2` | numeric(10,1) | yes |  |  |
| `size_bracket` | varchar(32) | yes |  |  |
| `quality` | varchar(32) | yes |  |  |
| `staff_count_text` | varchar(64) | yes |  |  |

**Indexes**

- `ix_hubspot_offices_hubspot_company_id`: btree (hubspot_company_id)

### core.hubspot_owner_teams

The HubSpot team each owner is in, for Meetings' My team: ids and the team's name only. The sync replaces them all each time (PLAN-V18).

| Column | Type | Null | Key | Note |
|---|---|---|---|---|
| `owner_id` | varchar(32) | no | PK, soft -> core.hubspot_owners.owner_id | the same reason |
| `team_id` | varchar(32) | no | PK |  |
| `team_name` | varchar(200) | yes |  |  |
| `is_primary` | boolean | no |  |  |
| `synced_at` | timestamptz | no |  |  |

**Indexes**

- `ix_hubspot_owner_teams_team`: btree (team_id)

### core.hubspot_owners

HubSpot users who own records: the id and name only, never an email.

| Column | Type | Null | Key | Note |
|---|---|---|---|---|
| `owner_id` | varchar(32) | no | PK |  |
| `name` | varchar(200) | yes |  |  |
| `archived` | boolean | no |  |  |
| `synced_at` | timestamptz | no |  |  |

### core.hubspot_syncs

One row per HubSpot sync: full or changes only, what it read and saved, and any error. Only one can be running.

| Column | Type | Null | Key | Note |
|---|---|---|---|---|
| `id` | integer | no | PK |  |
| `mode` | varchar(16) | no |  |  |
| `trigger` | varchar(16) | no |  |  |
| `status` | varchar(16) | no |  |  |
| `changed_since` | timestamptz | yes |  |  |
| `companies_read` | integer | no |  |  |
| `deals_read` | integer | no |  |  |
| `owners_read` | integer | no |  |  |
| `companies_saved` | integer | no |  |  |
| `offices_saved` | integer | no |  |  |
| `deals_saved` | integer | no |  |  |
| `deals_skipped` | integer | no |  |  |
| `companies_removed` | integer | no |  |  |
| `deals_removed` | integer | no |  |  |
| `profiles_rebuilt` | integer | no |  |  |
| `error` | text | yes |  |  |
| `warnings` | jsonb | no |  |  |
| `started_at` | timestamptz | no |  |  |
| `finished_at` | timestamptz | yes |  |  |
| `heartbeat_at` | timestamptz | yes |  |  |
| `cancel_requested_at` | timestamptz | yes |  |  |
| `phase` | varchar(16) | yes |  |  |
| `people_saved` | integer | no |  |  |
| `profiles_done` | integer | no |  |  |
| `profiles_total` | integer | no |  |  |
| `profiles_skipped` | boolean | no |  |  |

**Indexes**

- `ix_hubspot_syncs_started_at`: btree (started_at DESC)
- `uq_hubspot_syncs_running`: unique btree (status) WHERE ((status)::text = 'running'::text)

**Checks**

- `ck_hubspot_syncs_finished`: ((((status) = 'running') = (finished_at IS NULL)))
- `ck_hubspot_syncs_mode`: (((mode) = ANY ((ARRAY['full', 'changes']))))
- `ck_hubspot_syncs_phase`: (((phase IS NULL) OR ((phase) = ANY ((ARRAY['reading', 'saving', 'people', 'profiles'])))))
- `ck_hubspot_syncs_status`: (((status) = ANY ((ARRAY['running', 'done', 'failed', 'interrupted', 'cancelled']))))
- `ck_hubspot_syncs_trigger`: (((trigger) = ANY ((ARRAY['command', 'website', 'startup', 'schedule']))))

### core.hubspot_writes

Every write to HubSpot a person asked for: the plan they saw, each step's result. The id is the write's key, so it is written once only.

| Column | Type | Null | Key | Note |
|---|---|---|---|---|
| `id` | uuid | no | PK |  |
| `app` | varchar(64) | no |  |  |
| `subject` | varchar(120) | no |  | What the write is about, like "lead:<id>". |
| `status` | varchar(16) | no |  |  |
| `plan` | jsonb | no |  |  |
| `result` | jsonb | no |  |  |
| `hubspot_company_id` | varchar(32) | yes |  |  |
| `hubspot_url` | text | yes |  |  |
| `error` | text | yes |  |  |
| `created_at` | timestamptz | no |  |  |
| `applied_at` | timestamptz | yes |  |  |
| `finished_at` | timestamptz | yes |  |  |

**Indexes**

- `ix_hubspot_writes_app_subject`: btree (app, subject)
- `ix_hubspot_writes_created_at`: btree (created_at DESC)
- `uq_hubspot_writes_writing`: unique btree (app, subject) WHERE ((status)::text = 'writing'::text)

**Checks**

- `ck_hubspot_writes_status`: (((status) = ANY ((ARRAY['previewed', 'writing', 'done', 'partial', 'failed', 'uncertain']))))

### core.memory

Saved notes with a vector, for finding similar companies (pgvector).

| Column | Type | Null | Key | Note |
|---|---|---|---|---|
| `id` | uuid | no | PK |  |
| `app` | varchar(64) | no |  |  |
| `kind` | varchar(32) | no |  |  |
| `subject` | varchar(300) | yes |  |  |
| `content` | text | no |  |  |
| `url` | text | yes |  |  |
| `source_date` | date | yes |  |  |
| `meta` | jsonb | no |  |  |
| `embedding` | vector(384) | no |  |  |
| `created_at` | timestamptz | no |  |  |

**Indexes**

- `ix_memory_app_kind`: btree (app, kind)
- `ix_memory_embedding`: hnsw (embedding vector_cosine_ops) WITH (m='16', ef_construction='64')
- `ix_memory_new_sign_for`: btree (((meta ->> 'new_sign_for'::text)), created_at DESC) WHERE (meta ? 'new_sign_for'::text)

**Checks**

- `ck_memory_kind`: (((kind) = ANY ((ARRAY['source_note', 'company_profile', 'lead_outcome', 'note']))))

### core.newsletter_items

Each item of a newsletter's RSS or Atom file (PLAN-V34): the outlet, title, link, date and a plain-text summary of at most 500 characters, kept once by its link, with when we read it and when Claude read its headline. Emails and phone numbers are hidden first.

| Column | Type | Null | Key | Note |
|---|---|---|---|---|
| `id` | uuid | no | PK |  |
| `outlet` | varchar(40) | no |  | The outlet's id in core/sources/newsletters/outlets.yaml. |
| `title` | text | no |  |  |
| `link` | text | no |  |  |
| `published_at` | timestamptz | yes |  |  |
| `summary` | text | no |  |  |
| `read_at` | timestamptz | no |  |  |
| `checked_at` | timestamptz | yes |  | When Claude read its headline for companies. Empty until then, so a missed item is read the next time. |

**Indexes**

- `ix_newsletter_items_outlet_read_at`: btree (outlet, read_at)
- `uq_newsletter_items_link`: unique btree (link)

**Checks**

- `ck_newsletter_items_link`: (((link ~ '^https?://') AND (char_length(link) <= 2000)))
- `ck_newsletter_items_summary`: ((char_length(summary) <= 500))
- `ck_newsletter_items_title`: (((char_length(title) >= 1) AND (char_length(title) <= 300)))

### core.property_lookups

When each tool was last asked about each company, what it said and how many records it gave. A lookup is reused for 30 days.

| Column | Type | Null | Key | Note |
|---|---|---|---|---|
| `source` | varchar(20) | no | PK |  |
| `company_key` | text | no | PK |  |
| `company` | text | no |  |  |
| `city` | text | yes |  |  |
| `status` | varchar(16) | no |  |  |
| `records` | integer | no |  |  |
| `looked_up_at` | timestamptz | no |  |  |
| `run_id` | uuid | yes |  |  |

**Checks**

- `ck_property_lookups_records`: ((records >= 0))
- `ck_property_lookups_source`: (((source) = ANY ((ARRAY['property_daily', 'arealytics']))))
- `ck_property_lookups_status`: (((status) = ANY ((ARRAY['found', 'not_found', 'error']))))

### core.property_records

Our copy of what Property Daily (or Arealytics) told us about a company's office: a lease, a move, a need for space or a fitout, with its link and date. Each fact is saved once. Since PLAN-V34 a record can also come from a newsletter (source newsletter, via rss).

| Column | Type | Null | Key | Note |
|---|---|---|---|---|
| `id` | uuid | no | PK |  |
| `source` | varchar(20) | no |  |  |
| `kind` | varchar(16) | no |  |  |
| `via` | varchar(16) | no |  |  |
| `company` | text | no |  |  |
| `company_key` | text | no |  |  |
| `city` | text | yes |  |  |
| `address` | text | yes |  |  |
| `building` | text | yes |  |  |
| `floor` | text | yes |  |  |
| `area_m2` | integer | yes |  |  |
| `lease_start` | date | yes |  |  |
| `lease_end` | date | yes |  |  |
| `happened_on` | date | yes |  |  |
| `published_on` | date | yes |  |  |
| `summary` | text | no |  |  |
| `url` | text | no |  |  |
| `ref` | varchar(64) | yes |  |  |
| `record_key` | varchar(64) | no |  |  |
| `read_at` | timestamptz | no |  |  |
| `created_at` | timestamptz | no |  |  |

**Indexes**

- `ix_property_records_company_key`: btree (company_key)
- `ix_property_records_via_read_at`: btree (via, read_at)
- `uq_property_records_record`: unique btree (source, record_key)

**Checks**

- `ck_property_records_area_m2`: (((area_m2 IS NULL) OR (area_m2 >= 0)))
- `ck_property_records_kind`: (((kind) = ANY ((ARRAY['lease', 'move', 'requirement', 'fitout', 'building', 'occupier', 'news']))))
- `ck_property_records_source`: (((source) = ANY ((ARRAY['property_daily', 'arealytics', 'newsletter']))))
- `ck_property_records_via`: (((via) = ANY ((ARRAY['feed', 'lease_endings', 'lookup', 'rss']))))

### core.run_events

The ordered event log of a run, which is what the live run page shows.

| Column | Type | Null | Key | Note |
|---|---|---|---|---|
| `run_id` | uuid | no | PK, FK -> core.runs.id (cascade) |  |
| `seq` | integer | no | PK |  |
| `type` | varchar(32) | no |  |  |
| `data` | jsonb | no |  |  |
| `created_at` | timestamptz | no |  |  |

### core.runs

One row per research run: its kind, status, settings, caps and cost.

| Column | Type | Null | Key | Note |
|---|---|---|---|---|
| `id` | uuid | no | PK |  |
| `app` | varchar(64) | no |  |  |
| `mode` | varchar(32) | no |  |  |
| `status` | varchar(16) | no |  |  |
| `params` | jsonb | no |  |  |
| `caps` | jsonb | no |  |  |
| `rules_version` | varchar(32) | no |  |  |
| `prompt_versions` | varchar(128) | no |  |  |
| `cost_usd` | numeric(12,6) | no |  |  |
| `web_searches` | integer | no |  |  |
| `claude_requests` | integer | no |  |  |
| `counts` | jsonb | no |  |  |
| `stop_reason` | varchar(120) | yes |  |  |
| `error` | text | yes |  |  |
| `error_id` | varchar(16) | yes |  |  |
| `idempotency_key` | varchar(64) | yes |  |  |
| `cancel_requested_at` | timestamptz | yes |  |  |
| `created_at` | timestamptz | no |  |  |
| `started_at` | timestamptz | yes |  |  |
| `finished_at` | timestamptz | yes |  |  |
| `schedule_id` | uuid | yes | FK -> core.schedules.id (set null) | The schedule that started the run. Empty when a person started it. |
| `started_by` | uuid | yes | FK -> core.users.id (set null) |  |
| `reset_at` | timestamptz | yes |  |  |
| `reset_by` | uuid | yes | FK -> core.users.id (set null) |  |
| `deleted_at` | timestamptz | yes |  |  |
| `deleted_by` | uuid | yes | FK -> core.users.id (set null) |  |

**Indexes**

- `ix_runs_app_created_at`: btree (app, created_at DESC)
- `ix_runs_started_by`: btree (started_by, created_at DESC)
- `ix_runs_status`: btree (status)
- `uq_runs_idempotency_key`: unique btree (idempotency_key) WHERE (idempotency_key IS NOT NULL)

**Checks**

- `ck_runs_status`: (((status) = ANY ((ARRAY['queued', 'running', 'done', 'failed', 'cancelled', 'interrupted']))))

### core.schedules

Jobs that start on their own: how often and when (in Melbourne time), whether each is on, when it runs next, and how the last start went. One row for each job.

| Column | Type | Null | Key | Note |
|---|---|---|---|---|
| `id` | uuid | no | PK |  |
| `project` | varchar(64) | no |  |  |
| `job` | varchar(64) | no |  | The job's name, like lead_finder.discovery. One schedule for each. |
| `name` | varchar(120) | no |  |  |
| `settings` | jsonb | no |  |  |
| `every` | integer | no |  |  |
| `unit` | varchar(8) | no |  |  |
| `weekday` | smallint | yes |  | 0 Monday to 6 Sunday. Set for a schedule in weeks, empty in days. |
| `at_time` | time without time zone | no |  | The wall clock in `timezone`: 7:00 stays 7:00 all year. |
| `timezone` | varchar(64) | no |  |  |
| `enabled` | boolean | no |  |  |
| `next_run_at` | timestamptz | yes |  | Set while the schedule is on, empty while it is off. |
| `last_run_at` | timestamptz | yes |  |  |
| `last_status` | varchar(16) | yes |  |  |
| `last_ref` | varchar(64) | yes |  | The run id or sync id the last start made, as text. |
| `last_error` | text | yes |  | Why the last start didn't happen, in plain words. |
| `created_at` | timestamptz | no |  |  |
| `updated_at` | timestamptz | no |  |  |

**Indexes**

- `ix_schedules_due`: btree (next_run_at) WHERE enabled
- `uq_schedules_job`: unique btree (job)

**Checks**

- `ck_schedules_every`: ((every >= 1))
- `ck_schedules_last_status`: (((last_status IS NULL) OR ((last_status) = ANY ((ARRAY['starting', 'started', 'skipped', 'failed'])))))
- `ck_schedules_next_run`: ((enabled = (next_run_at IS NOT NULL)))
- `ck_schedules_unit`: (((unit) = ANY ((ARRAY['days', 'weeks']))))
- `ck_schedules_weekday`: ((((unit) = 'weeks') = (weekday IS NOT NULL)))
- `ck_schedules_weekday_range`: (((weekday IS NULL) OR ((weekday >= 0) AND (weekday <= 6))))

### core.searches

The search log: every Claude request, with its tokens, sources and cost.

| Column | Type | Null | Key | Note |
|---|---|---|---|---|
| `id` | uuid | no | PK |  |
| `app` | varchar(64) | no |  |  |
| `job_id` | uuid | yes |  |  |
| `subject` | varchar(300) | yes |  |  |
| `step` | varchar(64) | no |  |  |
| `model` | varchar(64) | no |  |  |
| `prompt_version` | varchar(64) | yes |  |  |
| `queries` | jsonb | no |  |  |
| `sources` | jsonb | no |  |  |
| `web_searches` | integer | no |  |  |
| `web_fetches` | integer | no |  |  |
| `input_tokens` | integer | no |  |  |
| `output_tokens` | integer | no |  |  |
| `cache_read_tokens` | integer | no |  |  |
| `cache_write_tokens` | integer | no |  |  |
| `cost_usd` | numeric(12,6) | no |  |  |
| `stop_reason` | varchar(32) | yes |  |  |
| `answer_ok` | boolean | no |  |  |
| `request_id` | varchar(128) | yes |  |  |
| `note` | text | yes |  |  |
| `created_at` | timestamptz | no |  |  |
| `run_id` | uuid | yes | soft -> core.runs.id |  |
| `user_id` | uuid | yes | FK -> core.users.id (set null) |  |
| `duration_ms` | integer | yes |  |  |
| `effort` | varchar(16) | yes |  |  |

**Indexes**

- `ix_searches_created_at`: btree (created_at)
- `ix_searches_job_id`: btree (job_id)
- `ix_searches_run_id`: btree (run_id)
- `ix_searches_subject`: btree (subject)
- `ix_searches_user_id_created_at`: btree (user_id, created_at DESC) WHERE (user_id IS NOT NULL)

### core.sessions

One row for each signed-in browser. Only a hash of the cookie's token is kept, so a copy of the database can't be used to sign in.

| Column | Type | Null | Key | Note |
|---|---|---|---|---|
| `id` | uuid | no | PK |  |
| `token_hash` | varchar(64) | no |  | SHA-256 (hex) of the random token in the cookie. Never the token. |
| `user_id` | uuid | no | FK -> core.users.id (cascade) |  |
| `created_at` | timestamptz | no |  |  |
| `last_seen_at` | timestamptz | no |  |  |
| `expires_at` | timestamptz | no |  | The longest it lasts: 12 hours, or 14 days if kept signed in. |
| `remember` | boolean | no |  | Keep me signed in. Such a session has no idle limit. |
| `ip` | varchar(45) | yes |  |  |
| `user_agent` | varchar(300) | yes |  |  |
| `ended_at` | timestamptz | yes |  |  |

**Indexes**

- `ix_sessions_user_open`: btree (user_id) WHERE (ended_at IS NULL)
- `uq_sessions_token_hash`: unique btree (token_hash)

**Checks**

- `ck_sessions_token_hash`: (((token_hash) ~ '^[0-9a-f]{64}$'))

### core.settings

The settings changed on the Settings page: a key and a JSON value.

| Column | Type | Null | Key | Note |
|---|---|---|---|---|
| `key` | varchar(64) | no | PK |  |
| `value` | jsonb | no |  |  |
| `updated_at` | timestamptz | no |  |  |

### core.source_reads

One row for every page a tool served us: the kind of page, when, how it went and how long it took. Never the page itself. It counts the pages of a day and of a run.

| Column | Type | Null | Key | Note |
|---|---|---|---|---|
| `id` | bigint | no | PK |  |
| `source` | varchar(20) | no |  |  |
| `kind` | varchar(24) | no |  |  |
| `at` | timestamptz | no |  |  |
| `ok` | boolean | no |  |  |
| `outcome` | varchar(16) | no |  |  |
| `ms` | integer | no |  |  |
| `run_id` | uuid | yes |  |  |

**Indexes**

- `ix_source_reads_run_id`: btree (run_id) WHERE (run_id IS NOT NULL)
- `ix_source_reads_source_at`: btree (source, at)

**Checks**

- `ck_source_reads_ms`: ((ms >= 0))
- `ck_source_reads_outcome`: (((outcome) = ANY ((ARRAY['ok', 'not_found', 'signin_page', 'signin_failed', 'signin_twice', 'captcha', 'lockout', 'forbidden', 'rate_limited', 'timeout', 'error']))))
- `ck_source_reads_source`: (((source) = ANY ((ARRAY['property_daily', 'arealytics']))))

### core.source_state

One row for each tool: a 24-hour pause after a block and why, the last problem, and the last good sign-in.

| Column | Type | Null | Key | Note |
|---|---|---|---|---|
| `source` | varchar(20) | no | PK |  |
| `paused_until` | timestamptz | yes |  |  |
| `pause_reason` | varchar(16) | yes |  |  |
| `last_problem` | varchar(16) | yes |  |  |
| `last_problem_at` | timestamptz | yes |  |  |
| `signed_in_at` | timestamptz | yes |  |  |
| `updated_at` | timestamptz | no |  |  |

**Checks**

- `ck_source_state_last_problem`: (((last_problem IS NULL) OR ((last_problem) = ANY ((ARRAY['ok', 'not_found', 'signin_page', 'signin_failed', 'signin_twice', 'captcha', 'lockout', 'forbidden', 'rate_limited', 'timeout', 'error'])))))
- `ck_source_state_pause_reason`: (((pause_reason IS NULL) OR ((pause_reason) = ANY ((ARRAY['ok', 'not_found', 'signin_page', 'signin_failed', 'signin_twice', 'captcha', 'lockout', 'forbidden', 'rate_limited', 'timeout', 'error'])))))
- `ck_source_state_source`: (((source) = ANY ((ARRAY['property_daily', 'arealytics']))))

### core.user_prefs

Each person's own choices, one row a person and key, like the dashboard that opens first for them (PLAN-V30). They go with the person.

| Column | Type | Null | Key | Note |
|---|---|---|---|---|
| `user_id` | uuid | no | PK, FK -> core.users.id (cascade) |  |
| `key` | varchar(64) | no | PK |  |
| `value` | jsonb | no |  |  |
| `updated_at` | timestamptz | no |  |  |

### core.users

The people who may sign in: the login names, the password's argon2id hash, and the count of wrong tries and the lock. Since PLAN-V37, an invite's code as a hash with an encrypted copy, and when a person was deleted and by whom (hidden, record kept).

| Column | Type | Null | Key | Note |
|---|---|---|---|---|
| `id` | uuid | no | PK |  |
| `email` | varchar(254) | no |  | Saved in lower case, so it is compared in lower case. |
| `username` | varchar(64) | yes |  | Lower case, no @, or empty. A second way to sign in. |
| `name` | varchar(120) | no |  |  |
| `role` | varchar(16) | no |  |  |
| `password_hash` | text | no |  | argon2id, with its own settings in the text. Never the password. |
| `password_changed_at` | timestamptz | no |  |  |
| `active` | boolean | no |  |  |
| `failed_attempts` | integer | no |  | Wrong tries in a row. A right password sets it back to 0. |
| `locked_until` | timestamptz | yes |  | No sign-in before this time: a growing wait, then 15 minutes. |
| `created_at` | timestamptz | no |  |  |
| `last_signed_in_at` | timestamptz | yes |  |  |
| `apps` | varchar(64)[] | no |  |  |
| `hubspot_owner_id` | varchar(32) | yes |  |  |
| `hubspot_owner_matched_by` | varchar(16) | yes |  |  |
| `position` | varchar(80) | yes |  |  |
| `features` | varchar(64)[] | no |  |  |
| `no_hubspot_user` | boolean | no |  |  |
| `live_voice` | boolean | no |  |  |
| `expires_at` | timestamptz | yes |  |  |
| `shown_password` | text | yes |  |  |
| `weekly_report` | boolean | no |  |  |
| `invite_hash` | varchar(64) | yes |  |  |
| `invite_sealed` | text | yes |  |  |
| `invite_sent_at` | timestamptz | yes |  |  |
| `invite_ends_at` | timestamptz | yes |  |  |
| `invite_send_failed` | boolean | no |  |  |
| `deleted_at` | timestamptz | yes |  |  |
| `deleted_by` | uuid | yes | FK -> core.users.id (set null) |  |
| `department` | varchar(32) | yes |  |  |

**Indexes**

- `ix_users_one_platform_admin`: unique btree (role) WHERE ((role)::text = 'platform_admin'::text)
- `uq_users_email`: unique btree (email)
- `uq_users_invite_hash`: unique btree (invite_hash)
- `uq_users_username`: unique btree (username)

**Checks**

- `ck_users_email`: ((((email) = lower(btrim((email)))) AND (POSITION(('@') IN (email)) > 1)))
- `ck_users_failed_attempts`: ((failed_attempts >= 0))
- `ck_users_hubspot_owner_link`: (((hubspot_owner_id IS NULL) = (hubspot_owner_matched_by IS NULL)))
- `ck_users_hubspot_owner_matched_by`: (((hubspot_owner_matched_by IS NULL) OR ((hubspot_owner_matched_by) = ANY ((ARRAY['email', 'person'])))))
- `ck_users_invite_ends`: (((invite_hash IS NULL) = (invite_ends_at IS NULL)))
- `ck_users_invite_hash`: (((invite_hash IS NULL) OR ((invite_hash) ~ '^[0-9a-f]{64}$')))
- `ck_users_role`: (((role) = ANY ((ARRAY['platform_admin', 'admin', 'staff', 'viewer']))))
- `ck_users_username`: (((username IS NULL) OR ((username) ~ '^[a-z0-9][a-z0-9._-]{2,63}$')))

## Tables in lead_finder

The Lead Finder only.

### lead_finder.coresignal_details

Core Signal's growth numbers for a company, by its website (PLAN-V29 T2-3): the headcount now and 12 months before, and the job ads open, saved so a company is paid for once a month. Counts and a company name only.

| Column | Type | Null | Key | Note |
|---|---|---|---|---|
| `domain` | varchar(100) | no | PK |  |
| `details` | jsonb | no |  |  |
| `fetched_at` | timestamptz | no |  |  |

### lead_finder.leads

One row per researched company. `card` holds the whole lead card. The other columns are copies, for filtering and sorting.

| Column | Type | Null | Key | Note |
|---|---|---|---|---|
| `id` | uuid | no | PK |  |
| `company` | varchar(300) | no |  |  |
| `city` | varchar(120) | yes |  |  |
| `result` | varchar(32) | no |  |  |
| `score` | integer | no |  |  |
| `status` | varchar(16) | no |  |  |
| `hubspot_status` | varchar(32) | no |  |  |
| `hubspot_id` | varchar(32) | yes | soft -> core.hubspot_companies.hubspot_id | by design: a HubSpot record can be merged or deleted in HubSpot |
| `card` | jsonb | no |  | Everything on the lead card: facts, sources and rule checks. |
| `cost_usd` | numeric(12,6) | no |  |  |
| `web_searches` | integer | no |  |  |
| `rules_version` | varchar(32) | no |  |  |
| `prompt_version` | varchar(64) | no |  |  |
| `created_at` | timestamptz | no |  |  |
| `run_id` | uuid | yes | FK -> core.runs.id (set null) |  |
| `origin` | varchar(16) | no |  |  |
| `is_test` | boolean | no |  |  |
| `company_key` | varchar(300) | no |  |  |
| `domain` | varchar(255) | yes |  |  |
| `suburb` | varchar(120) | yes |  |  |
| `industry` | varchar(120) | yes |  |  |
| `industry_group` | varchar(120) | yes |  |  |
| `staff_in_city` | integer | yes |  |  |
| `office_m2` | integer | yes |  |  |
| `office_m2_estimated` | boolean | no |  |  |
| `trigger_id` | varchar(64) | yes |  |  |
| `trigger_ids` | text[] | no |  |  |
| `trigger_date` | date | yes |  |  |
| `contact_role` | varchar(200) | yes |  |  |
| `reject_reason` | text | yes |  |  |
| `note` | text | yes |  |  |
| `useful` | boolean | yes |  |  |
| `updated_at` | timestamptz | no |  |  |
| `score_checked` | integer | yes |  |  |
| `reject_note` | text | yes |  |  |
| `tier` | varchar(8) | yes |  |  |
| `confidence` | varchar(8) | yes |  |  |
| `useful_reason` | text | yes |  |  |
| `reset_at` | timestamptz | yes |  |  |
| `deleted_at` | timestamptz | yes |  |  |
| `deleted_by` | uuid | yes | FK -> core.users.id (set null) |  |
| `found_by` | jsonb | yes |  | What found the lead (PLAN-V34): the way in, the sign or industry, the place and the search log's job id. Empty for an older lead. |

**Indexes**

- `ix_leads_city`: btree (city)
- `ix_leads_company`: btree (company)
- `ix_leads_company_key`: btree (company_key)
- `ix_leads_confidence`: btree (confidence)
- `ix_leads_created_at`: btree (created_at DESC)
- `ix_leads_domain`: btree (domain)
- `ix_leads_hubspot_status`: btree (hubspot_status)
- `ix_leads_result`: btree (result)
- `ix_leads_run_id`: btree (run_id)
- `ix_leads_tier`: btree (tier)
- `ix_leads_trigger_ids`: gin (trigger_ids)
- `uq_leads_run_id_company_key`: unique btree (run_id, company_key) WHERE (run_id IS NOT NULL)

**Checks**

- `ck_leads_found_by`: (((found_by IS NULL) OR (jsonb_typeof(found_by) = 'object')))
- `ck_leads_origin`: (((origin) = ANY ((ARRAY['typed', 'web', 'hubspot']))))
- `ck_leads_reject_reason`: (((reject_reason IS NULL) OR (reject_reason = ANY (ARRAY['too_small', 'wrong_industry', 'already_talking', 'bad_timing', 'not_a_real_sign', 'other']))))
- `ck_leads_status`: (((status) = ANY ((ARRAY['new', 'watching', 'rejected', 'sent']))))
- `ck_leads_useful_reason`: (((useful_reason IS NULL) OR (useful_reason = ANY (ARRAY['too_small', 'wrong_industry', 'already_talking', 'bad_timing', 'not_a_real_sign', 'past_stage', 'competitor', 'other']))))
- `ck_leads_useful_reason_needs_no`: (((useful_reason IS NULL) OR (useful IS FALSE)))

### lead_finder.rivals

Rivals of a good lead in a booming industry, to research in a later run (PLAN-V9 B5).

| Column | Type | Null | Key | Note |
|---|---|---|---|---|
| `id` | uuid | no | PK |  |
| `lead_id` | uuid | no | FK -> lead_finder.leads.id (cascade) |  |
| `lead_company` | varchar(300) | no |  |  |
| `name` | varchar(300) | no |  |  |
| `company_key` | varchar(300) | no |  |  |
| `website` | varchar(255) | yes |  |  |
| `city` | varchar(120) | no |  |  |
| `url` | text | no |  |  |
| `why` | text | no |  |  |
| `status` | varchar(16) | no |  |  |
| `run_id` | uuid | yes | FK -> core.runs.id (set null) |  |
| `found_at` | timestamptz | no |  |  |
| `decided_at` | timestamptz | yes |  |  |

**Indexes**

- `ix_rivals_pending`: btree (city, found_at) WHERE ((status)::text = 'pending'::text)
- `uq_rivals_lead_id_company_key`: unique btree (lead_id, company_key)

**Checks**

- `ck_rivals_status`: (((status) = ANY ((ARRAY['pending', 'used', 'skipped']))))

### lead_finder.signalhire_details

Signal Hire's company record, saved so a company is paid for once a month.

| Column | Type | Null | Key | Note |
|---|---|---|---|---|
| `signalhire_id` | bigint | no | PK |  |
| `slug` | varchar(100) | no |  |  |
| `details` | jsonb | no |  |  |
| `fetched_at` | timestamptz | no |  |  |

**Indexes**

- `ix_signalhire_details_slug`: btree (slug)

## Tables in langgraph

LangGraph's own checkpoint tables. LangGraph creates and updates them, not our migrations.

### langgraph.checkpoint_blobs

Large values that belong to a checkpoint.

| Column | Type | Null | Key | Note |
|---|---|---|---|---|
| `thread_id` | text | no | PK |  |
| `checkpoint_ns` | text | no | PK |  |
| `channel` | text | no | PK |  |
| `version` | text | no | PK |  |
| `type` | text | no |  |  |
| `blob` | bytea | yes |  |  |

**Indexes**

- `checkpoint_blobs_thread_id_idx`: btree (thread_id)

### langgraph.checkpoint_migrations

The version of LangGraph's own tables.

| Column | Type | Null | Key | Note |
|---|---|---|---|---|
| `v` | integer | no | PK |  |

### langgraph.checkpoint_writes

The pending writes of a checkpoint step.

| Column | Type | Null | Key | Note |
|---|---|---|---|---|
| `thread_id` | text | no | PK |  |
| `checkpoint_ns` | text | no | PK |  |
| `checkpoint_id` | text | no | PK |  |
| `task_id` | text | no | PK |  |
| `idx` | integer | no | PK |  |
| `channel` | text | no |  |  |
| `type` | text | yes |  |  |
| `blob` | bytea | no |  |  |
| `task_path` | text | no |  |  |

**Indexes**

- `checkpoint_writes_thread_id_idx`: btree (thread_id)

### langgraph.checkpoints

A saved point in a run's graph, so a stopped run can continue.

| Column | Type | Null | Key | Note |
|---|---|---|---|---|
| `thread_id` | text | no | PK |  |
| `checkpoint_ns` | text | no | PK |  |
| `checkpoint_id` | text | no | PK |  |
| `parent_checkpoint_id` | text | yes |  |  |
| `type` | text | yes |  |  |
| `checkpoint` | jsonb | no |  |  |
| `metadata` | jsonb | no |  |  |

**Indexes**

- `checkpoints_thread_id_idx`: btree (thread_id)

## Tables in calendar



### calendar.bookings

One row per client meeting booked here (PLAN-V35 Part 6): who booked it, from where, Outlook's event, HubSpot's meeting and write, the company, deal and contact (ids and names, never the guest's email), the times, the place, what it is about and where an online one is held (PLAN-V41), its status, the pre-read and the follow-up's state.

| Column | Type | Null | Key | Note |
|---|---|---|---|---|
| `id` | uuid | no | PK |  |
| `user_id` | uuid | yes | FK -> core.users.id (set null) |  |
| `source` | varchar(16) | no |  |  |
| `source_ref` | varchar(80) | yes |  |  |
| `send_key` | varchar(80) | no |  |  |
| `status` | varchar(16) | no |  |  |
| `title` | varchar(300) | no |  |  |
| `starts_at` | timestamptz | no |  |  |
| `ends_at` | timestamptz | no |  |  |
| `time_zone` | varchar(64) | no |  |  |
| `place_kind` | varchar(16) | no |  |  |
| `place` | text | yes |  |  |
| `outlook_event_id` | text | yes |  |  |
| `outlook_link` | text | yes |  |  |
| `hubspot_company_id` | varchar(32) | yes |  |  |
| `hubspot_deal_id` | varchar(32) | yes |  |  |
| `hubspot_contact_id` | varchar(32) | yes |  |  |
| `company_name` | varchar(300) | yes |  |  |
| `contact_name` | varchar(240) | yes |  |  |
| `hubspot_state` | varchar(16) | no |  |  |
| `hubspot_meeting_id` | varchar(32) | yes |  |  |
| `hubspot_write_id` | uuid | yes |  |  |
| `meeting_form_id` | uuid | yes |  |  |
| `follow_up` | varchar(16) | no |  |  |
| `pending_change` | jsonb | yes |  |  |
| `last_change_key` | varchar(80) | yes |  |  |
| `error` | text | yes |  |  |
| `cancelled_at` | timestamptz | yes |  |  |
| `created_at` | timestamptz | no |  |  |
| `updated_at` | timestamptz | no |  |  |
| `about` | text | yes |  |  |
| `about_in_invite` | boolean | no |  | What it's about went in the Outlook invite too. |
| `online_with` | varchar(16) | yes |  | teams, zoom or meet. Empty: not online, or not said. |
| `join_url` | text | yes |  | The link to join. Only the person who booked it is shown it. |

**Indexes**

- `ix_bookings_company_starts_at`: btree (hubspot_company_id, starts_at)
- `ix_bookings_hubspot_meeting`: btree (hubspot_meeting_id) WHERE (hubspot_meeting_id IS NOT NULL)
- `ix_bookings_user_starts_at`: btree (user_id, starts_at)
- `ux_bookings_user_send_key`: unique btree (user_id, send_key)

**Checks**

- `ck_bookings_about`: ((char_length(about) <= 1000))
- `ck_bookings_ends_after_start`: ((ends_at > starts_at))
- `ck_bookings_follow_up`: (((follow_up) = ANY ((ARRAY['none', 'asked', 'done', 'skipped']))))
- `ck_bookings_hubspot_state`: (((hubspot_state) = ANY ((ARRAY['off', 'waiting', 'done', 'failed']))))
- `ck_bookings_join_url`: (((join_url IS NULL) OR ("left"(join_url, 8) = 'https://')))
- `ck_bookings_online_with`: (((online_with IS NULL) OR ((online_with) = ANY ((ARRAY['teams', 'zoom', 'meet'])))))
- `ck_bookings_place_kind`: (((place_kind) = ANY ((ARRAY['their_office', 'our_office', 'online', 'other']))))
- `ck_bookings_source`: (((source) = ANY ((ARRAY['assistant', 'call_prep', 'call_note', 'calendar']))))
- `ck_bookings_status`: (((status) = ANY ((ARRAY['sending', 'booked', 'moved', 'cancelled', 'failed']))))

### calendar.connections

One row per person who connected their Outlook calendar (PLAN-V35 Part 6): who they are at Microsoft, their tokens (locked text, never shown), when the access token runs out, their time zone, whether it can make Teams meetings (PLAN-V41) and the last error. Also a sign-in on its way: the hash of its single-use state and of its browser's mark, for 10 minutes.

| Column | Type | Null | Key | Note |
|---|---|---|---|---|
| `user_id` | uuid | no | PK, FK -> core.users.id (cascade) |  |
| `status` | varchar(16) | no |  |  |
| `email` | varchar(254) | yes |  |  |
| `microsoft_id` | varchar(64) | yes |  |  |
| `access_token` | text | yes |  |  |
| `refresh_token` | text | yes |  |  |
| `expires_at` | timestamptz | yes |  |  |
| `time_zone` | varchar(64) | no |  |  |
| `last_error` | text | yes |  |  |
| `last_error_at` | timestamptz | yes |  |  |
| `connected_at` | timestamptz | yes |  |  |
| `state_hash` | varchar(64) | yes |  |  |
| `state_browser_hash` | varchar(64) | yes |  |  |
| `state_verifier` | text | yes |  |  |
| `state_expires_at` | timestamptz | yes |  |  |
| `created_at` | timestamptz | no |  |  |
| `updated_at` | timestamptz | no |  |  |
| `teams_ok` | boolean | yes |  | It can make Teams meetings. Empty: not known yet. |
| `teams_checked_at` | timestamptz | yes |  |  |

**Indexes**

- `ux_connections_state_hash`: unique btree (state_hash) WHERE (state_hash IS NOT NULL)

**Checks**

- `ck_connections_status`: (((status) = ANY ((ARRAY['connecting', 'connected', 'reconnect']))))
- `ck_connections_teams_ok`: (((teams_ok IS NULL) OR (teams_checked_at IS NOT NULL)))

## Tables in companies



### companies.account_news

What the monthly scan's news check found for one HubSpot company in one month (PLAN-V29): each item's kind, words, day, link and strength, and what the check cost. A company is checked once a month. No email address or phone number.

| Column | Type | Null | Key | Note |
|---|---|---|---|---|
| `id` | uuid | no | PK |  |
| `month` | date | no |  |  |
| `hubspot_id` | varchar(32) | no | soft -> core.hubspot_companies.hubspot_id | the same reason |
| `items` | jsonb | no |  |  |
| `answered` | boolean | no |  |  |
| `cost_usd` | numeric(12,6) | no |  |  |
| `checked_at` | timestamptz | no |  |  |

**Indexes**

- `ux_account_news_month_company`: unique btree (month, hubspot_id)

**Checks**

- `ck_account_news_cost`: ((cost_usd >= (0)))
- `ck_account_news_items`: ((jsonb_typeof(items) = 'array'))

### companies.account_picks

Each HubSpot owner's companies most worth a call in a month (PLAN-V29), ranked from 1, with the score, Jump on this now, and the reasons with their sources and links.

| Column | Type | Null | Key | Note |
|---|---|---|---|---|
| `id` | uuid | no | PK |  |
| `month` | date | no |  |  |
| `owner_id` | varchar(32) | no | soft -> core.hubspot_owners.owner_id | the same reason |
| `hubspot_id` | varchar(32) | no | soft -> core.hubspot_companies.hubspot_id | the same reason |
| `company_name` | varchar(300) | no |  |  |
| `rank` | integer | no |  |  |
| `score` | integer | no |  |  |
| `jump` | boolean | no |  |  |
| `reasons` | jsonb | no |  |  |
| `created_at` | timestamptz | no |  |  |

**Indexes**

- `ux_account_picks_company`: unique btree (owner_id, month, hubspot_id)
- `ux_account_picks_rank`: unique btree (owner_id, month, rank)

**Checks**

- `ck_account_picks_rank`: ((rank >= 1))
- `ck_account_picks_reasons`: ((jsonb_typeof(reasons) = 'array'))

### companies.account_scans

My accounts' monthly scan (PLAN-V29), one row a month: running, done, stopped or failed, how far its news pass got, how many people, companies and picks, and what the month's news checks cost under which cap.

| Column | Type | Null | Key | Note |
|---|---|---|---|---|
| `id` | uuid | no | PK |  |
| `month` | date | no |  |  |
| `status` | varchar(16) | no |  |  |
| `news` | varchar(16) | yes |  |  |
| `owners` | integer | no |  |  |
| `owner_ids` | jsonb | no |  |  |
| `companies` | integer | no |  |  |
| `picks` | integer | no |  |  |
| `news_planned` | integer | no |  |  |
| `news_checked` | integer | no |  |  |
| `news_unknown` | integer | no |  |  |
| `cost_usd` | numeric(12,6) | no |  |  |
| `cap_usd` | numeric(12,2) | no |  |  |
| `error` | text | yes |  |  |
| `started_at` | timestamptz | no |  |  |
| `finished_at` | timestamptz | yes |  |  |

**Indexes**

- `uq_account_scans_month`: unique btree (month)

**Checks**

- `ck_account_scans_counts`: (((owners >= 0) AND (companies >= 0) AND (picks >= 0) AND (news_planned >= 0) AND (news_checked >= 0) AND (news_unknown >= 0)))
- `ck_account_scans_error`: ((((status) = ANY ((ARRAY['stopped', 'failed']))) = (error IS NOT NULL)))
- `ck_account_scans_finished_at`: ((((status) = 'running') = (finished_at IS NULL)))
- `ck_account_scans_money`: (((cost_usd >= (0)) AND (cap_usd >= (0))))
- `ck_account_scans_news`: (((news IS NULL) OR ((news) = ANY ((ARRAY['checked', 'names_off', 'cap', 'daily_limit', 'claude_off'])))))
- `ck_account_scans_owner_ids`: ((jsonb_typeof(owner_ids) = 'array'))
- `ck_account_scans_status`: (((status) = ANY ((ARRAY['running', 'done', 'stopped', 'failed']))))

### companies.call_notes

(no description yet)

| Column | Type | Null | Key | Note |
|---|---|---|---|---|
| `id` | uuid | no | PK |  |
| `made_by` | uuid | yes | FK -> core.users.id (set null) |  |
| `idempotency_key` | varchar(64) | yes |  |  |
| `company_key` | varchar(64) | yes |  |  |
| `company_name` | varchar(300) | yes |  |  |
| `contact_id` | varchar(32) | yes |  |  |
| `person_name` | varchar(240) | yes |  |  |
| `person_title` | varchar(200) | yes |  |  |
| `prep_id` | uuid | yes | FK -> companies.preps.id (set null) |  |
| `text` | text | no |  |  |
| `source` | varchar(16) | no |  |  |
| `called_at` | timestamptz | no |  |  |
| `status` | varchar(16) | no |  |  |
| `sorted_by` | varchar(8) | no |  |  |
| `sorted` | jsonb | yes |  |  |
| `card` | jsonb | no |  |  |
| `left_out` | boolean | no |  |  |
| `cost_usd` | numeric(10,6) | no |  |  |
| `write_id` | uuid | yes | FK -> core.hubspot_writes.id (set null) |  |
| `hubspot_url` | varchar(500) | yes |  |  |
| `error` | text | yes |  |  |
| `created_at` | timestamptz | no |  |  |
| `updated_at` | timestamptz | no |  |  |
| `sorted_at` | timestamptz | yes |  |  |
| `confirmed_at` | timestamptz | yes |  |  |
| `finished_at` | timestamptz | yes |  |  |
| `meeting_id` | varchar(32) | yes |  |  |
| `company_heard` | varchar(120) | yes |  |  |
| `stage` | integer | yes |  |  |

**Indexes**

- `ix_call_notes_company`: btree (company_key, created_at DESC)
- `ix_call_notes_made_by_called_at`: btree (made_by, called_at DESC)
- `ix_call_notes_made_by_status`: btree (made_by, status, created_at DESC)
- `ix_call_notes_meeting`: btree (meeting_id)
- `ux_call_notes_idempotency`: unique btree (COALESCE(made_by, '00000000-0000-0000-0000-000000000000'::uuid), idempotency_key) WHERE (idempotency_key IS NOT NULL)

**Checks**

- `ck_call_notes_company`: (((((status) = 'needs_company') AND (company_key IS NULL) AND (company_name IS NULL) AND (company_heard IS NOT NULL)) OR (((status) <> 'needs_company') AND (company_key IS NOT NULL) AND (company_name IS NOT NULL))))
- `ck_call_notes_sorted_by`: (((sorted_by) = ANY ((ARRAY['ai', 'person']))))
- `ck_call_notes_source`: (((source) = ANY ((ARRAY['mic', 'typed', 'transcript']))))
- `ck_call_notes_status`: (((status) = ANY ((ARRAY['needs_company', 'sorting', 'to_confirm', 'sending', 'logged', 'partial', 'failed', 'uncertain']))))

### companies.call_picks

Each person's first calls for a day (PLAN-V35): code's candidates, the three picked with why now and a first line, whether AI or code wrote them, and the cost. One a person and day, written by the morning job, so Today only reads it.

| Column | Type | Null | Key | Note |
|---|---|---|---|---|
| `id` | uuid | no | PK |  |
| `user_id` | uuid | no | FK -> core.users.id (cascade) |  |
| `day` | date | no |  |  |
| `status` | varchar(16) | no |  |  |
| `candidates` | jsonb | no |  |  |
| `picks` | jsonb | no |  |  |
| `facts` | jsonb | no |  |  |
| `ai_written` | boolean | no |  |  |
| `cost_usd` | numeric(12,6) | no |  |  |
| `error` | text | yes |  |  |
| `created_at` | timestamptz | no |  |  |
| `finished_at` | timestamptz | yes |  |  |

**Indexes**

- `ux_call_picks_person_day`: unique btree (user_id, day)

**Checks**

- `ck_call_picks_cost`: ((cost_usd >= (0)))
- `ck_call_picks_error`: ((((status) <> 'failed') OR (error IS NOT NULL)))
- `ck_call_picks_finished_at`: ((((status) = 'drafting') = (finished_at IS NULL)))
- `ck_call_picks_status`: (((status) = ANY ((ARRAY['drafting', 'ready', 'failed']))))

### companies.call_rests

Someone a person stopped ringing, from Try again's Stop trying (PLAN-V41): the contact, or only the company, and since when. Undo deletes the row. It stays when the person is deleted, so Restore brings it back.

| Column | Type | Null | Key | Note |
|---|---|---|---|---|
| `id` | uuid | no | PK |  |
| `user_id` | uuid | no | FK -> core.users.id (cascade) |  |
| `contact_id` | varchar(32) | yes | soft -> core.hubspot_contacts.hubspot_id | the same reason |
| `company_key` | varchar(64) | yes |  |  |
| `person_name` | varchar(240) | yes |  |  |
| `company_name` | varchar(300) | yes |  |  |
| `stopped_at` | timestamptz | no |  |  |

**Indexes**

- `ux_call_rests_company`: unique btree (user_id, company_key) WHERE (contact_id IS NULL)
- `ux_call_rests_contact`: unique btree (user_id, contact_id) WHERE (contact_id IS NOT NULL)

**Checks**

- `ck_call_rests_who`: (((contact_id IS NOT NULL) OR (company_key IS NOT NULL)))

### companies.call_tips

What one person's best calls share (PLAN-V41), one row a person: up to 3 tips with the calls that show each, and when they were made. Only that person can read them. It goes when the person is deleted.

| Column | Type | Null | Key | Note |
|---|---|---|---|---|
| `id` | uuid | no | PK |  |
| `user_id` | uuid | no | FK -> core.users.id (cascade) |  |
| `status` | varchar(16) | no |  |  |
| `tips` | jsonb | no |  |  |
| `best_calls` | smallint | no |  | How many of the person's calls count as best. |
| `facts` | jsonb | no |  |  |
| `copied_at` | timestamptz | yes |  |  |
| `cost_usd` | numeric(12,6) | no |  |  |
| `error` | text | yes |  |  |
| `started_at` | timestamptz | no |  |  |
| `finished_at` | timestamptz | yes |  |  |
| `written_at` | timestamptz | yes |  |  |
| `created_at` | timestamptz | no |  |  |
| `updated_at` | timestamptz | no |  |  |

**Indexes**

- `ux_call_tips_person`: unique btree (user_id)

**Checks**

- `ck_call_tips_best_calls`: ((best_calls >= 0))
- `ck_call_tips_cost`: ((cost_usd >= (0)))
- `ck_call_tips_error`: ((((status) <> 'failed') OR (error IS NOT NULL)))
- `ck_call_tips_finished_at`: ((((status) = 'drafting') = (finished_at IS NULL)))
- `ck_call_tips_status`: (((status) = ANY ((ARRAY['drafting', 'ready', 'failed']))))

### companies.day_plans

Plan my day (PLAN-V41), one a person and day: the day's tasks and meetings in order with a reason each, the tasks that didn't fit, whether AI or code chose the order, how often it was made again, and the cost. It goes when the person is deleted.

| Column | Type | Null | Key | Note |
|---|---|---|---|---|
| `id` | uuid | no | PK |  |
| `user_id` | uuid | no | FK -> core.users.id (cascade) |  |
| `day` | date | no |  |  |
| `status` | varchar(16) | no |  |  |
| `trigger` | varchar(8) | no |  |  |
| `made_by` | uuid | yes | FK -> core.users.id (set null) |  |
| `stage` | integer | no |  |  |
| `items` | jsonb | no |  | The day in order: tasks, meetings, busy times and gaps. |
| `did_not_fit` | jsonb | no |  |  |
| `facts` | jsonb | no |  |  |
| `tasks_missing` | boolean | no |  |  |
| `copied_at` | timestamptz | yes |  |  |
| `planned_from` | timestamptz | yes |  | The moment it plans from. |
| `remakes` | smallint | no |  |  |
| `ai_written` | boolean | no |  |  |
| `cost_usd` | numeric(12,6) | no |  |  |
| `error` | text | yes |  |  |
| `started_at` | timestamptz | no |  |  |
| `finished_at` | timestamptz | yes |  |  |
| `written_at` | timestamptz | yes |  |  |
| `created_at` | timestamptz | no |  |  |
| `updated_at` | timestamptz | no |  |  |

**Indexes**

- `ux_day_plans_person_day`: unique btree (user_id, day)

**Checks**

- `ck_day_plans_cost`: ((cost_usd >= (0)))
- `ck_day_plans_error`: ((((status) <> 'failed') OR (error IS NOT NULL)))
- `ck_day_plans_finished_at`: ((((status) = 'drafting') = (finished_at IS NULL)))
- `ck_day_plans_remakes`: ((remakes >= 0))
- `ck_day_plans_status`: (((status) = ANY ((ARRAY['drafting', 'ready', 'failed']))))
- `ck_day_plans_trigger`: (((trigger) = ANY ((ARRAY['job', 'person']))))

### companies.deal_not_now

One person's Not now on a deal's line in Today (PLAN-V29): the deal and when its line shows again (7 days on). One a person and deal; with sign-in off, nobody signed in has one of their own.

| Column | Type | Null | Key | Note |
|---|---|---|---|---|
| `id` | uuid | no | PK |  |
| `user_id` | uuid | yes | FK -> core.users.id (cascade) |  |
| `hubspot_deal_id` | varchar(32) | no | soft -> core.hubspot_deals.hubspot_deal_id | a deal HubSpot removes leaves our copy, and its Not now is simply never read |
| `hidden_until` | timestamptz | no |  |  |
| `created_at` | timestamptz | no |  |  |

**Indexes**

- `ux_deal_not_now`: unique btree (user_id, hubspot_deal_id) NULLS NOT DISTINCT

**Checks**

- `ck_deal_not_now_deal`: ((btrim((hubspot_deal_id)) <> ''))

### companies.deal_reviews

One row for each review of a deal (PLAN-V29): reviewing, then ready with the checked review and the facts it cites, or failed with why in plain words. Its cost, whether it used the company's research report, who started it and when. One runs for a deal at a time. No email address or phone number.

| Column | Type | Null | Key | Note |
|---|---|---|---|---|
| `id` | uuid | no | PK |  |
| `hubspot_deal_id` | varchar(32) | no | soft -> core.hubspot_deals.hubspot_deal_id | a deal HubSpot removes leaves our copy, and its old reviews simply aren't shown |
| `status` | varchar(16) | no |  |  |
| `facts` | jsonb | no |  |  |
| `review` | jsonb | yes |  |  |
| `sources` | jsonb | no |  |  |
| `report_used` | boolean | no |  |  |
| `cost_usd` | numeric(12,6) | no |  |  |
| `error` | text | yes |  |  |
| `made_by` | uuid | yes | FK -> core.users.id (set null) |  |
| `created_at` | timestamptz | no |  |  |
| `finished_at` | timestamptz | yes |  |  |
| `stage` | integer | no |  |  |

**Indexes**

- `ix_deal_reviews_deal`: btree (hubspot_deal_id, created_at DESC)
- `ix_deal_reviews_made_by`: btree (made_by, created_at DESC)
- `ux_deal_reviews_reviewing`: unique btree (hubspot_deal_id) WHERE ((status)::text = 'reviewing'::text)

**Checks**

- `ck_deal_reviews_cost`: ((cost_usd >= (0)))
- `ck_deal_reviews_deal`: ((btrim((hubspot_deal_id)) <> ''))
- `ck_deal_reviews_error`: ((((status) = 'failed') = (error IS NOT NULL)))
- `ck_deal_reviews_finished_at`: ((((status) = 'reviewing') = (finished_at IS NULL)))
- `ck_deal_reviews_review`: ((((status) = 'ready') = (review IS NOT NULL)))
- `ck_deal_reviews_status`: (((status) = ANY ((ARRAY['reviewing', 'ready', 'failed']))))

### companies.learned_names

(no description yet)

| Column | Type | Null | Key | Note |
|---|---|---|---|---|
| `id` | uuid | no | PK |  |
| `heard` | varchar(80) | no |  |  |
| `heard_key` | varchar(80) | no |  |  |
| `company_key` | varchar(64) | no |  |  |
| `company_name` | varchar(300) | no |  |  |
| `made_by` | uuid | yes | FK -> core.users.id (set null) |  |
| `created_at` | timestamptz | no |  |  |

**Indexes**

- `ix_learned_names_created_at`: btree (created_at DESC)
- `ux_learned_names_heard_company`: unique btree (heard_key, company_key)

**Checks**

- `ck_learned_names_heard`: ((btrim((heard)) <> ''))
- `ck_learned_names_heard_key`: ((((heard_key) = lower((heard_key))) AND (btrim((heard_key)) <> '')))

### companies.meeting_forms

(no description yet)

| Column | Type | Null | Key | Note |
|---|---|---|---|---|
| `id` | uuid | no | PK |  |
| `meeting_id` | varchar(32) | yes |  |  |
| `company_key` | varchar(64) | no |  |  |
| `company_name` | varchar(300) | no |  |  |
| `title` | varchar(300) | no |  |  |
| `starts_at` | timestamptz | no |  |  |
| `ends_at` | timestamptz | yes |  |  |
| `where` | varchar(16) | no |  |  |
| `status` | varchar(16) | no |  |  |
| `facts` | jsonb | no |  |  |
| `summaries` | jsonb | no |  |  |
| `next_step` | text | yes |  |  |
| `going` | text | yes |  |  |
| `sent_to` | jsonb | no |  |  |
| `sent_at` | timestamptz | yes |  |  |
| `sent_by` | uuid | yes | FK -> core.users.id (set null) |  |
| `version` | integer | no |  |  |
| `hubspot_copy` | varchar(16) | yes |  |  |
| `hubspot_copy_sentence` | text | yes |  |  |
| `hubspot_write_id` | uuid | yes | FK -> core.hubspot_writes.id (set null) |  |
| `cost_usd` | numeric(10,6) | no |  |  |
| `error` | text | yes |  |  |
| `made_by` | uuid | yes | FK -> core.users.id (set null) |  |
| `trigger` | varchar(8) | no |  |  |
| `created_at` | timestamptz | no |  |  |
| `updated_at` | timestamptz | no |  |  |
| `drafted_at` | timestamptz | yes |  |  |
| `about` | text | yes |  |  |

**Indexes**

- `ix_meeting_forms_company`: btree (company_key, starts_at DESC)
- `ix_meeting_forms_made_by`: btree (made_by, created_at DESC)
- `ux_meeting_forms_meeting`: unique btree (meeting_id) WHERE (meeting_id IS NOT NULL)

**Checks**

- `ck_meeting_forms_about`: ((char_length(about) <= 1000))
- `ck_meeting_forms_hubspot_copy`: (((hubspot_copy) = ANY ((ARRAY['saved', 'waiting', 'off', 'failed']))))
- `ck_meeting_forms_status`: (((status) = ANY ((ARRAY['drafting', 'draft', 'sent', 'failed']))))
- `ck_meeting_forms_trigger`: (((trigger) = ANY ((ARRAY['person', 'job']))))
- `ck_meeting_forms_version`: ((version >= 1))
- `ck_meeting_forms_where`: ((("where") = ANY ((ARRAY['online', 'in_person', 'unknown']))))

### companies.preps

(no description yet)

| Column | Type | Null | Key | Note |
|---|---|---|---|---|
| `id` | uuid | no | PK |  |
| `company_key` | varchar(64) | no |  |  |
| `company_name` | varchar(300) | no |  |  |
| `contact_id` | varchar(32) | yes |  |  |
| `person_name` | varchar(240) | yes |  |  |
| `person_title` | varchar(200) | yes |  |  |
| `kind` | varchar(16) | no |  |  |
| `trigger` | varchar(16) | no |  |  |
| `status` | varchar(16) | no |  |  |
| `stage` | integer | no |  |  |
| `facts` | jsonb | no |  |  |
| `script` | jsonb | yes |  |  |
| `sources` | jsonb | no |  |  |
| `cost_usd` | numeric(12,6) | no |  |  |
| `web_searches` | integer | no |  |  |
| `error` | text | yes |  |  |
| `made_by` | uuid | yes | FK -> core.users.id (set null) |  |
| `created_at` | timestamptz | no |  |  |
| `finished_at` | timestamptz | yes |  |  |

**Indexes**

- `ix_preps_company_contact`: btree (company_key, contact_id, created_at DESC)
- `ix_preps_made_by_created_at`: btree (made_by, created_at DESC)
- `ux_preps_searching`: unique btree (company_key, COALESCE(contact_id, ''::character varying)) WHERE ((status)::text = 'searching'::text)

**Checks**

- `ck_preps_kind`: (((kind) = ANY ((ARRAY['person', 'cold']))))
- `ck_preps_status`: (((status) = ANY ((ARRAY['searching', 'ready', 'failed']))))
- `ck_preps_trigger`: (((trigger) = ANY ((ARRAY['person', 'search_ahead']))))

### companies.promise_reads

The notes of calls and meetings AI has read for promises (PLAN-V41), one row a note by HubSpot's own id, so none is read twice. How it ended, how many promises it gave and the cost. Never a word of the note.

| Column | Type | Null | Key | Note |
|---|---|---|---|---|
| `id` | uuid | no | PK |  |
| `source` | varchar(8) | no |  |  |
| `source_id` | varchar(64) | no |  | HubSpot's own id, or contour: and our id for a note that never reached HubSpot. |
| `company_key` | varchar(64) | no |  |  |
| `status` | varchar(8) | no |  |  |
| `tries` | smallint | no |  |  |
| `found` | smallint | no |  |  |
| `facts` | jsonb | no |  |  |
| `cost_usd` | numeric(12,6) | no |  |  |
| `error` | text | yes |  |  |
| `started_at` | timestamptz | no |  |  |
| `finished_at` | timestamptz | yes |  |  |
| `created_at` | timestamptz | no |  |  |

**Indexes**

- `ux_promise_reads_source`: unique btree (source, source_id)

**Checks**

- `ck_promise_reads_cost`: ((cost_usd >= (0)))
- `ck_promise_reads_counts`: (((tries >= 1) AND (found >= 0)))
- `ck_promise_reads_error`: ((((status) <> 'failed') OR (error IS NOT NULL)))
- `ck_promise_reads_finished_at`: ((((status) = 'reading') = (finished_at IS NULL)))
- `ck_promise_reads_source`: (((source) = ANY ((ARRAY['call', 'meeting', 'note']))))
- `ck_promise_reads_source_id`: ((btrim((source_id)) <> ''))
- `ck_promise_reads_status`: (((status) = ANY ((ARRAY['reading', 'read', 'failed']))))

### companies.promises

One thing Contour said it would do for a client (PLAN-V41): its words and the words in the note that show it, the company, whose it is, the day it names, open, done or not a promise, and its HubSpot task with the state last seen.

| Column | Type | Null | Key | Note |
|---|---|---|---|---|
| `id` | uuid | no | PK |  |
| `read_id` | uuid | no | FK -> companies.promise_reads.id (cascade) |  |
| `position` | smallint | no |  |  |
| `source` | varchar(8) | no |  |  |
| `source_id` | varchar(64) | no |  |  |
| `company_key` | varchar(64) | no |  |  |
| `company_name` | varchar(300) | no |  |  |
| `user_id` | uuid | yes | FK -> core.users.id (set null) |  |
| `owner_id` | varchar(32) | yes | soft -> core.hubspot_owners.owner_id | a promise outlives its owner in HubSpot |
| `words` | text | no |  |  |
| `quote` | text | no |  | The words in the note that show it. |
| `due_on` | date | yes |  | The day it names, worked out by code. Empty: it names none. |
| `said_at` | timestamptz | no |  |  |
| `state` | varchar(16) | no |  |  |
| `decided_by` | uuid | yes | FK -> core.users.id (set null) |  |
| `decided_at` | timestamptz | yes |  |  |
| `hubspot_task_id` | varchar(32) | yes |  |  |
| `task_link` | varchar(8) | yes |  | made (from it, or from its note) or matched (by its words). |
| `task_state` | varchar(8) | yes |  | open, done or gone in HubSpot, as last asked. |
| `task_checked_at` | timestamptz | yes |  |  |
| `created_at` | timestamptz | no |  |  |
| `updated_at` | timestamptz | no |  |  |

**Indexes**

- `ix_promises_company_state`: btree (company_key, state, said_at DESC)
- `ix_promises_hubspot_task`: btree (hubspot_task_id) WHERE (hubspot_task_id IS NOT NULL)
- `ux_promises_read_position`: unique btree (read_id, "position")

**Checks**

- `ck_promises_decided_at`: ((((state) = 'open') = (decided_at IS NULL)))
- `ck_promises_quote`: ((btrim(quote) <> ''))
- `ck_promises_source`: (((source) = ANY ((ARRAY['call', 'meeting', 'note']))))
- `ck_promises_state`: (((state) = ANY ((ARRAY['open', 'done', 'not_a_promise']))))
- `ck_promises_task`: ((((hubspot_task_id IS NULL) = (task_link IS NULL)) AND ((task_state IS NULL) OR (hubspot_task_id IS NOT NULL))))
- `ck_promises_task_link`: (((task_link IS NULL) OR ((task_link) = ANY ((ARRAY['made', 'matched'])))))
- `ck_promises_task_state`: (((task_state IS NULL) OR ((task_state) = ANY ((ARRAY['open', 'done', 'gone'])))))
- `ck_promises_words`: (((btrim(words) <> '') AND (char_length(words) <= 160)))

### companies.research_reports

One row for each research of a company (PLAN-V29): the company as asked for and its key, the run, the style, the cost, who started it and when, and once the run ends the report (facts with sources, signs, tier and score, Why now, findings) or why it failed. No email address or phone number.

| Column | Type | Null | Key | Note |
|---|---|---|---|---|
| `id` | uuid | no | PK |  |
| `company_key` | varchar(300) | no |  |  |
| `company_name` | varchar(300) | no |  |  |
| `city` | varchar(120) | yes |  |  |
| `domain` | varchar(255) | yes |  |  |
| `hubspot_id` | varchar(32) | yes | soft -> core.hubspot_companies.hubspot_id | a HubSpot record can be merged or deleted in HubSpot |
| `name_key` | varchar(200) | no |  |  |
| `city_key` | varchar(80) | no |  |  |
| `status` | varchar(16) | no |  |  |
| `style` | varchar(16) | no |  |  |
| `run_id` | uuid | yes | FK -> core.runs.id (set null) |  |
| `lead_id` | uuid | yes | soft -> lead_finder.leads.id | by design: Companies never depends on another project's tables |
| `result` | varchar(32) | yes |  |  |
| `tier` | varchar(16) | yes |  |  |
| `score` | integer | yes |  |  |
| `report` | jsonb | yes |  |  |
| `cost_usd` | numeric(12,6) | no |  |  |
| `error` | text | yes |  |  |
| `made_by` | uuid | yes | FK -> core.users.id (set null) |  |
| `created_at` | timestamptz | no |  |  |
| `finished_at` | timestamptz | yes |  |  |

**Indexes**

- `ix_research_reports_created_at`: btree (created_at DESC)
- `ix_research_reports_domain`: btree (domain, finished_at DESC) WHERE (domain IS NOT NULL)
- `ix_research_reports_hubspot`: btree (hubspot_id, finished_at DESC) WHERE (hubspot_id IS NOT NULL)
- `ix_research_reports_made_by`: btree (made_by, created_at DESC)
- `ix_research_reports_name`: btree (name_key, city_key, finished_at DESC)
- `ux_research_reports_run`: unique btree (run_id) WHERE (run_id IS NOT NULL)

**Checks**

- `ck_research_reports_company_key`: ((btrim((company_key)) <> ''))
- `ck_research_reports_cost`: ((cost_usd >= (0)))
- `ck_research_reports_error`: ((((status) = 'failed') = (error IS NOT NULL)))
- `ck_research_reports_finished_at`: ((((status) = 'running') = (finished_at IS NULL)))
- `ck_research_reports_report`: ((((status) = 'done') = (report IS NOT NULL)))
- `ck_research_reports_status`: (((status) = ANY ((ARRAY['running', 'done', 'failed']))))
- `ck_research_reports_style`: (((style) = ANY ((ARRAY['standard', 'deep']))))

### companies.script_edits

(no description yet)

| Column | Type | Null | Key | Note |
|---|---|---|---|---|
| `id` | uuid | no | PK |  |
| `user_id` | uuid | yes | FK -> core.users.id (cascade) |  |
| `company_key` | varchar(64) | no |  |  |
| `contact_id` | varchar(32) | no |  |  |
| `slot` | varchar(32) | no |  |  |
| `text` | text | no |  |  |
| `created_at` | timestamptz | no |  |  |
| `updated_at` | timestamptz | no |  |  |

**Indexes**

- `ux_script_edits_slot`: unique btree (COALESCE(user_id, '00000000-0000-0000-0000-000000000000'::uuid), company_key, contact_id, slot)

### companies.script_prefs

(no description yet)

| Column | Type | Null | Key | Note |
|---|---|---|---|---|
| `id` | uuid | no | PK |  |
| `scope` | varchar(8) | no |  |  |
| `user_id` | uuid | yes | FK -> core.users.id (cascade) |  |
| `tone` | varchar(16) | no |  |  |
| `updated_at` | timestamptz | no |  |  |

**Indexes**

- `ux_script_prefs_who`: unique btree (scope, COALESCE(user_id, '00000000-0000-0000-0000-000000000000'::uuid))

**Checks**

- `ck_script_prefs_scope`: (((scope) = ANY ((ARRAY['mine', 'team']))))
- `ck_script_prefs_team_has_no_user`: ((((scope) = 'mine') OR (user_id IS NULL)))
- `ck_script_prefs_tone`: (((tone) = ANY ((ARRAY['friendly', 'direct', 'consultative', 'formal']))))

### companies.script_styles

(no description yet)

| Column | Type | Null | Key | Note |
|---|---|---|---|---|
| `id` | uuid | no | PK |  |
| `scope` | varchar(8) | no |  |  |
| `user_id` | uuid | yes | FK -> core.users.id (cascade) |  |
| `text` | text | no |  |  |
| `status` | varchar(16) | no |  |  |
| `decided_by` | uuid | yes | FK -> core.users.id (set null) |  |
| `decided_at` | timestamptz | yes |  |  |
| `created_at` | timestamptz | no |  |  |
| `updated_at` | timestamptz | no |  |  |

**Indexes**

- `ix_script_styles_team`: btree (scope, status)
- `ux_script_styles_mine`: unique btree (COALESCE(user_id, '00000000-0000-0000-0000-000000000000'::uuid)) WHERE ((scope)::text = 'mine'::text)

**Checks**

- `ck_script_styles_mine_is_active`: ((((scope) = 'team') OR ((status) = 'active')))
- `ck_script_styles_scope`: (((scope) = ANY ((ARRAY['mine', 'team']))))
- `ck_script_styles_status`: (((status) = ANY ((ARRAY['active', 'suggested', 'rejected', 'retired']))))

### companies.thank_yous

The draft of a meeting's thank-you email (PLAN-V41), one a meeting: whose it is, the person's name (never an address), Claude's checked lines, the subject and words as the person left them, and the cost. Contour HQ never sends it.

| Column | Type | Null | Key | Note |
|---|---|---|---|---|
| `id` | uuid | no | PK |  |
| `meeting_id` | varchar(32) | yes | soft -> core.hubspot_meetings.hubspot_id | a meeting leaves our copy, and its draft stays |
| `booking_id` | uuid | yes | soft -> calendar.bookings.id | by design: Companies never depends on another project's tables |
| `user_id` | uuid | yes | FK -> core.users.id (set null) | Who sent the notes or answered How did it go. It's theirs. |
| `trigger` | varchar(16) | no |  |  |
| `company_key` | varchar(64) | no |  |  |
| `company_name` | varchar(300) | no |  |  |
| `contact_id` | varchar(32) | yes | soft -> core.hubspot_contacts.hubspot_id | our copy of contacts is replaced at each sync, and needs the contacts scope |
| `person_name` | varchar(240) | yes |  |  |
| `title` | varchar(300) | no |  |  |
| `held_at` | timestamptz | no |  |  |
| `status` | varchar(16) | no |  |  |
| `stage` | integer | no |  |  |
| `draft` | jsonb | yes |  | Claude's checked lines as they came. subject and body show. |
| `subject` | varchar(300) | yes |  |  |
| `body` | text | yes |  |  |
| `edited_at` | timestamptz | yes |  |  |
| `facts` | jsonb | no |  |  |
| `ai_written` | boolean | no |  |  |
| `cost_usd` | numeric(12,6) | no |  |  |
| `error` | text | yes |  |  |
| `started_at` | timestamptz | no |  |  |
| `finished_at` | timestamptz | yes |  |  |
| `written_at` | timestamptz | yes |  |  |
| `created_at` | timestamptz | no |  |  |
| `updated_at` | timestamptz | no |  |  |

**Indexes**

- `ix_thank_yous_user`: btree (user_id, started_at DESC)
- `ux_thank_yous_booking`: unique btree (booking_id) WHERE (booking_id IS NOT NULL)
- `ux_thank_yous_meeting`: unique btree (meeting_id) WHERE (meeting_id IS NOT NULL)

**Checks**

- `ck_thank_yous_cost`: ((cost_usd >= (0)))
- `ck_thank_yous_error`: ((((status) <> 'failed') OR (error IS NOT NULL)))
- `ck_thank_yous_finished_at`: ((((status) = 'drafting') = (finished_at IS NULL)))
- `ck_thank_yous_meeting`: (((meeting_id IS NOT NULL) OR (booking_id IS NOT NULL)))
- `ck_thank_yous_status`: (((status) = ANY ((ARRAY['drafting', 'ready', 'failed']))))
- `ck_thank_yous_trigger`: (((trigger) = ANY ((ARRAY['notes', 'follow_up', 'person']))))

### companies.voice_sessions

One row for each live voice talk (PLAN-V28): who, when, its status and why it ended, tokens, seconds, tool calls, reconnects and the estimated US$. Counts only: no sound, no words, no names. The resume handle is cleared when the talk ends.

| Column | Type | Null | Key | Note |
|---|---|---|---|---|
| `id` | uuid | no | PK |  |
| `user_id` | uuid | yes | FK -> core.users.id (set null) |  |
| `status` | varchar(16) | no |  |  |
| `end_reason` | varchar(16) | yes |  |  |
| `service` | varchar(16) | no |  |  |
| `model` | varchar(64) | no |  |  |
| `prompt_version` | varchar(32) | no |  |  |
| `resume_handle` | text | yes |  |  |
| `created_at` | timestamptz | no |  |  |
| `opened_at` | timestamptz | yes |  |  |
| `ended_at` | timestamptz | yes |  |  |
| `updated_at` | timestamptz | no |  |  |
| `tokens_in_audio` | bigint | no |  |  |
| `tokens_in_text` | bigint | no |  |  |
| `tokens_in_other` | bigint | no |  |  |
| `tokens_out_audio` | bigint | no |  |  |
| `tokens_out_text` | bigint | no |  |  |
| `tokens_out_other` | bigint | no |  |  |
| `tokens_thinking` | bigint | no |  |  |
| `tokens_tool` | bigint | no |  |  |
| `tokens_cached` | bigint | no |  |  |
| `tokens_other` | bigint | no |  |  |
| `listen_seconds` | integer | no |  |  |
| `speak_seconds` | integer | no |  |  |
| `talk_seconds` | integer | no |  |  |
| `tool_calls` | integer | no |  |  |
| `reconnects` | integer | no |  |  |
| `cost_usd` | numeric(12,6) | no |  |  |

**Indexes**

- `ix_voice_sessions_created_at`: btree (created_at)
- `ix_voice_sessions_user_live`: btree (user_id) WHERE ((status)::text <> 'ended'::text)

**Checks**

- `ck_voice_sessions_counts`: (((tokens_in_audio >= 0) AND (tokens_in_text >= 0) AND (tokens_in_other >= 0) AND (tokens_out_audio >= 0) AND (tokens_out_text >= 0) AND (tokens_out_other >= 0) AND (tokens_thinking >= 0) AND (tokens_tool >= 0) AND (tokens_cached >= 0) AND (tokens_other >= 0) AND (listen_seconds >= 0) AND (speak_seconds >= 0) AND (talk_seconds >= 0) AND (tool_calls >= 0) AND (reconnects >= 0) AND (cost_usd >= (0))))
- `ck_voice_sessions_end_reason`: (((end_reason IS NULL) OR ((end_reason) = ANY ((ARRAY['stopped', 'left', 'dropped', 'unreachable', 'time_limit', 'limit', 'idle', 'replaced', 'expired', 'refused', 'restart', 'error'])))))
- `ck_voice_sessions_ended_at`: ((((status) = ANY ((ARRAY['ended', 'dropped']))) = (ended_at IS NOT NULL)))
- `ck_voice_sessions_ended_why`: ((((status) = ANY ((ARRAY['ended', 'dropped']))) = (end_reason IS NOT NULL)))
- `ck_voice_sessions_handle_cleared`: ((((status) <> 'ended') OR (resume_handle IS NULL)))
- `ck_voice_sessions_service`: (((service) = ANY ((ARRAY['gemini_api', 'agent_platform']))))
- `ck_voice_sessions_status`: (((status) = ANY ((ARRAY['ready', 'open', 'dropped', 'ended']))))

### companies.week_summaries

Calendar's summary of one person's client meetings in a week (PLAN-V41), one a person and week: a line for the week, each meeting's line and suggestion with their sources, the meetings it was written from, when they last changed, how many times it was written again that day, and the cost. It goes when the person is deleted.

| Column | Type | Null | Key | Note |
|---|---|---|---|---|
| `id` | uuid | no | PK |  |
| `user_id` | uuid | no | FK -> core.users.id (cascade) |  |
| `week_start` | date | no |  |  |
| `status` | varchar(16) | no |  |  |
| `trigger` | varchar(8) | no |  |  |
| `made_by` | uuid | yes | FK -> core.users.id (set null) |  |
| `stage` | integer | no |  |  |
| `headline` | text | yes |  |  |
| `meetings` | jsonb | no |  |  |
| `sources` | jsonb | no |  |  |
| `facts` | jsonb | no |  |  |
| `tasks_missing` | boolean | no |  |  |
| `copied_at` | timestamptz | yes |  |  |
| `fingerprint` | varchar(64) | yes |  | Of the meetings it was written from. |
| `changed_at` | timestamptz | yes |  | When those meetings last changed. Empty once it is written again. |
| `rewrites_on` | date | yes |  | The Melbourne day the two counts are for. |
| `change_rewrites` | smallint | no |  |  |
| `person_rewrites` | smallint | no |  |  |
| `ai_written` | boolean | no |  |  |
| `cost_usd` | numeric(12,6) | no |  |  |
| `error` | text | yes |  |  |
| `started_at` | timestamptz | no |  |  |
| `finished_at` | timestamptz | yes |  |  |
| `written_at` | timestamptz | yes |  |  |
| `created_at` | timestamptz | no |  |  |
| `updated_at` | timestamptz | no |  |  |

**Indexes**

- `ux_week_summaries_person_week`: unique btree (user_id, week_start)

**Checks**

- `ck_week_summaries_cost`: ((cost_usd >= (0)))
- `ck_week_summaries_error`: ((((status) <> 'failed') OR (error IS NOT NULL)))
- `ck_week_summaries_finished_at`: ((((status) = 'drafting') = (finished_at IS NULL)))
- `ck_week_summaries_rewrites`: (((change_rewrites >= 0) AND (person_rewrites >= 0)))
- `ck_week_summaries_rewrites_on`: (((rewrites_on IS NOT NULL) OR ((change_rewrites = 0) AND (person_rewrites = 0))))
- `ck_week_summaries_status`: (((status) = ANY ((ARRAY['drafting', 'ready', 'failed']))))
- `ck_week_summaries_trigger`: (((trigger) = ANY ((ARRAY['job', 'change', 'person']))))
- `ck_week_summaries_week_start`: ((EXTRACT(isodow FROM week_start) = (1)))

### companies.weekly_reports

One weekly report a person and week (PLAN-V35): code's numbers for the week, the three questions, AI's checked draft of the answers, the person's own answers, whether it is drafting, ready, failed or sent, the cost, and when it was sent and nudged. Since PLAN-V41, what AI added to it each weekday too. Never an email or a phone number.

| Column | Type | Null | Key | Note |
|---|---|---|---|---|
| `id` | uuid | no | PK |  |
| `user_id` | uuid | no | FK -> core.users.id (cascade) |  |
| `week_start` | date | no |  |  |
| `status` | varchar(16) | no |  |  |
| `trigger` | varchar(8) | no |  |  |
| `stage` | integer | no |  |  |
| `numbers` | jsonb | no |  |  |
| `counted_at` | timestamptz | yes |  |  |
| `questions` | jsonb | no |  |  |
| `facts` | jsonb | no |  |  |
| `draft` | jsonb | yes |  |  |
| `answers` | jsonb | no |  |  |
| `ai_written` | boolean | no |  |  |
| `cost_usd` | numeric(12,6) | no |  |  |
| `error` | text | yes |  |  |
| `made_by` | uuid | yes | FK -> core.users.id (set null) |  |
| `nudged_at` | timestamptz | yes |  |  |
| `edited_at` | timestamptz | yes |  |  |
| `sent_at` | timestamptz | yes |  |  |
| `created_at` | timestamptz | no |  |  |
| `updated_at` | timestamptz | no |  |  |
| `draft_started_at` | timestamptz | yes |  |  |
| `drafted_at` | timestamptz | yes |  |  |
| `so_far` | jsonb | no |  | What AI added this week, by box, its own last words in each, and the notes it has read. |
| `filled_at` | timestamptz | yes |  |  |

**Indexes**

- `ix_weekly_reports_week`: btree (week_start, status)
- `ux_weekly_reports_person_week`: unique btree (user_id, week_start)

**Checks**

- `ck_weekly_reports_cost`: ((cost_usd >= (0)))
- `ck_weekly_reports_error`: ((((status) <> 'failed') OR (error IS NOT NULL)))
- `ck_weekly_reports_sent_at`: ((((status) = 'sent') = (sent_at IS NOT NULL)))
- `ck_weekly_reports_status`: (((status) = ANY ((ARRAY['drafting', 'ready', 'failed', 'sent']))))
- `ck_weekly_reports_trigger`: (((trigger) = ANY ((ARRAY['job', 'person']))))
- `ck_weekly_reports_week_start`: ((EXTRACT(isodow FROM week_start) = (1)))

### companies.weekly_summaries

The team's week in three short parts (PLAN-V41), one a week: the wins, where people need help and the focus, each line with the reports it comes from, which sent reports it read and how many were due, and the cost.

| Column | Type | Null | Key | Note |
|---|---|---|---|---|
| `id` | uuid | no | PK |  |
| `week_start` | date | no |  |  |
| `status` | varchar(16) | no |  |  |
| `lines` | jsonb | no |  |  |
| `report_ids` | jsonb | no |  | The sent reports it read. Another one came late. |
| `reports_due` | smallint | no |  |  |
| `facts` | jsonb | no |  |  |
| `ai_written` | boolean | no |  |  |
| `cost_usd` | numeric(12,6) | no |  |  |
| `error` | text | yes |  |  |
| `started_at` | timestamptz | no |  |  |
| `finished_at` | timestamptz | yes |  |  |
| `written_at` | timestamptz | yes |  |  |
| `created_at` | timestamptz | no |  |  |
| `updated_at` | timestamptz | no |  |  |

**Indexes**

- `ux_weekly_summaries_week`: unique btree (week_start)

**Checks**

- `ck_weekly_summaries_cost`: ((cost_usd >= (0)))
- `ck_weekly_summaries_error`: ((((status) <> 'failed') OR (error IS NOT NULL)))
- `ck_weekly_summaries_finished_at`: ((((status) = 'drafting') = (finished_at IS NULL)))
- `ck_weekly_summaries_reports_due`: ((reports_due >= 0))
- `ck_weekly_summaries_status`: (((status) = ANY ((ARRAY['drafting', 'ready', 'failed']))))
- `ck_weekly_summaries_week_start`: ((EXTRACT(isodow FROM week_start) = (1)))

## Tables in dashboards



### dashboards.notes

The AI notes on Reporting (PLAN-V35), written ahead by a job: one a module, kind and period, with the facts Claude saw (counts only), its checked lines, code's own lines for when AI is off or fails, and the cost. A report only reads it.

| Column | Type | Null | Key | Note |
|---|---|---|---|---|
| `id` | uuid | no | PK |  |
| `module` | varchar(32) | no |  |  |
| `kind` | varchar(32) | no |  |  |
| `period_start` | date | no |  |  |
| `status` | varchar(16) | no |  |  |
| `facts` | jsonb | no |  |  |
| `lines` | jsonb | yes |  |  |
| `code_lines` | jsonb | no |  |  |
| `extra` | jsonb | no |  |  |
| `ai_written` | boolean | no |  |  |
| `cost_usd` | numeric(12,6) | no |  |  |
| `error` | text | yes |  |  |
| `created_at` | timestamptz | no |  |  |
| `finished_at` | timestamptz | yes |  |  |

**Indexes**

- `ux_notes_module_kind_period`: unique btree (module, kind, period_start)

**Checks**

- `ck_notes_cost`: ((cost_usd >= (0)))
- `ck_notes_error`: ((((status) <> 'failed') OR (error IS NOT NULL)))
- `ck_notes_finished_at`: ((((status) = 'drafting') = (finished_at IS NULL)))
- `ck_notes_kind`: (((kind) = ANY ((ARRAY['what_changed', 'leads_worked']))))
- `ck_notes_module`: ((btrim((module)) <> ''))
- `ck_notes_status`: (((status) = ANY ((ARRAY['drafting', 'ready', 'failed']))))

## Tables in finance

Finance only: claims, their receipts and their categories; and card coding: the account list, card statements, their lines, receipts and exports.

### finance.accounts

Contour's account list, the chart of accounts (PLAN-V35 Part 3): each account's code, name and kind, loaded from a file exported from Xero or MYOB. A load that no longer has an account switches it off; none is deleted, because card lines point at it.

| Column | Type | Null | Key | Note |
|---|---|---|---|---|
| `code` | varchar(20) | no | PK |  |
| `name` | varchar(150) | no |  |  |
| `kind` | varchar(60) | yes |  |  |
| `active` | boolean | no |  |  |
| `updated_at` | timestamptz | no |  |  |

**Checks**

- `ck_accounts_code`: ((((code) <> '') AND ((code) = btrim((code)))))
- `ck_accounts_name`: ((btrim((name)) <> ''))

### finance.card_exports

One export of a month's coded card lines, in Xero's or MYOB's layout (PLAN-V35): how many lines, their total, who made it and when. Its lines point at it, so the same export always gives the same file.

| Column | Type | Null | Key | Note |
|---|---|---|---|---|
| `id` | uuid | no | PK |  |
| `month` | date | no |  |  |
| `format` | varchar(8) | no |  |  |
| `line_count` | integer | no |  |  |
| `total_cents` | bigint | no |  |  |
| `made_by` | uuid | yes | FK -> core.users.id (set null) |  |
| `made_at` | timestamptz | no |  |  |

**Indexes**

- `ix_card_exports_month`: btree (month)

**Checks**

- `ck_card_exports_format`: (((format) = ANY ((ARRAY['xero', 'myob']))))
- `ck_card_exports_line_count`: ((line_count > 0))
- `ck_card_exports_month`: ((month = (date_trunc('month', (month)))))

### finance.card_lines

One line of a card statement (PLAN-V35): the day, the description, the amount in whole cents, the card holder as a card's last 4 digits or a name, a suggestion (sure with a code, or a question with two answers) from Claude or from code's own rule, the account it is coded to with who and when, a note, and its step: to_code, coded or exported.

| Column | Type | Null | Key | Note |
|---|---|---|---|---|
| `id` | uuid | no | PK |  |
| `statement_id` | uuid | no | FK -> finance.statements.id (cascade) |  |
| `row` | integer | no |  |  |
| `spent_on` | date | no |  |  |
| `description` | varchar(300) | no |  |  |
| `amount_cents` | integer | no |  | Whole cents. A spend is above zero, a refund below. |
| `card_holder` | varchar(80) | yes |  | A card's last 4 digits, or a name. Never a card number. |
| `merchant_key` | varchar(120) | no |  |  |
| `line_key` | varchar(64) | no |  | Unique: the same line of a statement never loads twice. |
| `suggestion` | varchar(8) | yes |  |  |
| `suggested_by` | varchar(4) | yes |  |  |
| `suggested_code` | varchar(20) | yes | FK -> finance.accounts.code (restrict) |  |
| `question` | varchar(240) | yes |  |  |
| `answer_a_code` | varchar(20) | yes | FK -> finance.accounts.code (restrict) |  |
| `answer_b_code` | varchar(20) | yes | FK -> finance.accounts.code (restrict) |  |
| `account_code` | varchar(20) | yes | FK -> finance.accounts.code (restrict) |  |
| `coded_by` | uuid | yes | FK -> core.users.id (set null) |  |
| `coded_at` | timestamptz | yes |  |  |
| `note` | text | yes |  |  |
| `status` | varchar(8) | no |  |  |
| `export_id` | uuid | yes | FK -> finance.card_exports.id (restrict) |  |
| `version` | integer | no |  | Goes up with every change: an old copy can't overwrite. |
| `created_at` | timestamptz | no |  |  |
| `updated_at` | timestamptz | no |  |  |

**Indexes**

- `ix_card_lines_export`: btree (export_id) WHERE (export_id IS NOT NULL)
- `ix_card_lines_merchant_coded`: btree (merchant_key, coded_at DESC) WHERE (account_code IS NOT NULL)
- `ix_card_lines_statement_row`: btree (statement_id, "row")
- `ix_card_lines_status`: btree (status)
- `uq_card_lines_line_key`: unique btree (line_key)

**Checks**

- `ck_card_lines_amount`: (((amount_cents <> 0) AND ((amount_cents >= '-100000000') AND (amount_cents <= 100000000))))
- `ck_card_lines_coded`: (((((status) = 'to_code') = (account_code IS NULL)) AND ((account_code IS NULL) = (coded_at IS NULL))))
- `ck_card_lines_description`: ((btrim((description)) <> ''))
- `ck_card_lines_exported`: ((((status) = 'exported') = (export_id IS NOT NULL)))
- `ck_card_lines_line_key`: (((line_key) ~ '^[0-9a-f]{64}$'))
- `ck_card_lines_question`: ((((NOT ((suggestion) IS DISTINCT FROM 'question')) = (question IS NOT NULL)) AND ((question IS NULL) = (answer_a_code IS NULL)) AND ((question IS NULL) = (answer_b_code IS NULL)) AND ((question IS NULL) OR ((answer_a_code) <> (answer_b_code)))))
- `ck_card_lines_row`: (("row" >= 1))
- `ck_card_lines_status`: (((status) = ANY ((ARRAY['to_code', 'coded', 'exported']))))
- `ck_card_lines_suggested_by`: (((suggested_by IS NULL) OR ((suggested_by) = ANY ((ARRAY['ai', 'rule'])))))
- `ck_card_lines_suggestion`: (((suggestion IS NULL) OR ((suggestion) = ANY ((ARRAY['sure', 'question'])))))
- `ck_card_lines_sure`: ((((suggestion IS NULL) = (suggested_by IS NULL)) AND ((NOT ((suggestion) IS DISTINCT FROM 'sure')) = (suggested_code IS NOT NULL))))
- `ck_card_lines_version`: ((version >= 1))

### finance.card_receipts

A card line's receipt, the file itself (PLAN-V35): a JPEG, PNG or PDF of 2 MB at most, one a line. Only people with the Card coding tick can open one.

| Column | Type | Null | Key | Note |
|---|---|---|---|---|
| `id` | uuid | no | PK |  |
| `line_id` | uuid | no | FK -> finance.card_lines.id (cascade) |  |
| `content` | bytea | no |  |  |
| `content_type` | varchar(32) | no |  |  |
| `size_bytes` | integer | no |  |  |
| `sha256` | varchar(64) | no |  |  |
| `added_by` | uuid | yes | FK -> core.users.id (set null) |  |
| `created_at` | timestamptz | no |  |  |

**Indexes**

- `ix_card_receipts_sha256`: btree (sha256)
- `uq_card_receipts_line_id`: unique btree (line_id)

**Checks**

- `ck_card_receipts_content_type`: (((content_type) = ANY ((ARRAY['image/jpeg', 'image/png', 'application/pdf']))))
- `ck_card_receipts_sha256`: (((sha256) ~ '^[0-9a-f]{64}$'))
- `ck_card_receipts_size`: ((((size_bytes >= 1) AND (size_bytes <= 2097152)) AND (size_bytes = octet_length(content))))

### finance.categories

What a claim can be for, like Travel and parking (PLAN-V35). The first eight come with the migration. An admin renames one or switches it off in the Data tab; one that claims use is never deleted.

| Column | Type | Null | Key | Note |
|---|---|---|---|---|
| `key` | varchar(40) | no | PK |  |
| `name` | varchar(80) | no |  |  |
| `position` | integer | no |  |  |
| `active` | boolean | no |  |  |
| `updated_at` | timestamptz | no |  |  |

**Indexes**

- `uq_categories_name`: unique btree (name)

**Checks**

- `ck_categories_key`: (((key) ~ '^[a-z][a-z0-9_]{1,39}$'))
- `ck_categories_name`: ((btrim((name)) <> ''))

### finance.claims

One row for each claim (PLAN-V35): who it is for, the day of the spend, what for, the category, the client job (a kind, an id as text and a label), the amount and GST in whole cents, and its step: sent, approved, paid, sent back or withdrawn. An approved, paid or sent-back claim says who decided and when; a paid one has its pay date and who marked it. A deleted claim stays, with deleted_at set.

| Column | Type | Null | Key | Note |
|---|---|---|---|---|
| `id` | uuid | no | PK |  |
| `person_id` | uuid | no | FK -> core.users.id (restrict) |  |
| `spent_on` | date | no |  |  |
| `what_for` | varchar(200) | no |  |  |
| `category` | varchar(40) | no | FK -> finance.categories.key (restrict) |  |
| `job_kind` | varchar(20) | no |  |  |
| `job_id` | varchar(64) | yes | soft -> core.hubspot_companies.hubspot_id | by design: the id of a HubSpot company or of an Ops job (job_kind says which), and a claim keeps its label when either is gone |
| `job_label` | varchar(300) | yes |  | The job's or company's name as it was when the claim was sent. |
| `amount_cents` | integer | no |  | What was paid, GST included, in whole cents: A$84.50 is 8450. |
| `gst_cents` | integer | no |  |  |
| `note` | text | yes |  |  |
| `status` | varchar(12) | no |  |  |
| `sent_at` | timestamptz | no |  | When it was last sent: the first time, or again after a fix. |
| `decided_by` | uuid | yes | FK -> core.users.id (restrict) |  |
| `decided_at` | timestamptz | yes |  |  |
| `send_back_note` | text | yes |  | What needs fixing. It stays after the claim is sent again. |
| `paid_on` | date | yes |  |  |
| `paid_by` | uuid | yes | FK -> core.users.id (restrict) |  |
| `paid_at` | timestamptz | yes |  |  |
| `deleted_at` | timestamptz | yes |  |  |
| `created_at` | timestamptz | no |  |  |
| `updated_at` | timestamptz | no |  |  |

**Indexes**

- `ix_claims_paid_on`: btree (paid_on) WHERE ((paid_on IS NOT NULL) AND (deleted_at IS NULL))
- `ix_claims_person_sent_at`: btree (person_id, sent_at DESC) WHERE (deleted_at IS NULL)
- `ix_claims_status_sent_at`: btree (status, sent_at) WHERE (deleted_at IS NULL)

**Checks**

- `ck_claims_amount`: ((amount_cents > 0))
- `ck_claims_decided`: ((((status) <> ALL ((ARRAY['approved', 'paid', 'sent_back']))) OR ((decided_by IS NOT NULL) AND (decided_at IS NOT NULL))))
- `ck_claims_gst`: (((gst_cents >= 0) AND (gst_cents <= amount_cents)))
- `ck_claims_job`: (((((job_kind) = 'none') = (job_id IS NULL)) AND (((job_kind) = 'none') = (job_label IS NULL))))
- `ck_claims_job_kind`: (((job_kind) = ANY ((ARRAY['ops_job', 'hubspot_company', 'none']))))
- `ck_claims_paid`: (((((status) = 'paid') = (paid_on IS NOT NULL)) AND ((paid_on IS NULL) = (paid_by IS NULL)) AND ((paid_on IS NULL) = (paid_at IS NULL))))
- `ck_claims_paid_on`: (((paid_on IS NULL) OR (paid_on >= spent_on)))
- `ck_claims_sent`: ((((status) <> 'sent') OR ((decided_by IS NULL) AND (decided_at IS NULL))))
- `ck_claims_sent_back`: ((((status) <> 'sent_back') OR (btrim(COALESCE(send_back_note, '')) <> '')))
- `ck_claims_status`: (((status) = ANY ((ARRAY['sent', 'approved', 'paid', 'sent_back', 'withdrawn']))))
- `ck_claims_what_for`: ((btrim((what_for)) <> ''))

### finance.column_maps

Which column of a bank's card statement file is the date, the description, the amount and the card holder, and whether a spend is above or below zero there (PLAN-V35). Kept by the header's hash, so next month's file loads in one step.

| Column | Type | Null | Key | Note |
|---|---|---|---|---|
| `header_hash` | varchar(64) | no | PK |  |
| `columns` | jsonb | no |  |  |
| `spend_sign` | varchar(8) | no |  |  |
| `saved_by` | uuid | yes | FK -> core.users.id (set null) |  |
| `saved_at` | timestamptz | no |  |  |

**Checks**

- `ck_column_maps_header_hash`: (((header_hash) ~ '^[0-9a-f]{64}$'))
- `ck_column_maps_spend_sign`: (((spend_sign) = ANY ((ARRAY['positive', 'negative']))))

### finance.receipts

A claim's receipt, the file itself (PLAN-V35): a JPEG, PNG or PDF of 2 MB at most, its size and the SHA-256 of its bytes, to spot the same receipt twice. One a claim, in its own table so listing claims never loads a file. Only the claimant and the approvers can open one.

| Column | Type | Null | Key | Note |
|---|---|---|---|---|
| `id` | uuid | no | PK |  |
| `claim_id` | uuid | no | FK -> finance.claims.id (cascade) |  |
| `content` | bytea | no |  |  |
| `content_type` | varchar(32) | no |  |  |
| `size_bytes` | integer | no |  |  |
| `sha256` | varchar(64) | no |  |  |
| `created_at` | timestamptz | no |  |  |

**Indexes**

- `ix_receipts_sha256`: btree (sha256)
- `uq_receipts_claim_id`: unique btree (claim_id)

**Checks**

- `ck_receipts_content_type`: (((content_type) = ANY ((ARRAY['image/jpeg', 'image/png', 'application/pdf']))))
- `ck_receipts_sha256`: (((sha256) ~ '^[0-9a-f]{64}$'))
- `ck_receipts_size`: ((((size_bytes >= 1) AND (size_bytes <= 2097152)) AND (size_bytes = octet_length(content))))

### finance.statements

One loaded card statement file (PLAN-V35): its month, a label, how many lines it brought, who loaded it and when, its last export, and where Claude's suggestions stand (running, ready or failed, with one plain line and the cost). The file isn't kept.

| Column | Type | Null | Key | Note |
|---|---|---|---|---|
| `id` | uuid | no | PK |  |
| `month` | date | no |  | The statement's month, as the month's first day. |
| `label` | varchar(120) | no |  |  |
| `line_count` | integer | no |  |  |
| `loaded_by` | uuid | yes | FK -> core.users.id (set null) |  |
| `loaded_at` | timestamptz | no |  |  |
| `exported_at` | timestamptz | yes |  |  |
| `export_format` | varchar(8) | yes |  |  |
| `suggest_status` | varchar(8) | yes |  |  |
| `suggest_by` | uuid | yes | FK -> core.users.id (set null) |  |
| `suggest_started_at` | timestamptz | yes |  |  |
| `suggest_finished_at` | timestamptz | yes |  |  |
| `suggest_note` | text | yes |  |  |
| `suggest_cost_usd` | numeric(10,6) | no |  |  |
| `created_at` | timestamptz | no |  |  |

**Indexes**

- `ix_statements_month`: btree (month)

**Checks**

- `ck_statements_export_format`: (((export_format IS NULL) OR ((export_format) = ANY ((ARRAY['xero', 'myob'])))))
- `ck_statements_exported`: (((exported_at IS NULL) = (export_format IS NULL)))
- `ck_statements_label`: ((btrim((label)) <> ''))
- `ck_statements_line_count`: ((line_count >= 0))
- `ck_statements_month`: ((month = (date_trunc('month', (month)))))
- `ck_statements_suggest_cost`: ((suggest_cost_usd >= (0)))
- `ck_statements_suggest_status`: (((suggest_status IS NULL) OR ((suggest_status) = ANY ((ARRAY['running', 'ready', 'failed'])))))

## Tables in ops



### ops.csv_layouts

Which column of the old tool's jobs file is which (PLAN-V35), kept by the hash of the file's header, so the same header loads in one step next time.

| Column | Type | Null | Key | Note |
|---|---|---|---|---|
| `header_hash` | varchar(64) | no | PK |  |
| `columns` | jsonb | no |  |  |
| `saved_by` | uuid | yes | FK -> core.users.id (set null) |  |
| `saved_at` | timestamptz | no |  |  |

**Checks**

- `ck_csv_layouts_header_hash`: (((header_hash) ~ '^[0-9a-f]{64}$'))

### ops.job_changes

A job's history (PLAN-V35): who changed what and when, with the value before and after as text. The stage's moves, the handover dates, the budget, the project manager, and when it was added, deleted or brought back.

| Column | Type | Null | Key | Note |
|---|---|---|---|---|
| `id` | uuid | no | PK |  |
| `job_id` | uuid | no | FK -> ops.jobs.id (cascade) |  |
| `changed_by` | uuid | yes | FK -> core.users.id (set null) |  |
| `changed_at` | timestamptz | no |  |  |
| `field` | varchar(32) | no |  |  |
| `from_value` | text | yes |  |  |
| `to_value` | text | yes |  |  |

**Indexes**

- `ix_job_changes_changed_by`: btree (changed_by)
- `ix_job_changes_job_id_changed_at`: btree (job_id, changed_at)

**Checks**

- `ck_job_changes_field`: (((field) = ANY ((ARRAY['created', 'stage', 'agreed_handover', 'expected_handover', 'budget_cents', 'manager', 'deleted', 'restored']))))
- `ck_job_changes_stage_values`: ((((field) <> 'stage') OR ((from_value IS NOT NULL) AND (to_value IS NOT NULL) AND (from_value = ANY (ARRAY['design_approvals', 'ordering', 'on_site', 'handover', 'done'])) AND (to_value = ANY (ARRAY['design_approvals', 'ordering', 'on_site', 'handover', 'done'])) AND (from_value <> to_value))))

### ops.jobs

One fit-out after its deal is won (PLAN-V35): the client (the HubSpot company's id as our copy keeps it, and its name), the deal (one deal makes one job, deleted or not), the site, the project manager, the stage, the start and handover dates, the budget and what is spent in whole cents, how much is done, a note, where it came from (a won deal, by hand or the old tool's file), a version that goes up at every change, and a soft delete. No email address or phone number.

| Column | Type | Null | Key | Note |
|---|---|---|---|---|
| `id` | uuid | no | PK |  |
| `client_name` | varchar(300) | no |  |  |
| `hubspot_company_id` | varchar(32) | yes |  |  |
| `hubspot_deal_id` | varchar(32) | yes |  |  |
| `deal_name` | varchar(300) | yes |  |  |
| `site_address` | text | no |  |  |
| `manager_id` | uuid | yes | FK -> core.users.id (set null) |  |
| `stage` | varchar(24) | no |  |  |
| `start_on` | date | yes |  |  |
| `agreed_handover` | date | yes |  |  |
| `expected_handover` | date | yes |  |  |
| `handed_over_on` | date | yes |  |  |
| `budget_cents` | bigint | yes |  |  |
| `spent_cents` | bigint | no |  |  |
| `percent_done` | smallint | no |  |  |
| `note` | text | no |  |  |
| `source` | varchar(16) | no |  |  |
| `version` | integer | no |  |  |
| `created_by` | uuid | yes | FK -> core.users.id (set null) |  |
| `created_at` | timestamptz | no |  |  |
| `updated_at` | timestamptz | no |  |  |
| `deleted_at` | timestamptz | yes |  |  |
| `deleted_by` | uuid | yes | FK -> core.users.id (set null) |  |

**Indexes**

- `ix_jobs_created_at`: btree (created_at)
- `ix_jobs_hubspot_company_id`: btree (hubspot_company_id)
- `ix_jobs_manager_id`: btree (manager_id)
- `ix_jobs_stage`: btree (stage)
- `uq_jobs_csv_client_site`: unique btree (lower((client_name)::text), lower(btrim(site_address))) WHERE ((source)::text = 'csv'::text)
- `uq_jobs_hubspot_deal_id`: unique btree (hubspot_deal_id) WHERE (hubspot_deal_id IS NOT NULL)

**Checks**

- `ck_jobs_agreed_after_start`: (((start_on IS NULL) OR (agreed_handover IS NULL) OR (agreed_handover >= start_on)))
- `ck_jobs_budget_cents`: (((budget_cents IS NULL) OR ((budget_cents >= 0) AND (budget_cents <= '100000000000'))))
- `ck_jobs_client_name`: ((((client_name) = btrim((client_name))) AND ((char_length((client_name)) >= 1) AND (char_length((client_name)) <= 300))))
- `ck_jobs_deal_source`: ((((source) <> 'deal') OR (hubspot_deal_id IS NOT NULL)))
- `ck_jobs_deleted`: (((deleted_by IS NULL) OR (deleted_at IS NOT NULL)))
- `ck_jobs_expected_after_start`: (((start_on IS NULL) OR (expected_handover IS NULL) OR (expected_handover >= start_on)))
- `ck_jobs_handed_over`: (((handed_over_on IS NULL) OR ((stage) = 'done')))
- `ck_jobs_note`: ((char_length(note) <= 4000))
- `ck_jobs_percent_done`: (((percent_done >= 0) AND (percent_done <= 100)))
- `ck_jobs_site_address`: ((char_length(site_address) <= 500))
- `ck_jobs_source`: (((source) = ANY ((ARRAY['deal', 'hand', 'csv']))))
- `ck_jobs_spent_cents`: (((spent_cents >= 0) AND (spent_cents <= '100000000000')))
- `ck_jobs_stage`: (((stage) = ANY ((ARRAY['design_approvals', 'ordering', 'on_site', 'handover', 'done']))))
- `ck_jobs_version`: ((version >= 1))

### ops.variations

A job's changes the client must approve (PLAN-V35): what, the amount in cents (a credit is below zero), the day sent, waiting, approved or declined, and the day decided.

| Column | Type | Null | Key | Note |
|---|---|---|---|---|
| `id` | uuid | no | PK |  |
| `job_id` | uuid | no | FK -> ops.jobs.id (cascade) |  |
| `description` | text | no |  |  |
| `amount_cents` | bigint | no |  |  |
| `sent_on` | date | no |  |  |
| `status` | varchar(16) | no |  |  |
| `decided_on` | date | yes |  |  |
| `created_by` | uuid | yes | FK -> core.users.id (set null) |  |
| `created_at` | timestamptz | no |  |  |
| `updated_at` | timestamptz | no |  |  |

**Indexes**

- `ix_variations_job_id`: btree (job_id)
- `ix_variations_status_sent_on`: btree (status, sent_on)

**Checks**

- `ck_variations_amount_cents`: (((amount_cents >= '-100000000000') AND (amount_cents <= '100000000000')))
- `ck_variations_decided`: ((((status) = 'waiting') = (decided_on IS NULL)))
- `ck_variations_decided_after_sent`: (((decided_on IS NULL) OR (decided_on >= sent_on)))
- `ck_variations_description`: (((description = btrim(description)) AND ((char_length(description) >= 1) AND (char_length(description) <= 1000))))
- `ck_variations_status`: (((status) = ANY ((ARRAY['waiting', 'approved', 'declined']))))

## Tables in strategy_meeting

The Strategy meeting only (PLAN-V38): the key projects list and its history, status updates, meetings with their copies of the list, notes, actions, agreed changes, what was sent, Remind, what AI found, and the AI text written ahead.

### strategy_meeting.actions

What a person agreed to do in a meeting (PLAN-V38): the owner, the due date, the deal and its HubSpot task, done or closed, the newer action that replaces it, and Looks done with its proof.

| Column | Type | Null | Key | Note |
|---|---|---|---|---|
| `id` | uuid | no | PK |  |
| `meeting_id` | uuid | no | FK -> strategy_meeting.meetings.id (cascade) |  |
| `project_id` | uuid | yes | FK -> strategy_meeting.projects.id (set null) |  |
| `note_id` | uuid | yes | FK -> strategy_meeting.notes.id (set null) |  |
| `hubspot_deal_id` | varchar(32) | yes | soft -> core.hubspot_deals.hubspot_deal_id | the same reason |
| `what` | text | no |  |  |
| `owner_id` | uuid | yes | FK -> core.users.id (set null) |  |
| `due_on` | date | no |  |  |
| `status` | varchar(8) | no |  |  |
| `done_at` | timestamptz | yes |  |  |
| `done_by` | uuid | yes | FK -> core.users.id (set null) |  |
| `replaced_by_id` | uuid | yes | FK -> strategy_meeting.actions.id (set null) |  |
| `hubspot_task_id` | varchar(32) | yes |  |  |
| `task_gone_at` | timestamptz | yes |  |  |
| `looks_done` | text | yes |  |  |
| `looks_done_at` | timestamptz | yes |  |  |
| `looks_done_dismissed_at` | timestamptz | yes |  |  |
| `created_by` | uuid | yes | FK -> core.users.id (set null) |  |
| `version` | integer | no |  |  |
| `created_at` | timestamptz | no |  |  |
| `updated_at` | timestamptz | no |  |  |

**Indexes**

- `ix_actions_meeting_id`: btree (meeting_id)
- `ix_actions_owner_id_status_due_on`: btree (owner_id, status, due_on)
- `ix_actions_project_id`: btree (project_id)
- `uq_actions_hubspot_task_id`: unique btree (hubspot_task_id) WHERE (hubspot_task_id IS NOT NULL)

**Checks**

- `ck_actions_done`: ((((status) = 'open') = (done_at IS NULL)))
- `ck_actions_looks_done`: (((looks_done IS NULL) OR ((looks_done_at IS NOT NULL) AND (char_length(looks_done) <= 500))))
- `ck_actions_not_itself`: (((replaced_by_id IS NULL) OR (replaced_by_id <> id)))
- `ck_actions_status`: (((status) = ANY ((ARRAY['open', 'done', 'closed']))))
- `ck_actions_version`: ((version >= 1))
- `ck_actions_what`: (((what = btrim(what)) AND ((char_length(what) >= 1) AND (char_length(what) <= 500))))

### strategy_meeting.agreed_changes

The HubSpot changes a meeting agreed (PLAN-V38): a deal's field from and to, a task's new due date, or an old task closed.

| Column | Type | Null | Key | Note |
|---|---|---|---|---|
| `id` | uuid | no | PK |  |
| `meeting_id` | uuid | no | FK -> strategy_meeting.meetings.id (cascade) |  |
| `project_id` | uuid | yes | FK -> strategy_meeting.projects.id (set null) |  |
| `note_id` | uuid | yes | FK -> strategy_meeting.notes.id (set null) |  |
| `action_id` | uuid | yes | FK -> strategy_meeting.actions.id (set null) |  |
| `hubspot_deal_id` | varchar(32) | yes | soft -> core.hubspot_deals.hubspot_deal_id | the same reason |
| `kind` | varchar(16) | no |  |  |
| `field` | varchar(32) | yes |  |  |
| `from_value` | text | yes |  |  |
| `to_value` | text | yes |  |  |
| `created_by` | uuid | yes | FK -> core.users.id (set null) |  |
| `created_at` | timestamptz | no |  |  |

**Indexes**

- `ix_agreed_changes_meeting_id`: btree (meeting_id)

**Checks**

- `ck_agreed_changes_deal_field`: ((((kind) <> 'deal') OR ((field IS NOT NULL) AND (hubspot_deal_id IS NOT NULL))))
- `ck_agreed_changes_kind`: (((kind) = ANY ((ARRAY['deal', 'task_due', 'task_close']))))

### strategy_meeting.findings

What AI found in a meeting's notes or transcript (PLAN-V38): what the live notes missed and its recommendations, each with a short quote, who said it and when. The transcript itself is never kept.

| Column | Type | Null | Key | Note |
|---|---|---|---|---|
| `id` | uuid | no | PK |  |
| `meeting_id` | uuid | no | FK -> strategy_meeting.meetings.id (cascade) |  |
| `project_id` | uuid | yes | FK -> strategy_meeting.projects.id (set null) |  |
| `source` | varchar(16) | no |  |  |
| `kind` | varchar(16) | no |  |  |
| `recommend_kind` | varchar(16) | yes |  |  |
| `what` | text | no |  |  |
| `why` | text | yes |  |  |
| `quote` | text | yes |  | The words AI heard, 300 characters at most. |
| `said_by` | varchar(200) | yes |  |  |
| `said_at_seconds` | integer | yes |  |  |
| `state` | varchar(16) | no |  |  |
| `action_id` | uuid | yes | FK -> strategy_meeting.actions.id (set null) |  |
| `decided_by` | uuid | yes | FK -> core.users.id (set null) |  |
| `decided_at` | timestamptz | yes |  |  |
| `created_at` | timestamptz | no |  |  |
| `updated_at` | timestamptz | no |  |  |

**Indexes**

- `ix_findings_meeting_id`: btree (meeting_id)

**Checks**

- `ck_findings_kind`: (((kind) = ANY ((ARRAY['missed', 'recommend']))))
- `ck_findings_quote_length`: ((char_length(quote) <= 300))
- `ck_findings_recommend_kind`: (((((kind) = 'recommend') = (recommend_kind IS NOT NULL)) AND ((recommend_kind IS NULL) OR ((recommend_kind) = ANY ((ARRAY['action', 'change', 'talk_first', 'other']))))))
- `ck_findings_said_at_seconds`: (((said_at_seconds IS NULL) OR (said_at_seconds >= 0)))
- `ck_findings_source`: (((source) = ANY ((ARRAY['notes', 'transcript']))))
- `ck_findings_state`: (((state) = ANY ((ARRAY['new', 'added', 'not_now']))))
- `ck_findings_what_length`: (((btrim(what) <> '') AND (char_length(what) <= 1000) AND (char_length(why) <= 1000)))

### strategy_meeting.meeting_projects

Each meeting's copy of the list as it stood (PLAN-V38): the section, the order, the value in whole cents, the dates, the rating, the status, the next action, the reps, the flags, ready, and discussed or nothing to discuss.

| Column | Type | Null | Key | Note |
|---|---|---|---|---|
| `id` | uuid | no | PK |  |
| `meeting_id` | uuid | no | FK -> strategy_meeting.meetings.id (cascade) |  |
| `project_id` | uuid | yes | FK -> strategy_meeting.projects.id (set null) |  |
| `hubspot_deal_id` | varchar(32) | no | soft -> core.hubspot_deals.hubspot_deal_id | a meeting's copy keeps the deal as it stood that day |
| `deal_name` | varchar(300) | no |  |  |
| `company_name` | varchar(300) | yes |  |  |
| `section` | varchar(16) | no |  |  |
| `position` | integer | no |  |  |
| `amount_cents` | bigint | yes |  |  |
| `close_on` | date | yes |  |  |
| `strategy_on` | date | yes |  |  |
| `rating` | smallint | yes |  |  |
| `status_text` | text | yes |  |  |
| `next_action` | text | yes |  |  |
| `next_action_on` | date | yes |  |  |
| `owner_id` | uuid | yes | FK -> core.users.id (set null) |  |
| `owner_name` | varchar(200) | yes |  |  |
| `cr_rep_id` | uuid | yes | FK -> core.users.id (set null) |  |
| `cr_rep_name` | varchar(200) | yes |  |  |
| `flags` | jsonb | no |  |  |
| `ready` | boolean | no |  | Ready when the meeting started (the Ready rule). |
| `discussed_at` | timestamptz | yes |  |  |
| `nothing_to_discuss` | boolean | no |  |  |
| `created_at` | timestamptz | no |  |  |

**Indexes**

- `ix_meeting_projects_project_id`: btree (project_id)
- `uq_meeting_projects_meeting_id_hubspot_deal_id`: unique btree (meeting_id, hubspot_deal_id)

**Checks**

- `ck_meeting_projects_amount_cents`: (((amount_cents IS NULL) OR ((amount_cents >= 0) AND (amount_cents <= '100000000000'))))
- `ck_meeting_projects_discussed_or_not`: ((NOT (nothing_to_discuss AND (discussed_at IS NOT NULL))))
- `ck_meeting_projects_position`: (("position" >= 0))
- `ck_meeting_projects_rating`: (((rating IS NULL) OR ((rating >= 1) AND (rating <= 5))))
- `ck_meeting_projects_section`: (((section) = ANY ((ARRAY['bd_now', 'bd_next', 'bd_focus', 'cr_now', 'cr_next']))))

### strategy_meeting.meetings

One strategy meeting (PLAN-V38), from Start meeting to the minutes: the chair, the times, the step on screen, who came, AI's summary and the edited one, where a transcript came from (never the transcript), and when the minutes and the summary were sent. At most one is open.

| Column | Type | Null | Key | Note |
|---|---|---|---|---|
| `id` | uuid | no | PK |  |
| `meeting_on` | date | no |  |  |
| `chair_id` | uuid | yes | FK -> core.users.id (set null) |  |
| `state` | varchar(8) | no |  |  |
| `started_at` | timestamptz | no |  |  |
| `ended_at` | timestamptz | yes |  |  |
| `at_step` | integer | no |  |  |
| `came` | jsonb | no |  |  |
| `ai_summary` | text | yes |  |  |
| `summary` | text | yes |  |  |
| `summary_edited_by` | uuid | yes | FK -> core.users.id (set null) |  |
| `summary_edited_at` | timestamptz | yes |  |  |
| `ai_note` | text | yes |  |  |
| `transcript_source` | varchar(16) | yes |  |  |
| `transcript_read_at` | timestamptz | yes |  |  |
| `minutes_sent_at` | timestamptz | yes |  |  |
| `summary_sent_at` | timestamptz | yes |  |  |
| `cost_usd` | numeric(12,6) | no |  |  |
| `version` | integer | no |  |  |
| `created_at` | timestamptz | no |  |  |
| `updated_at` | timestamptz | no |  |  |

**Indexes**

- `ix_meetings_meeting_on`: btree (meeting_on)
- `uq_meetings_open`: unique btree (state) WHERE ((state)::text = 'open'::text)

**Checks**

- `ck_meetings_at_step`: ((at_step >= 0))
- `ck_meetings_cost`: ((cost_usd >= (0)))
- `ck_meetings_ended`: ((((state) = 'ended') = (ended_at IS NOT NULL)))
- `ck_meetings_ended_after_start`: (((ended_at IS NULL) OR (ended_at >= started_at)))
- `ck_meetings_state`: (((state) = ANY ((ARRAY['open', 'ended']))))
- `ck_meetings_summary_length`: (((char_length(ai_summary) <= 8000) AND (char_length(summary) <= 8000)))
- `ck_meetings_transcript`: (((transcript_source IS NULL) = (transcript_read_at IS NULL)))
- `ck_meetings_transcript_source`: (((transcript_source IS NULL) OR ((transcript_source) = ANY ((ARRAY['teams', 'zoom', 'meet', 'other', 'pasted'])))))
- `ck_meetings_version`: ((version >= 1))

### strategy_meeting.notes

What was said or typed in a meeting (PLAN-V38), saved as it was made, with what AI made of it. The browser's own key saves a note sent twice once.

| Column | Type | Null | Key | Note |
|---|---|---|---|---|
| `id` | uuid | no | PK |  |
| `meeting_id` | uuid | no | FK -> strategy_meeting.meetings.id (cascade) |  |
| `project_id` | uuid | yes | FK -> strategy_meeting.projects.id (set null) |  |
| `author_id` | uuid | yes | FK -> core.users.id (set null) |  |
| `client_key` | varchar(64) | no |  | The browser's own key: a note sent twice saves once. |
| `body` | text | no |  |  |
| `ai_state` | varchar(16) | no |  |  |
| `ai_result` | jsonb | yes |  |  |
| `ai_note` | text | yes |  |  |
| `cost_usd` | numeric(12,6) | no |  |  |
| `created_at` | timestamptz | no |  |  |
| `updated_at` | timestamptz | no |  |  |

**Indexes**

- `uq_notes_meeting_id_client_key`: unique btree (meeting_id, client_key)

**Checks**

- `ck_notes_ai_state`: (((ai_state) = ANY ((ARRAY['waiting', 'done', 'kept', 'failed']))))
- `ck_notes_body_length`: (((btrim(body) <> '') AND (char_length(body) <= 4000)))
- `ck_notes_client_key`: (((char_length((client_key)) >= 1) AND (char_length((client_key)) <= 64)))
- `ck_notes_cost`: ((cost_usd >= (0)))
- `ck_notes_failed`: ((((ai_state) <> 'failed') OR (ai_note IS NOT NULL)))

### strategy_meeting.project_changes

The list's history (PLAN-V38): added, taken off, moved, and the fields kept in Contour HQ, with the value before and after, who, when and where the change was made.

| Column | Type | Null | Key | Note |
|---|---|---|---|---|
| `id` | uuid | no | PK |  |
| `project_id` | uuid | no | FK -> strategy_meeting.projects.id (cascade) |  |
| `changed_by` | uuid | yes | FK -> core.users.id (set null) |  |
| `changed_at` | timestamptz | no |  |  |
| `field` | varchar(16) | no |  |  |
| `from_value` | text | yes |  |  |
| `to_value` | text | yes |  |  |
| `via` | varchar(16) | no |  |  |
| `update_id` | uuid | yes | FK -> strategy_meeting.updates.id (set null) |  |
| `meeting_id` | uuid | yes | FK -> strategy_meeting.meetings.id (set null) |  |

**Indexes**

- `ix_project_changes_project_id_changed_at`: btree (project_id, changed_at)

**Checks**

- `ck_project_changes_field`: (((field) = ANY ((ARRAY['added', 'taken_off', 'group', 'focus', 'rating', 'strategy_on', 'cr_rep', 'talk_first', 'close_date', 'next_action']))))
- `ck_project_changes_via`: (((via) = ANY ((ARRAY['hand', 'set_up', 'update', 'hubspot', 'list_check', 'meeting']))))

### strategy_meeting.projects

The key projects list (PLAN-V38): one row for each HubSpot deal ever on it, with its names as they were, its group (BD or CR), Focus follow-up, the rating, the strategy date, the Client relations rep kept here, a day to talk about it first, who added it, and a taking off that keeps the row and its history.

| Column | Type | Null | Key | Note |
|---|---|---|---|---|
| `id` | uuid | no | PK |  |
| `hubspot_deal_id` | varchar(32) | no | soft -> core.hubspot_deals.hubspot_deal_id | a deal HubSpot removes leaves our copy, and the list keeps its history |
| `deal_name` | varchar(300) | no |  |  |
| `company_name` | varchar(300) | yes |  |  |
| `group_key` | varchar(8) | no |  | bd (Business development) or cr (Client relations). |
| `focus` | boolean | no |  |  |
| `rating` | smallint | yes |  |  |
| `strategy_on` | date | yes |  |  |
| `cr_rep_id` | uuid | yes | FK -> core.users.id (set null) |  |
| `talk_first_on` | date | yes |  |  |
| `added_by` | uuid | yes | FK -> core.users.id (set null) |  |
| `added_at` | timestamptz | no |  |  |
| `removed_by` | uuid | yes | FK -> core.users.id (set null) |  |
| `removed_at` | timestamptz | yes |  | Taken off the list. The row and its history stay. |
| `version` | integer | no |  |  |
| `created_at` | timestamptz | no |  |  |
| `updated_at` | timestamptz | no |  |  |

**Indexes**

- `uq_projects_hubspot_deal_id`: unique btree (hubspot_deal_id)

**Checks**

- `ck_projects_deal_name`: ((((deal_name) = btrim((deal_name))) AND ((char_length((deal_name)) >= 1) AND (char_length((deal_name)) <= 300))))
- `ck_projects_focus_bd`: (((NOT focus) OR ((group_key) = 'bd')))
- `ck_projects_group_key`: (((group_key) = ANY ((ARRAY['bd', 'cr']))))
- `ck_projects_rating`: (((rating IS NULL) OR ((rating >= 1) AND (rating <= 5))))
- `ck_projects_removed`: (((removed_by IS NULL) OR (removed_at IS NOT NULL)))
- `ck_projects_version`: ((version >= 1))

### strategy_meeting.reminders

Each Remind email (PLAN-V38): who was reminded, by whom, the Melbourne day and the meeting. At most one a person and day.

| Column | Type | Null | Key | Note |
|---|---|---|---|---|
| `id` | uuid | no | PK |  |
| `person_id` | uuid | yes | FK -> core.users.id (set null) |  |
| `sent_by` | uuid | yes | FK -> core.users.id (set null) |  |
| `sent_on` | date | no |  |  |
| `meeting_on` | date | no |  |  |
| `sent_at` | timestamptz | no |  |  |

**Indexes**

- `uq_reminders_person_id_sent_on`: unique btree (person_id, sent_on)

### strategy_meeting.sends

Each part the minutes send (PLAN-V38): a task, a task's change, a deal's change, a deal's note or an email, with its own key so a retry never sends it twice, its state and the HubSpot write it made. An email names its person, never an address.

| Column | Type | Null | Key | Note |
|---|---|---|---|---|
| `id` | uuid | no | PK |  |
| `meeting_id` | uuid | no | FK -> strategy_meeting.meetings.id (cascade) |  |
| `kind` | varchar(16) | no |  |  |
| `key` | varchar(120) | no |  | The part's own key in its meeting: never sent twice. |
| `action_id` | uuid | yes | FK -> strategy_meeting.actions.id (set null) |  |
| `change_id` | uuid | yes | FK -> strategy_meeting.agreed_changes.id (set null) |  |
| `project_id` | uuid | yes | FK -> strategy_meeting.projects.id (set null) |  |
| `person_id` | uuid | yes | FK -> core.users.id (set null) |  |
| `hubspot_deal_id` | varchar(32) | yes | soft -> core.hubspot_deals.hubspot_deal_id | the same reason |
| `state` | varchar(16) | no |  |  |
| `hubspot_write_id` | uuid | yes | FK -> core.hubspot_writes.id (set null) |  |
| `error` | text | yes |  |  |
| `tries` | smallint | no |  |  |
| `sent_at` | timestamptz | yes |  |  |
| `created_at` | timestamptz | no |  |  |
| `updated_at` | timestamptz | no |  |  |

**Indexes**

- `uq_sends_meeting_id_key`: unique btree (meeting_id, key)

**Checks**

- `ck_sends_error`: ((((state) <> 'failed') OR (error IS NOT NULL)))
- `ck_sends_key`: (((char_length((key)) >= 1) AND (char_length((key)) <= 120)))
- `ck_sends_kind`: (((kind) = ANY ((ARRAY['task', 'task_change', 'deal_change', 'deal_note', 'email', 'summary_email']))))
- `ck_sends_sent`: ((((state) = 'sent') = (sent_at IS NOT NULL)))
- `ck_sends_state`: (((state) = ANY ((ARRAY['waiting', 'sending', 'sent', 'failed', 'skipped']))))
- `ck_sends_tries`: ((tries >= 0))

### strategy_meeting.update_fields

A draft's suggested fills and the rep's own changes to a deal's fields (PLAN-V38): one a field, its value in its own typed column (money in whole cents), its source, and whether it is filled.

| Column | Type | Null | Key | Note |
|---|---|---|---|---|
| `id` | uuid | no | PK |  |
| `update_id` | uuid | no | FK -> strategy_meeting.updates.id (cascade) |  |
| `field` | varchar(16) | no |  |  |
| `source` | varchar(8) | no |  |  |
| `value_on` | date | yes |  |  |
| `value_cents` | bigint | yes |  |  |
| `value_int` | smallint | yes |  |  |
| `value_text` | varchar(8) | yes |  |  |
| `value_flag` | boolean | yes |  |  |
| `old_text` | text | yes |  |  |
| `why` | text | yes |  |  |
| `fill` | boolean | no |  | False after Don't fill: the value isn't written. |
| `created_at` | timestamptz | no |  |  |
| `updated_at` | timestamptz | no |  |  |

**Indexes**

- `uq_update_fields_update_id_field`: unique btree (update_id, field)

**Checks**

- `ck_update_fields_field`: (((field) = ANY ((ARRAY['close_date', 'strategy_on', 'amount', 'rating', 'group', 'focus', 'take_off']))))
- `ck_update_fields_one_value`: (((num_nonnulls(value_on, value_cents, value_int, value_text, value_flag) <= 1) AND (((source) <> 'ai') OR (num_nonnulls(value_on, value_cents, value_int, value_text, value_flag) = 1))))
- `ck_update_fields_source`: (((source) = ANY ((ARRAY['ai', 'rep']))))
- `ck_update_fields_value_cents`: (((value_cents IS NULL) OR (((field) = 'amount') AND ((value_cents >= 0) AND (value_cents <= '100000000000')))))
- `ck_update_fields_value_flag`: (((value_flag IS NULL) OR ((field) = ANY ((ARRAY['focus', 'take_off'])))))
- `ck_update_fields_value_int`: (((value_int IS NULL) OR (((field) = 'rating') AND ((value_int >= 1) AND (value_int <= 5)))))
- `ck_update_fields_value_on`: (((value_on IS NULL) OR ((field) = ANY ((ARRAY['close_date', 'strategy_on'])))))
- `ck_update_fields_value_text`: (((value_text IS NULL) OR (((field) = 'group') AND ((value_text) = ANY ((ARRAY['bd', 'cr']))))))

### strategy_meeting.updates

One status update a project and meeting day (PLAN-V38): AI's draft and what it is from, code's own draft, the rep's choice and next action, what was saved, by whom and when, its state, the HubSpot write it made, and the cost.

| Column | Type | Null | Key | Note |
|---|---|---|---|---|
| `id` | uuid | no | PK |  |
| `project_id` | uuid | no | FK -> strategy_meeting.projects.id (cascade) |  |
| `meeting_on` | date | no |  | The meeting day the update is for (Melbourne). |
| `owner_id` | uuid | yes | FK -> core.users.id (set null) |  |
| `state` | varchar(16) | no |  |  |
| `choice` | varchar(16) | no |  | draft (AI's, else code's), own (the rep's words) or keep_old (HubSpot left as it is). |
| `ai_text` | text | yes |  |  |
| `ai_next_action` | text | yes |  |  |
| `ai_next_action_on` | date | yes |  |  |
| `ai_sources` | jsonb | no |  |  |
| `ai_note` | text | yes |  |  |
| `ai_made_at` | timestamptz | yes |  |  |
| `code_text` | text | no |  |  |
| `own_text` | text | yes |  |  |
| `next_action` | text | yes |  |  |
| `next_action_on` | date | yes |  |  |
| `next_action_owner_id` | uuid | yes | FK -> core.users.id (set null) |  |
| `saved_text` | text | yes |  |  |
| `saved_next_action` | text | yes |  |  |
| `saved_next_action_on` | date | yes |  |  |
| `saved_next_action_owner_id` | uuid | yes | FK -> core.users.id (set null) |  |
| `saved_by` | uuid | yes | FK -> core.users.id (set null) |  |
| `saved_at` | timestamptz | yes |  |  |
| `hubspot_write_id` | uuid | yes | FK -> core.hubspot_writes.id (set null) |  |
| `error` | text | yes |  |  |
| `cost_usd` | numeric(12,6) | no |  |  |
| `version` | integer | no |  |  |
| `created_at` | timestamptz | no |  |  |
| `updated_at` | timestamptz | no |  |  |

**Indexes**

- `ix_updates_owner_id_meeting_on`: btree (owner_id, meeting_on)
- `uq_updates_project_id_meeting_on`: unique btree (project_id, meeting_on)

**Checks**

- `ck_updates_choice`: (((choice) = ANY ((ARRAY['draft', 'own', 'keep_old']))))
- `ck_updates_cost`: ((cost_usd >= (0)))
- `ck_updates_error`: ((((state) <> 'not_saved') OR (error IS NOT NULL)))
- `ck_updates_next_action_length`: (((char_length(ai_next_action) <= 500) AND (char_length(next_action) <= 500) AND (char_length(saved_next_action) <= 500)))
- `ck_updates_own_text_given`: ((((choice) <> 'own') OR (own_text IS NOT NULL)))
- `ck_updates_saved`: ((((state) <> 'saved') OR (saved_at IS NOT NULL)))
- `ck_updates_state`: (((state) = ANY ((ARRAY['draft', 'saving', 'saved', 'not_saved']))))
- `ck_updates_text_length`: (((char_length(code_text) <= 4000) AND (char_length(ai_text) <= 4000) AND (char_length(own_text) <= 4000) AND (char_length(saved_text) <= 4000)))
- `ck_updates_version`: ((version >= 1))

### strategy_meeting.written_ahead

The Strategy meeting's AI text written ahead by a job (PLAN-V38), one a kind and subject: the question to ask, the win plan, the handover note, news, the monthly list check, a head start and the realistic total's Why. Claude's checked lines, code's own, the sources, the edited text and the cost. A page only reads it.

| Column | Type | Null | Key | Note |
|---|---|---|---|---|
| `id` | uuid | no | PK |  |
| `kind` | varchar(24) | no |  |  |
| `subject` | varchar(80) | no |  | What it is about: a project's or an action's id, or a period like 2027-Q1. |
| `project_id` | uuid | yes | FK -> strategy_meeting.projects.id (cascade) |  |
| `action_id` | uuid | yes | FK -> strategy_meeting.actions.id (cascade) |  |
| `status` | varchar(16) | no |  |  |
| `facts` | jsonb | no |  |  |
| `facts_key` | varchar(64) | yes |  |  |
| `lines` | jsonb | yes |  |  |
| `code_lines` | jsonb | no |  |  |
| `sources` | jsonb | no |  |  |
| `extra` | jsonb | no |  |  |
| `ai_written` | boolean | no |  |  |
| `edited_text` | text | yes |  |  |
| `edited_by` | uuid | yes | FK -> core.users.id (set null) |  |
| `edited_at` | timestamptz | yes |  |  |
| `error` | text | yes |  |  |
| `cost_usd` | numeric(12,6) | no |  |  |
| `made_at` | timestamptz | yes |  |  |
| `created_at` | timestamptz | no |  |  |
| `updated_at` | timestamptz | no |  |  |

**Indexes**

- `ix_written_ahead_action_id`: btree (action_id)
- `ix_written_ahead_project_id`: btree (project_id)
- `uq_written_ahead_kind_subject`: unique btree (kind, subject)

**Checks**

- `ck_written_ahead_cost`: ((cost_usd >= (0)))
- `ck_written_ahead_edited`: (((edited_by IS NULL) OR (edited_at IS NOT NULL)))
- `ck_written_ahead_edited_length`: ((char_length(edited_text) <= 8000))
- `ck_written_ahead_error`: ((((status) <> 'failed') OR (error IS NOT NULL)))
- `ck_written_ahead_kind`: (((kind) = ANY ((ARRAY['question', 'win_plan', 'handover', 'news', 'list_check', 'head_start', 'realistic_total']))))
- `ck_written_ahead_status`: (((status) = ANY ((ARRAY['drafting', 'ready', 'failed']))))
- `ck_written_ahead_subject`: ((btrim((subject)) <> ''))
