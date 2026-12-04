/*
# Add owner_key to meetings and scope policies to the owner's browser

1. Modified Tables
- `meetings`
  - `owner_key` (text, not null, default '') — a random secret generated in the owner's browser (stored in localStorage) and sent as the `x-owner-key` request header on every API call. Rows are only readable/writable by the browser that created them, unless explicitly shared.
2. Security
- Replaces the previous open policies with header-scoped ones:
  - SELECT: anyone can read a row only if it is explicitly shared (is_public = true) OR the request carries the matching `x-owner-key` header (i.e. the creating browser).
  - INSERT: the request must carry the owner key.
  - UPDATE / DELETE: only the request carrying the matching owner key.
- This keeps unshared meeting drafts private across browsers while share links stay public read-only.
3. Notes
- No destructive operations; new column defaults to '' so existing rows stay valid.
*/

ALTER TABLE meetings ADD COLUMN IF NOT EXISTS owner_key text NOT NULL DEFAULT '';

DROP POLICY IF EXISTS "Public can read shared meetings" ON meetings;
DROP POLICY IF EXISTS "Anyone can create meetings" ON meetings;
DROP POLICY IF EXISTS "Anyone can update meetings" ON meetings;
DROP POLICY IF EXISTS "Anyone can delete meetings" ON meetings;

CREATE POLICY "Read shared or own meetings"
ON meetings FOR SELECT
TO anon, authenticated
USING (
  is_public = true
  OR owner_key = current_setting('request.headers', true)::json ->> 'x-owner-key'
);

CREATE POLICY "Create meetings with owner key"
ON meetings FOR INSERT
TO anon, authenticated
WITH CHECK (
  owner_key = current_setting('request.headers', true)::json ->> 'x-owner-key'
);

CREATE POLICY "Update own meetings"
ON meetings FOR UPDATE
TO anon, authenticated
USING (owner_key = current_setting('request.headers', true)::json ->> 'x-owner-key')
WITH CHECK (owner_key = current_setting('request.headers', true)::json ->> 'x-owner-key');

CREATE POLICY "Delete own meetings"
ON meetings FOR DELETE
TO anon, authenticated
USING (owner_key = current_setting('request.headers', true)::json ->> 'x-owner-key');
