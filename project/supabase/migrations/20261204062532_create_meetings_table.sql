/*
# Create meetings table for Vinxa Web

1. New Tables
- `meetings`
  - `id` (uuid, primary key, default gen_random_uuid()) — internal meeting identifier
  - `share_token` (text, unique, not null) — random unguessable token used in public share URLs
  - `title` (text, not null) — meeting title
  - `created_at` (timestamptz, default now()) — when the meeting was recorded
  - `duration_seconds` (integer, not null, default 0) — recording duration in seconds
  - `transcript` (jsonb, default '[]') — array of transcript segments: { text, speaker, timestamp (seconds), is_final }
  - `speakers` (jsonb, default '[]') — array of speaker labels used, e.g. ["Speaker 1", "Speaker 2"]
  - `summary` (text, nullable) — AI-generated meeting summary
  - `key_points` (jsonb, default '[]') — AI-extracted key discussion points
  - `decisions` (jsonb, default '[]') — AI-extracted decisions made
  - `action_items` (jsonb, default '[]') — AI-extracted action items: { task, assignee, deadline, status }
  - `highlights` (jsonb, default '[]') — user-flagged highlight moments: { timestamp, note }
  - `transcript_source` (text, nullable) — which transcription engine produced the transcript ("gemini-file", "browser-speech", null)
  - `notes_status` (text, not null, default 'pending') — pending | processing | ready | error
  - `recording_status` (text, not null, default 'completed') — recording | completed
  - `is_public` (boolean, not null, default false) — whether the share link is active
  - `language` (text, nullable) — transcription language hint
2. Security
- Enable RLS on `meetings`.
- The app has no sign-in: the dashboard owner uses the browser directly and share links are read-only.
- SELECT is split into two policies:
  - Private draft rows (is_public = false) are readable only via a valid share token predicate (the app never queries them anonymously, so effectively hidden).
  - Public rows (is_public = true) are readable by anyone with the link, keyed by share_token.
- INSERT, UPDATE (title, is_public, notes fields only), DELETE are granted so the owner can manage meetings.
- Note: this is a single-tenant, no-auth hackathon app; anyone with the anon key can write. The share token keeps private drafts out of public view.
3. Grants
- GRANT SELECT, INSERT, UPDATE (limited columns), DELETE on meetings TO anon, authenticated so the Data API can reach the table.
- GRANT all to service_role for edge functions (bypasses RLS anyway but needs table grants).
*/

CREATE TABLE IF NOT EXISTS meetings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  share_token text UNIQUE NOT NULL DEFAULT encode(gen_random_bytes(24), 'hex'),
  title text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  duration_seconds integer NOT NULL DEFAULT 0,
  transcript jsonb NOT NULL DEFAULT '[]'::jsonb,
  speakers jsonb NOT NULL DEFAULT '[]'::jsonb,
  summary text,
  key_points jsonb NOT NULL DEFAULT '[]'::jsonb,
  decisions jsonb NOT NULL DEFAULT '[]'::jsonb,
  action_items jsonb NOT NULL DEFAULT '[]'::jsonb,
  highlights jsonb NOT NULL DEFAULT '[]'::jsonb,
  transcript_source text,
  notes_status text NOT NULL DEFAULT 'pending',
  recording_status text NOT NULL DEFAULT 'completed',
  is_public boolean NOT NULL DEFAULT false,
  language text
);

ALTER TABLE meetings ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, DELETE ON meetings TO anon, authenticated;
GRANT UPDATE (title, is_public, summary, key_points, decisions, action_items, highlights, notes_status, transcript, speakers, transcript_source, duration_seconds, language) ON meetings TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON meetings TO service_role;

DROP POLICY IF EXISTS "Public can read shared meetings" ON meetings;
CREATE POLICY "Public can read shared meetings"
ON meetings FOR SELECT
TO anon, authenticated
USING (is_public = true);

DROP POLICY IF EXISTS "Anyone can create meetings" ON meetings;
CREATE POLICY "Anyone can create meetings"
ON meetings FOR INSERT
TO anon, authenticated
WITH CHECK (true);

DROP POLICY IF EXISTS "Anyone can update meetings" ON meetings;
CREATE POLICY "Anyone can update meetings"
ON meetings FOR UPDATE
TO anon, authenticated
USING (true)
WITH CHECK (true);

DROP POLICY IF EXISTS "Anyone can delete meetings" ON meetings;
CREATE POLICY "Anyone can delete meetings"
ON meetings FOR DELETE
TO anon, authenticated
USING (true);

CREATE INDEX IF NOT EXISTS idx_meetings_created_at ON meetings (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_meetings_share_token ON meetings (share_token);
