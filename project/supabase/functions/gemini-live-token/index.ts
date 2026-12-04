/*
 * Gemini Live Transcription Token Issuer
 *
 * Mints a short-lived (single-use) ephemeral token from the Gemini auth_tokens
 * API, locked to the gemini-3.5-transcribe-live model with TEXT-only output and
 * input transcription enabled. The browser uses this token to open a direct
 * WebSocket to the Gemini Live API — the real GEMINI_API_KEY never leaves the
 * server, and the token expires in ~5 minutes.
 *
 * POST /gemini-live-token
 * Response: { token: string } | { error: string }
 */

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Client-Info, Apikey',
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });

interface AuthTokenResponse {
  name?: string;
  error?: { message?: string };
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 200, headers: corsHeaders });

  try {
    if (req.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);
    const apiKey = Deno.env.get('GEMINI_API_KEY');
    if (!apiKey) return json({ error: 'Gemini API key is not configured on this server.' }, 503);

    const expireTime = new Date(Date.now() + 5 * 60 * 1000).toISOString();
    const newSessionExpireTime = new Date(Date.now() + 60 * 1000).toISOString();

    const res = await fetch('https://generativelanguage.googleapis.com/v1beta/auth_tokens', {
      method: 'POST',
      headers: { 'x-goog-api-key': apiKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        uses: 1,
        expireTime,
        newSessionExpireTime,
        liveConnectConstraints: {
          model: 'gemini-3.5-transcribe-live',
          config: {
            responseModalities: ['TEXT'],
            inputAudioTranscription: { languageCodes: [] },
          },
        },
      }),
    });

    const data: AuthTokenResponse = await res.json();
    if (!res.ok || !data.name) {
      return json(
        { error: data?.error?.message || 'Failed to mint a Gemini live token.' },
        res.ok ? 500 : res.status
      );
    }

    return json({ token: data.name });
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : 'Unexpected server error.' }, 500);
  }
});
