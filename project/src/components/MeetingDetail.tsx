import { useState } from 'react';
import {
  Bookmark,
  Check,
  CheckCircle2,
  Circle,
  Clock,
  Copy,
  Download,
  Globe,
  Loader2,
  Lock,
  RefreshCw,
  Users,
} from 'lucide-react';
import {
  extractSpeakers,
  reassignSegmentSpeaker,
  renameSpeakerInTranscript,
} from '@/lib/diarization';
import { formatMeetingDate, formatMeetingTime, formatTime } from '@/lib/format';
import { generateMeetingNotes } from '@/lib/notesApi';
import { Meeting, shareUrl, updateMeeting } from '@/lib/supabase';

interface MeetingDetailProps {
  meeting: Meeting;
  localAudioUrl?: string | null;
  readOnly?: boolean;
  onUpdate?: (meeting: Meeting) => void;
}

export function MeetingDetail({
  meeting,
  localAudioUrl,
  readOnly = false,
  onUpdate,
}: MeetingDetailProps) {
  const [regenerating, setRegenerating] = useState(false);
  const [copied, setCopied] = useState(false);
  const [editingSpeaker, setEditingSpeaker] = useState<string | null>(null);
  const [speakerDraft, setSpeakerDraft] = useState('');
  const [error, setError] = useState<string | null>(null);

  const speakers =
    meeting.speakers.length > 0
      ? meeting.speakers
      : extractSpeakers(meeting.transcript);

  const handleToggleShare = async () => {
    if (readOnly || !onUpdate) return;
    try {
      const updated = await updateMeeting(meeting.id, {
        is_public: !meeting.is_public,
      });
      onUpdate(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update share setting.');
    }
  };

  const handleCopyShare = async () => {
    await navigator.clipboard.writeText(shareUrl(meeting));
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  };

  const handleRegenerate = async () => {
    if (readOnly || !onUpdate || meeting.transcript.length === 0) return;
    setRegenerating(true);
    setError(null);
    try {
      const updated = await generateMeetingNotes({
        meetingId: meeting.id,
        transcript: meeting.transcript,
        durationSeconds: meeting.duration_seconds,
        highlights: meeting.highlights,
      });
      onUpdate(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to regenerate notes.');
    } finally {
      setRegenerating(false);
    }
  };

  const handleToggleActionItem = async (index: number) => {
    if (readOnly || !onUpdate) return;
    const nextItems = meeting.action_items.map((item, i) =>
      i === index
        ? { ...item, status: item.status === 'done' ? 'open' : 'done' }
        : item
    );
    const updated = await updateMeeting(meeting.id, { action_items: nextItems });
    onUpdate(updated);
  };

  const handleRenameSpeaker = async (oldName: string) => {
    if (readOnly || !onUpdate) return;
    const trimmed = speakerDraft.trim();
    setEditingSpeaker(null);
    if (!trimmed || trimmed === oldName) return;

    const nextTranscript = renameSpeakerInTranscript(
      meeting.transcript,
      oldName,
      trimmed
    );
    const nextSpeakers = extractSpeakers(nextTranscript);
    const updated = await updateMeeting(meeting.id, {
      transcript: nextTranscript,
      speakers: nextSpeakers,
    });
    onUpdate(updated);
  };

  const handleCycleSegmentSpeaker = async (segIndex: number, current?: string | null) => {
    if (readOnly || !onUpdate || speakers.length < 2) return;
    const idx = speakers.indexOf(current ?? '');
    const nextSpeaker = speakers[(idx + 1) % speakers.length];
    const nextTranscript = reassignSegmentSpeaker(
      meeting.transcript,
      segIndex,
      nextSpeaker
    );
    const updated = await updateMeeting(meeting.id, {
      transcript: nextTranscript,
      speakers: extractSpeakers(nextTranscript),
    });
    onUpdate(updated);
  };

  return (
    <article className="card p-6 sm:p-8 animate-fade-up">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-border/80 pb-6">
        <div>
          <span className="eyebrow">Meeting Notes</span>
          <h1 className="mt-1 font-serif text-3xl font-medium tracking-tight text-midnight">
            {meeting.title}
          </h1>
          <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-xs text-warmgray">
            <span>
              {formatMeetingDate(meeting.created_at)} · {formatMeetingTime(meeting.created_at)}
            </span>
            <span className="inline-flex items-center gap-1">
              <Clock className="h-3.5 w-3.5" />
              {formatTime(meeting.duration_seconds)}
            </span>
            {speakers.length > 0 && (
              <span className="inline-flex items-center gap-1">
                <Users className="h-3.5 w-3.5" />
                {speakers.length} {speakers.length === 1 ? 'speaker' : 'speakers'}
              </span>
            )}
          </div>
        </div>

        {!readOnly && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleToggleShare}
              className="btn-ghost px-4 py-2 text-xs"
            >
              {meeting.is_public ? (
                <>
                  <Globe className="h-3.5 w-3.5 text-success" /> Public Link On
                </>
              ) : (
                <>
                  <Lock className="h-3.5 w-3.5" /> Private
                </>
              )}
            </button>

            {meeting.is_public && (
              <button
                type="button"
                onClick={handleCopyShare}
                className="btn-gold px-4 py-2 text-xs"
              >
                {copied ? (
                  <>
                    <Check className="h-3.5 w-3.5" /> Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" /> Copy Link
                  </>
                )}
              </button>
            )}

            <button
              type="button"
              onClick={handleRegenerate}
              disabled={regenerating || meeting.transcript.length === 0}
              className="btn-ghost px-4 py-2 text-xs"
            >
              {regenerating ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5" />
              )}
              Regenerate
            </button>
          </div>
        )}
      </div>

      {/* Local in-session audio playback */}
      {localAudioUrl && (
        <div className="mt-5 flex flex-wrap items-center gap-3 rounded-xl border border-border bg-cream/40 p-3.5">
          <audio controls src={localAudioUrl} className="h-9 flex-1 min-w-[200px]" />
          <a
            href={localAudioUrl}
            download={`${meeting.title.replace(/[^a-z0-9-_]+/gi, '_')}.webm`}
            className="btn-ghost px-3.5 py-2 text-xs"
          >
            <Download className="h-3.5 w-3.5" /> Download Audio
          </a>
        </div>
      )}

      {error && (
        <div className="mt-4 rounded-xl border border-error/30 bg-error/5 px-4 py-3 text-xs text-error">
          {error}
        </div>
      )}

      {/* Speakers bar */}
      {speakers.length > 0 && (
        <div className="mt-5 flex flex-wrap items-center gap-2">
          <span className="eyebrow mr-1">Speakers</span>
          {speakers.map((spk) =>
            editingSpeaker === spk ? (
              <form
                key={spk}
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleRenameSpeaker(spk);
                }}
                className="inline-flex items-center gap-1"
              >
                <input
                  type="text"
                  value={speakerDraft}
                  onChange={(e) => setSpeakerDraft(e.target.value)}
                  onBlur={() => void handleRenameSpeaker(spk)}
                  autoFocus
                  className="rounded-full border border-gold bg-white px-3 py-1 text-xs outline-none"
                />
              </form>
            ) : (
              <button
                key={spk}
                type="button"
                disabled={readOnly}
                onClick={() => {
                  setEditingSpeaker(spk);
                  setSpeakerDraft(spk);
                }}
                title={readOnly ? undefined : 'Click to rename speaker'}
                className="rounded-full border border-border bg-cream/60 px-3 py-1 text-xs font-medium text-charcoal transition-colors hover:border-gold disabled:cursor-default"
              >
                {spk}
              </button>
            )
          )}
        </div>
      )}

      {/* Notes status / Summary */}
      <div className="mt-6 space-y-6">
        {meeting.notes_status === 'processing' && (
          <div className="flex items-center gap-2.5 rounded-xl border border-gold/40 bg-gold/10 px-4 py-3 text-xs text-gold-deep">
            <Loader2 className="h-4 w-4 animate-spin" />
            Gemini is generating structured notes from the transcript…
          </div>
        )}

        {meeting.summary && (
          <section>
            <h2 className="eyebrow mb-2">Summary</h2>
            <p className="font-serif text-lg leading-relaxed text-charcoal">
              {meeting.summary}
            </p>
          </section>
        )}

        {meeting.key_points.length > 0 && (
          <section>
            <h2 className="eyebrow mb-2.5">Key Points</h2>
            <ul className="space-y-2 text-sm text-charcoal">
              {meeting.key_points.map((pt, i) => (
                <li key={i} className="flex gap-2.5">
                  <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-gold-deep" />
                  <span className="leading-relaxed">{pt}</span>
                </li>
              ))}
            </ul>
          </section>
        )}

        {meeting.decisions.length > 0 && (
          <section>
            <h2 className="eyebrow mb-2.5">Decisions</h2>
            <ul className="space-y-2 text-sm text-charcoal">
              {meeting.decisions.map((dec, i) => (
                <li
                  key={i}
                  className="rounded-xl border border-border/80 bg-white/70 px-4 py-2.5 leading-relaxed"
                >
                  {dec}
                </li>
              ))}
            </ul>
          </section>
        )}

        {meeting.action_items.length > 0 && (
          <section>
            <h2 className="eyebrow mb-2.5">Action Items</h2>
            <div className="space-y-2">
              {meeting.action_items.map((item, i) => {
                const isDone = item.status === 'done';
                return (
                  <div
                    key={i}
                    onClick={() => void handleToggleActionItem(i)}
                    role={readOnly ? undefined : 'button'}
                    tabIndex={readOnly ? undefined : 0}
                    className={`flex items-start gap-3 rounded-xl border border-border/80 bg-white/70 px-4 py-3 text-sm transition-colors ${
                      readOnly ? '' : 'cursor-pointer hover:border-gold'
                    }`}
                  >
                    {isDone ? (
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" />
                    ) : (
                      <Circle className="mt-0.5 h-4 w-4 shrink-0 text-warmgray" />
                    )}
                    <div className="flex-1">
                      <p className={isDone ? 'line-through text-warmgray' : 'text-charcoal'}>
                        {item.task}
                      </p>
                      {(item.assignee || item.deadline) && (
                        <div className="mt-1 flex flex-wrap gap-3 font-mono text-[11px] text-warmgray">
                          {item.assignee && <span>Assignee: {item.assignee}</span>}
                          {item.deadline && <span>Due: {item.deadline}</span>}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {meeting.highlights.length > 0 && (
          <section>
            <h2 className="eyebrow mb-2">Flagged Highlights</h2>
            <div className="flex flex-wrap gap-2">
              {meeting.highlights.map((h, i) => (
                <span
                  key={i}
                  className="inline-flex items-center gap-1.5 rounded-full border border-gold/40 bg-gold/10 px-3 py-1 font-mono text-xs text-gold-deep"
                >
                  <Bookmark className="h-3 w-3" />
                  {formatTime(h.timestamp)}
                </span>
              ))}
            </div>
          </section>
        )}

        {/* Transcript */}
        <section className="border-t border-border/80 pt-6">
          <div className="flex items-center justify-between mb-3">
            <h2 className="eyebrow">Transcript</h2>
            {!readOnly && speakers.length > 1 && (
              <span className="text-[11px] text-warmgray">
                Click a speaker badge to reassign
              </span>
            )}
          </div>

          {meeting.transcript.length === 0 ? (
            <p className="text-sm italic text-warmgray">
              No transcript was captured for this meeting.
            </p>
          ) : (
            <div className="space-y-3">
              {meeting.transcript.map((seg, idx) => (
                <div key={idx} className="flex gap-3 text-sm">
                  <span className="shrink-0 pt-0.5 font-mono text-[11px] text-warmgray">
                    {formatTime(seg.timestamp)}
                  </span>
                  <div>
                    <button
                      type="button"
                      disabled={readOnly || speakers.length < 2}
                      onClick={() => void handleCycleSegmentSpeaker(idx, seg.speaker)}
                      className="mr-2 inline-block rounded-md bg-cream px-2 py-0.5 text-[11px] font-medium text-midnight transition-colors hover:bg-gold/20 disabled:cursor-default disabled:hover:bg-cream"
                    >
                      {seg.speaker || 'Speaker'}
                    </button>
                    <span className="leading-relaxed text-charcoal">{seg.text}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </article>
  );
}
