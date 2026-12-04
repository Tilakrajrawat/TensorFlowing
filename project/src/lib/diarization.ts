import { TranscriptSegment } from '@/lib/supabase';

export type AudioSourceMode = 'mic' | 'tab' | 'both';

export const DEFAULT_LOCAL_SPEAKER = 'You';
export const DEFAULT_REMOTE_SPEAKER = 'Remote';

/**
 * Attributes a live utterance to a speaker based on RMS energy from
 * the microphone and browser-tab audio analysers.
 */
export function detectActiveSpeaker(
  micRms: number,
  tabRms: number,
  mode: AudioSourceMode
): string {
  if (mode === 'mic') return DEFAULT_LOCAL_SPEAKER;
  if (mode === 'tab') return DEFAULT_REMOTE_SPEAKER;

  // In 'both' mode, compare relative energy with a slight bias toward mic
  // when both are quiet so background noise doesn't flip speakers.
  const threshold = 0.015;
  if (tabRms > micRms * 1.25 && tabRms > threshold) {
    return DEFAULT_REMOTE_SPEAKER;
  }
  if (micRms >= threshold) {
    return DEFAULT_LOCAL_SPEAKER;
  }
  return tabRms > micRms ? DEFAULT_REMOTE_SPEAKER : DEFAULT_LOCAL_SPEAKER;
}

/**
 * Computes the unique ordered list of speakers present in a transcript.
 */
export function extractSpeakers(segments: TranscriptSegment[]): string[] {
  const seen = new Set<string>();
  for (const seg of segments) {
    const label = seg.speaker?.trim();
    if (label) seen.add(label);
  }
  return Array.from(seen);
}

/**
 * Renames all occurrences of `oldName` to `newName` across transcript segments.
 */
export function renameSpeakerInTranscript(
  segments: TranscriptSegment[],
  oldName: string,
  newName: string
): TranscriptSegment[] {
  const trimmed = newName.trim();
  if (!trimmed || oldName === trimmed) return segments;
  return segments.map((seg) =>
    seg.speaker === oldName ? { ...seg, speaker: trimmed, source: 'manual' } : seg
  );
}

/**
 * Reassigns a single segment at `index` to a different speaker label.
 */
export function reassignSegmentSpeaker(
  segments: TranscriptSegment[],
  index: number,
  speaker: string
): TranscriptSegment[] {
  return segments.map((seg, i) =>
    i === index ? { ...seg, speaker, source: 'manual' } : seg
  );
}
