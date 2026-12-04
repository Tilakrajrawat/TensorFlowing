import {
  ActionItem,
  Highlight,
  Meeting,
  supabase,
  TranscriptSegment,
  updateMeeting,
} from '@/lib/supabase';

export interface GeneratedNotesResponse {
  summary: string;
  keyPoints: string[];
  decisions: string[];
  actionItems: ActionItem[];
  highlights: string[];
  notesError?: string;
  error?: string;
}

export interface AskNotesResponse {
  answer: string;
  sources: string[];
  error?: string;
}

export async function generateMeetingNotes(params: {
  meetingId: string;
  transcript: TranscriptSegment[];
  durationSeconds: number;
  highlights: Highlight[];
}): Promise<Meeting> {
  const { meetingId, transcript, durationSeconds, highlights } = params;

  await updateMeeting(meetingId, { notes_status: 'processing' });

  try {
    const { data, error } = await supabase.functions.invoke<GeneratedNotesResponse>(
      'generate-notes',
      {
        body: { transcript, durationSeconds, highlights },
      }
    );

    if (error || !data || data.error) {
      throw new Error(data?.error || error?.message || 'Failed to generate notes.');
    }

    return await updateMeeting(meetingId, {
      summary: data.summary,
      key_points: data.keyPoints ?? [],
      decisions: data.decisions ?? [],
      action_items: data.actionItems ?? [],
      notes_status: data.notesError ? 'error' : 'ready',
    });
  } catch (err) {
    await updateMeeting(meetingId, { notes_status: 'error' }).catch(() => {});
    throw err;
  }
}

export async function askAcrossMeetings(
  question: string,
  meetings: Meeting[]
): Promise<AskNotesResponse> {
  const payload = meetings.map((m) => ({
    id: m.id,
    title: m.title,
    created_at: m.created_at,
    summary: m.summary,
    decisions: m.decisions,
    actionItems: m.action_items,
    transcript: m.transcript,
  }));

  const { data, error } = await supabase.functions.invoke<AskNotesResponse>('ask-notes', {
    body: { question, meetings: payload },
  });

  if (error || !data || data.error) {
    throw new Error(data?.error || error?.message || 'Could not query meeting notes.');
  }

  return {
    answer: data.answer ?? '',
    sources: Array.isArray(data.sources) ? data.sources : [],
  };
}

/**
 * Best-effort upload of recorded audio to Supabase Storage (`meeting-audio` bucket).
 * Returns the storage path if uploaded, or null if the bucket is not provisioned.
 */
export async function tryUploadMeetingAudio(
  meetingId: string,
  blob: Blob
): Promise<string | null> {
  try {
    const path = `${meetingId}.webm`;
    const { error } = await supabase.storage
      .from('meeting-audio')
      .upload(path, blob, { contentType: blob.type || 'audio/webm', upsert: true });
    if (error) return null;
    await updateMeeting(meetingId, { audio_path: path });
    return path;
  } catch {
    return null;
  }
}
