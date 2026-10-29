export const SCAN_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS scans (
  id uuid PRIMARY KEY,
  access_token_hash text NOT NULL,
  site_url text NOT NULL,
  site_origin text NOT NULL,
  title text,
  prompt text,
  status text NOT NULL,
  stage text NOT NULL,
  progress jsonb NOT NULL DEFAULT '{}'::jsonb,
  limits jsonb NOT NULL,
  secret_ref text NOT NULL,
  detected_components jsonb NOT NULL DEFAULT '[]'::jsonb,
  automation_plan jsonb NOT NULL DEFAULT '{}'::jsonb,
  system_understanding jsonb NOT NULL DEFAULT '{}'::jsonb,
  generated_guidebook jsonb NOT NULL DEFAULT '{}'::jsonb,
  coverage jsonb NOT NULL DEFAULT '{}'::jsonb,
  error_code text,
  error_message text,
  cancel_requested boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  started_at timestamptz,
  completed_at timestamptz,
  expires_at timestamptz NOT NULL
);

ALTER TABLE scans ADD COLUMN IF NOT EXISTS prompt text;
ALTER TABLE scans ADD COLUMN IF NOT EXISTS automation_plan jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE scans ADD COLUMN IF NOT EXISTS system_understanding jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE scans ADD COLUMN IF NOT EXISTS generated_guidebook jsonb NOT NULL DEFAULT '{}'::jsonb;

CREATE TABLE IF NOT EXISTS scan_screens (
  id uuid PRIMARY KEY,
  scan_id uuid NOT NULL REFERENCES scans(id) ON DELETE CASCADE,
  url text NOT NULL,
  canonical_url text NOT NULL,
  title text NOT NULL,
  screen_type text NOT NULL,
  adapter text NOT NULL,
  signature text NOT NULL,
  representative boolean NOT NULL DEFAULT true,
  screenshot_key text,
  full_page_key text,
  target_count integer NOT NULL DEFAULT 0,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (scan_id, signature)
);

CREATE TABLE IF NOT EXISTS scan_targets (
  id text NOT NULL,
  scan_id uuid NOT NULL REFERENCES scans(id) ON DELETE CASCADE,
  screen_id uuid NOT NULL REFERENCES scan_screens(id) ON DELETE CASCADE,
  role text NOT NULL,
  label text NOT NULL,
  locator text NOT NULL,
  href text,
  classification text NOT NULL,
  skip_reason text,
  box jsonb NOT NULL,
  PRIMARY KEY (screen_id, id)
);

CREATE TABLE IF NOT EXISTS scan_links (
  id bigserial PRIMARY KEY,
  scan_id uuid NOT NULL REFERENCES scans(id) ON DELETE CASCADE,
  source_url text NOT NULL,
  target_url text NOT NULL,
  normalized_url text NOT NULL,
  scope text NOT NULL,
  classification text NOT NULL,
  status_code integer,
  ok boolean,
  redirect_chain jsonb NOT NULL DEFAULT '[]'::jsonb,
  skip_reason text,
  error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (scan_id, source_url, normalized_url)
);

CREATE TABLE IF NOT EXISTS scan_inventory (
  id bigserial PRIMARY KEY,
  scan_id uuid NOT NULL REFERENCES scans(id) ON DELETE CASCADE,
  resource_type text NOT NULL,
  resource_id text NOT NULL,
  title text NOT NULL,
  edit_url text,
  public_url text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  UNIQUE (scan_id, resource_type, resource_id)
);

CREATE TABLE IF NOT EXISTS scan_findings (
  id bigserial PRIMARY KEY,
  scan_id uuid NOT NULL REFERENCES scans(id) ON DELETE CASCADE,
  severity text NOT NULL,
  kind text NOT NULL,
  url text,
  message text NOT NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS scan_screens_scan_id_idx ON scan_screens(scan_id);
CREATE INDEX IF NOT EXISTS scan_links_scan_id_idx ON scan_links(scan_id);
CREATE INDEX IF NOT EXISTS scan_inventory_scan_id_idx ON scan_inventory(scan_id);
CREATE INDEX IF NOT EXISTS scans_expires_at_idx ON scans(expires_at);

CREATE TABLE IF NOT EXISTS users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  username text UNIQUE NOT NULL,
  password_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS user_sessions (
  token_hash text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE scans ADD COLUMN IF NOT EXISTS user_id uuid REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE users ADD COLUMN IF NOT EXISTS recovery_code_hash text;
ALTER TABLE users ADD COLUMN IF NOT EXISTS password_changed_at timestamptz;
CREATE INDEX IF NOT EXISTS user_sessions_user_id_idx ON user_sessions(user_id);
CREATE INDEX IF NOT EXISTS scans_user_id_idx ON scans(user_id);
`;
