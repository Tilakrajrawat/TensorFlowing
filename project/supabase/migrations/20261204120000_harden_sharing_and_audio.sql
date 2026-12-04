/*
  Vinxa Web hardening:
  - Keep private meeting rows owner-key scoped at the table level.
  - Resolve public shares only through an exact, unguessable share token.
  - Persist the optional Storage object path for later playback work.
*/

ALTER TABLE public.meetings
  ADD COLUMN IF NOT EXISTS audio_path text;

GRANT UPDATE (audio_path) ON public.meetings TO anon, authenticated;

DROP POLICY IF EXISTS "Read shared or own meetings" ON public.meetings;

CREATE POLICY "Read own meetings"
ON public.meetings
FOR SELECT
TO anon, authenticated
USING (
  owner_key = current_setting('request.headers', true)::json ->> 'x-owner-key'
);

CREATE OR REPLACE FUNCTION public.get_shared_meeting(p_share_token text)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT to_jsonb(m) - 'owner_key'
  FROM public.meetings AS m
  WHERE m.share_token = p_share_token
    AND m.is_public = true
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.get_shared_meeting(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_shared_meeting(text) TO anon, authenticated;
