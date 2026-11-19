-- Calendar v1: independent activities default to personal. Deadlines are NOT backfilled as meetings.
ALTER TABLE activities
  ADD COLUMN start_at timestamptz,
  ADD COLUMN end_at timestamptz,
  ADD COLUMN timezone text NOT NULL DEFAULT 'UTC',
  ADD COLUMN all_day boolean NOT NULL DEFAULT false,
  ADD COLUMN visibility text NOT NULL DEFAULT 'personal',
  ADD COLUMN team_id uuid REFERENCES teams(id) ON DELETE RESTRICT,
  ADD COLUMN reminder_minutes jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN reminder_channel text NOT NULL DEFAULT 'none',
  ADD COLUMN calendar_sync_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN version integer NOT NULL DEFAULT 1,
  ADD CONSTRAINT activities_visibility_check CHECK (visibility IN ('workspace','team','personal')),
  ADD CONSTRAINT activities_team_check CHECK ((visibility = 'team' AND team_id IS NOT NULL) OR (visibility <> 'team' AND team_id IS NULL)),
  ADD CONSTRAINT activities_schedule_check CHECK ((start_at IS NULL AND end_at IS NULL) OR (start_at IS NOT NULL AND end_at > start_at)),
  ADD CONSTRAINT activities_reminder_channel_check CHECK (reminder_channel IN ('none','local','google')),
  ADD CONSTRAINT activities_calendar_schedule_check CHECK (NOT calendar_sync_enabled OR start_at IS NOT NULL);
CREATE INDEX activities_workspace_start_index ON activities(workspace_id,start_at);
CREATE INDEX activities_workspace_visibility_team_index ON activities(workspace_id,visibility,team_id);

CREATE TABLE calendar_connections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  membership_id uuid NOT NULL REFERENCES workspace_memberships(id) ON DELETE CASCADE,
  provider text NOT NULL DEFAULT 'google', account_label text, refresh_token_encrypted text,
  calendar_id text, calendar_name text, enabled boolean NOT NULL DEFAULT true,
  status text NOT NULL DEFAULT 'unconfigured', last_error_code text,
  sync_token text, pull_page_token text, pull_sync_token text,
  last_sync_at timestamptz, last_reconciled_at timestamptz, next_poll_at timestamptz NOT NULL DEFAULT now(),
  lease_token uuid, lease_until timestamptz, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX calendar_connections_membership_unique ON calendar_connections(workspace_id,membership_id,provider);
CREATE INDEX calendar_connections_poll_index ON calendar_connections(next_poll_at);
CREATE TABLE calendar_oauth_states (
  state_hash text PRIMARY KEY, connection_id uuid NOT NULL REFERENCES calendar_connections(id) ON DELETE CASCADE,
  workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  membership_id uuid NOT NULL REFERENCES workspace_memberships(id) ON DELETE CASCADE,
  session_id uuid NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL, consumed_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX calendar_oauth_states_expires_index ON calendar_oauth_states(expires_at);
CREATE TABLE calendar_event_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  connection_id uuid NOT NULL REFERENCES calendar_connections(id) ON DELETE CASCADE,
  activity_id uuid NOT NULL REFERENCES activities(id) ON DELETE CASCADE, calendar_id text NOT NULL, event_id text NOT NULL,
  generation integer NOT NULL DEFAULT 1, state text NOT NULL DEFAULT 'pending', etag text,
  last_synced_version integer, snapshot jsonb, last_error_code text, last_sync_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX calendar_event_links_activity_unique ON calendar_event_links(connection_id,activity_id,calendar_id);
CREATE UNIQUE INDEX calendar_event_links_event_unique ON calendar_event_links(connection_id,calendar_id,event_id);
CREATE INDEX calendar_event_links_activity_index ON calendar_event_links(workspace_id,activity_id);
CREATE TABLE calendar_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  connection_id uuid NOT NULL REFERENCES calendar_connections(id) ON DELETE CASCADE,
  activity_id uuid REFERENCES activities(id) ON DELETE CASCADE, activity_version integer, kind text NOT NULL,
  dedupe_key text NOT NULL, payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  state text NOT NULL DEFAULT 'pending', attempts integer NOT NULL DEFAULT 0, run_at timestamptz NOT NULL DEFAULT now(),
  lease_token uuid, lease_until timestamptz, last_error_code text,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX calendar_jobs_dedupe_unique ON calendar_jobs(dedupe_key);
CREATE INDEX calendar_jobs_claim_index ON calendar_jobs(state,run_at,lease_until);
CREATE INDEX calendar_jobs_connection_index ON calendar_jobs(connection_id,state);
CREATE TABLE calendar_watches (
  id uuid PRIMARY KEY, connection_id uuid NOT NULL REFERENCES calendar_connections(id) ON DELETE CASCADE,
  calendar_id text NOT NULL, token_hash text NOT NULL, resource_id text, expires_at timestamptz NOT NULL,
  state text NOT NULL DEFAULT 'pending', created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX calendar_watches_connection_index ON calendar_watches(connection_id,expires_at);
CREATE TABLE calendar_conflicts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  connection_id uuid NOT NULL REFERENCES calendar_connections(id) ON DELETE CASCADE,
  link_id uuid NOT NULL REFERENCES calendar_event_links(id) ON DELETE CASCADE,
  activity_id uuid NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
  fields jsonb NOT NULL, base jsonb NOT NULL, crm jsonb NOT NULL, google jsonb NOT NULL,
  activity_version integer NOT NULL, remote_etag text NOT NULL, state text NOT NULL DEFAULT 'open', resolution jsonb,
  created_at timestamptz NOT NULL DEFAULT now(), resolved_at timestamptz
);
CREATE UNIQUE INDEX calendar_conflicts_open_link_unique ON calendar_conflicts(link_id) WHERE state = 'open';
CREATE INDEX calendar_conflicts_connection_state_index ON calendar_conflicts(connection_id,state);
