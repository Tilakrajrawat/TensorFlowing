/*
 * Notes generator (Gemini)
 *
 * POST { transcript: Array<{ text, speaker?, timestamp? }>, durationSeconds, highlights? }
 *
 * Generates structured meeting notes (summary, key points, decisions, action
 * items, highlights) from a real transcript using Gemini on the server. The
 * API key never reaches the browser.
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

const fmtTime = (s: number) => {
  const m = Math.floor(s / 60);
  const sec = Math.floor(s % 60);
  return `${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
};

interface Segment {
  text: string;
  speaker?: string | null;
  timestamp?: number;
}

interface Notes {
  summary: string;
  keyPoints: string[];
  decisions: string[];
  actionItems: { task: string; assignee: string | null; deadline: string | null; status: string }[];
  highlights: string[];
  notesError?: string;
}

const fmtTranscript = (segments: Segment[]) =>
  segments
    .map((s) => `[${fmtTime(s.timestamp ?? 0)}] ${s.speaker || 'Speaker'}: ${s.text}`)
    .join('\n');

const PROMPT = `You are Vinxa, a precise meeting-notes assistant. You will be given a timestamped transcript of a real meeting.

Produce meeting notes as strict JSON (no markdown fences) with exactly this shape:
{
  "summary": "3-6 sentence, factual summary of the meeting",
  "keyPoints": ["short factual discussion point", ...],
  "decisions": ["decision explicitly agreed in the meeting", ...],
  "actionItems": [{ "task": "string", "assignee": "string or null", "deadline": "string or null", "status": "open" }...],
  "highlights": ["notable moment, quote or statement worth flagging", ...]
}

Rules:
- Use ONLY what the transcript says. Never invent names, deadlines, decisions or action items.
- If the transcript is too short, empty, or contains no meaningful discussion, set "summary" to a sentence saying a meaningful meeting transcript was not captured, and return empty arrays for the rest.
- Assignee/deadline must be null when not identifiable from the transcript.
- status must be "open".
- Keep every string plain text (no markdown).`;

const extractJson = (raw: string): Notes => {
  let text = raw.trim();
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fence) text = fence[1].trim();
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end === -1) throw new Error('Gemini returned an unexpected response.');
  const parsed = JSON.parse(text.slice(start, end + 1));
  return {
    summary: typeof parsed.summary === 'string' ? parsed.summary : '',
    keyPoints: Array.isArray(parsed.keyPoints) ? parsed.keyPoints.map(String) : [],
    decisions: Array.isArray(parsed.decisions) ? parsed.decisions.map(String) : [],
    actionItems: Array.isArray(parsed.actionItems)
      ? parsed.actionItems.map((a: { task?: unknown; assignee?: unknown; deadline?: unknown; status?: unknown }) => ({
          task: String(a?.task ?? ''),
          assignee: a?.assignee == null ? null : String(a.assignee),
          deadline: a?.deadline == null ? null : String(a.deadline),
          status: String(a?.status ?? 'open'),
        }))
      : [],
    highlights: Array.isArray(parsed.highlights) ? parsed.highlights.map(String) : [],
  };
};

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 200, headers: corsHeaders });

  try {
    if (req.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);
    const rawBody = await req.text();
    if (rawBody.length > 1_500_000) return json({ error: 'Request is too large.' }, 413);
    const { transcript, durationSeconds, highlights } = JSON.parse(rawBody);

    if (!Array.isArray(transcript) || transcript.length === 0 || transcript.length > 5000) {
      return json({ error: 'No transcript was captured for this meeting.' }, 400);
    }
    if (transcript.some((s: Segment) => !s || typeof s.text !== 'string' || s.text.length > 12000)) {
      return json({ error: 'Transcript contains an invalid or oversized segment.' }, 400);
    }
    const segments: Segment[] = transcript;
    const duration = Math.max(durationSeconds ?? 0, segments[segments.length - 1]?.timestamp ?? 0);
    const body = `Meeting duration: ${fmtTime(duration)}\n\nTranscript:\n${fmtTranscript(segments)}${
      Array.isArray(highlights) && highlights.length
        ? `\n\nUser-flagged highlight timestamps: ${highlights.map((h: { timestamp: number }) => fmtTime(h.timestamp)).join(', ')}`
        : ''
    }`;

    const apiKey = Deno.env.get('GEMINI_API_KEY');
    if (!apiKey) return json({ error: 'Gemini API key is not configured on this server.' }, 503);

    const res = await fetch(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent',
      {
        method: 'POST',
        headers: { 'x-goog-api-key': apiKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: `${PROMPT}\n\n${body}` }] }],
          generationConfig: { temperature: 0.2, responseMimeType: 'application/json' },
        }),
      }
    );

    const data = await res.json();
    const raw: string | undefined = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!res.ok || !raw) {
      const msg = data?.error?.message || 'Gemini could not generate notes. Check the API key and quota.';
      console.error('gemini error', msg);
      return json({ error: msg }, 502);
    }

    let notes: Notes;
    try {
      notes = extractJson(raw);
    } catch {
      notes = {
        summary: raw,
        keyPoints: [],
        decisions: [],
        actionItems: [],
        highlights: [],
        notesError: 'The AI response could not be parsed into structured notes.',
      };
    }

    return json(notes);
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : 'Unexpected server error.' }, 500);
  }
});
