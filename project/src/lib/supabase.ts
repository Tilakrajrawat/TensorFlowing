import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL as string;
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY as string;

const OWNER_KEY_STORAGE = 'vinxa.owner-key';

function getOwnerKey(): string {
  let key = localStorage.getItem(OWNER_KEY_STORAGE);
  if (!key) {
    const bytes = new Uint8Array(24);
    crypto.getRandomValues(bytes);
    key = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    localStorage.setItem(OWNER_KEY_STORAGE, key);
  }
  return key;
}

export const ownerKey = getOwnerKey();

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  global: { headers: { 'x-owner-key': ownerKey } },
});

export interface ActionItem {
  task: string;
  assignee: string | null;
  deadline: string | null;
  status: string;
}

export interface Highlight {
  timestamp: number;
}

export interface TranscriptSegment {
  text: string;
  speaker?: string | null;
  timestamp: number;
  source?: 'live' | 'diarized' | 'manual';
}

export type NotesStatus = 'pending' | 'processing' | 'ready' | 'error';

export interface Meeting {
  id: string;
  share_token: string;
  title: string;
  created_at: string;
  duration_seconds: number;
  transcript: TranscriptSegment[];
  speakers: string[];
  summary: string | null;
  key_points: string[];
  decisions: string[];
  action_items: ActionItem[];
  highlights: Highlight[];
  transcript_source: string | null;
  notes_status: NotesStatus;
  recording_status: string;
  is_public: boolean;
  language: string | null;
  audio_path?: string | null;
}

export function shareUrl(meeting: Pick<Meeting, 'share_token'>): string {
  return `${window.location.origin}/notes/${meeting.share_token}`;
}

export async function listMeetings(): Promise<Meeting[]> {
  const { data, error } = await supabase
    .from('meetings')
    .select('*')
    .order('created_at', { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []) as Meeting[];
}

export async function getMeeting(id: string): Promise<Meeting | null> {
  const { data, error } = await supabase.from('meetings').select('*').eq('id', id).maybeSingle();
  if (error) throw new Error(error.message);
  return (data as Meeting) ?? null;
}

export async function getMeetingByToken(token: string): Promise<Meeting | null> {
  const { data, error } = await supabase
    .from('meetings')
    .select('*')
    .rpc('get_shared_meeting', { p_share_token: token });
  if (error) throw new Error(error.message);
  return (data as Meeting) ?? null;
}

export interface NewMeetingInput {
  title: string;
  durationSeconds: number;
  transcript: TranscriptSegment[];
  speakers: string[];
  highlights: Highlight[];
  transcriptSource: string | null;
  language: string | null;
}

export async function createMeeting(input: NewMeetingInput): Promise<Meeting> {
  const { data, error } = await supabase
    .from('meetings')
    .insert({
      owner_key: ownerKey,
      title: input.title,
      duration_seconds: input.durationSeconds,
      transcript: input.transcript,
      speakers: input.speakers,
      highlights: input.highlights,
      transcript_source: input.transcriptSource,
      language: input.language,
      notes_status: 'pending',
      recording_status: 'completed',
    })
    .select()
    .single();
  if (error) throw new Error(error.message);
  return data as Meeting;
}

export interface NotesPatch {
  summary?: string | null;
  key_points?: string[];
  decisions?: string[];
  action_items?: ActionItem[];
  highlights?: Highlight[];
  transcript?: TranscriptSegment[];
  speakers?: string[];
  transcript_source?: string | null;
  notes_status?: NotesStatus;
  is_public?: boolean;
}

export async function updateMeeting(id: string, patch: NotesPatch): Promise<Meeting> {
  const { data, error } = await supabase
    .from('meetings')
    .update(patch)
    .eq('id', id)
    .select()
    .single();
  if (error) throw new Error(error.message);
  return data as Meeting;
}

export async function deleteMeeting(id: string): Promise<void> {
  const { error } = await supabase.from('meetings').delete().eq('id', id);
  if (error) throw new Error(error.message);
}
