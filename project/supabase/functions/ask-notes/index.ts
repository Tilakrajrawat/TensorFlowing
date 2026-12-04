/*
 * Ask notes (Gemini RAG)
 *
 * POST { question, meetings: [{ id, title, transcript, summary, decisions, actionItems }] }
 *
 * Grounds an answer to a question about past meetings in the retrieved
 * meeting content that the client fetched from Supabase. Returns the answer
 * plus the meeting titles used.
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

interface MeetingDoc {
  id: string;
  title: string;
  created_at: string;
  summary: string | null;
  decisions: unknown;
  actionItems: unknown;
  transcript: { text: string; speaker?: string | null; timestamp?: number }[];
}

const fmtMeeting = (m: MeetingDoc) => {
  const transcript = (m.transcript || [])
    .map((s) => `[${fmtTime(s.timestamp ?? 0)}] ${s.speaker || 'Speaker'}: ${s.text}`)
    .join('\n');
  return `# Meeting: ${m.title} (${m.created_at})\nSummary: ${m.summary || 'n/a'}\n\nTranscript:\n${
    transcript || '(no transcript)'
  }`;
};

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 200, headers: corsHeaders });

  try {
    if (req.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);
    const rawBody = await req.text();
    if (rawBody.length > 1_500_000) return json({ error: 'Request is too large.' }, 413);
    const { question, meetings } = JSON.parse(rawBody);
    if (typeof question !== 'string' || !question.trim() || question.length > 2000) {
      return json({ error: 'Ask a question first.' }, 400);
    }
    if (!Array.isArray(meetings) || meetings.length === 0 || meetings.length > 50) {
      return json({ error: 'No meetings available to search through yet.' }, 400);
    }

    const apiKey = Deno.env.get('GEMINI_API_KEY');
    if (!apiKey) return json({ error: 'Gemini API key is not configured on this server.' }, 503);

    const context = (meetings as MeetingDoc[]).map(fmtMeeting).join('\n\n---\n\n');
    if (context.length > 1_000_000) return json({ error: 'Meeting context is too large. Narrow your selection and try again.' }, 413);
    const prompt = `You are Vinxa, an assistant answering questions about the user's past meetings. Answer ONLY from the meeting content below. If the answer is not in the content, say you could not find it. Cite the meeting title(s) you used in a "sources" array. Reply as strict JSON (no markdown fences): { "answer": "string", "sources": ["meeting title", ...] }

--- Meeting content ---
${context}
--- End of content ---

Question: ${question}`;

    const res = await fetch(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent',
      {
        method: 'POST',
        headers: { 'x-goog-api-key': apiKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          generationConfig: { temperature: 0.2, responseMimeType: 'application/json' },
        }),
      }
    );

    const data = await res.json();
    const raw: string | undefined = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!res.ok || !raw) {
      return json({ error: data?.error?.message || 'Gemini could not answer right now.' }, 502);
    }

    let parsed: { answer?: unknown; sources?: unknown };
    try {
      const cleaned = raw.replace(/```(?:json)?/g, '').trim();
      parsed = JSON.parse(cleaned.slice(cleaned.indexOf('{'), cleaned.lastIndexOf('}') + 1));
    } catch {
      parsed = { answer: raw, sources: [] };
    }
    return json({
      answer: typeof parsed.answer === 'string' ? parsed.answer : '',
      sources: Array.isArray(parsed.sources) ? parsed.sources.map(String) : [],
    });
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : 'Unexpected server error.' }, 500);
  }
});
