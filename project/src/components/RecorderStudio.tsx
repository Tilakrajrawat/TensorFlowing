import { useEffect, useRef, useState } from 'react';
import {
  Bookmark,
  Globe,
  Headphones,
  Loader2,
  Mic,
  Pause,
  Play,
  Square,
} from 'lucide-react';
import { useAudioCapture } from '@/hooks/useAudioCapture';
import {
  AudioSourceMode,
  DEFAULT_LOCAL_SPEAKER,
  DEFAULT_REMOTE_SPEAKER,
  extractSpeakers,
} from '@/lib/diarization';
import { defaultMeetingTitle, formatTime } from '@/lib/format';
import {
  BrowserSpeechTranscriber,
  GeminiLiveTranscriber,
  TranscriptionEngine,
} from '@/lib/geminiLive';
import { generateMeetingNotes, tryUploadMeetingAudio } from '@/lib/notesApi';
import { createMeeting, Highlight, Meeting, TranscriptSegment } from '@/lib/supabase';

interface RecorderStudioProps {
  onRecordingStateChange?: (
    state: 'idle' | 'recording' | 'paused',
    durationSeconds: number
  ) => void;
  onMeetingCreated: (meeting: Meeting, localAudioUrl: string | null) => void;
  onMeetingUpdated: (meeting: Meeting) => void;
}

const SOURCE_OPTIONS: {
  id: AudioSourceMode;
  label: string;
  desc: string;
  icon: typeof Mic;
}[] = [
  { id: 'mic', label: 'Microphone', desc: 'In-person or solo', icon: Mic },
  { id: 'tab', label: 'Browser Tab', desc: 'Meet, Zoom, video', icon: Globe },
  { id: 'both', label: 'Mic + Tab', desc: 'Full two-way call', icon: Headphones },
];

export function RecorderStudio({
  onRecordingStateChange,
  onMeetingCreated,
  onMeetingUpdated,
}: RecorderStudioProps) {
  const [title, setTitle] = useState('');
  const [sourceMode, setSourceMode] = useState<AudioSourceMode>('both');
  const [segments, setSegments] = useState<TranscriptSegment[]>([]);
  const [interimText, setInterimText] = useState('');
  const [highlights, setHighlights] = useState<Highlight[]>([]);
  const [engine, setEngine] = useState<TranscriptionEngine | null>(null);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const geminiRef = useRef<GeminiLiveTranscriber | null>(null);
  const speechRef = useRef<BrowserSpeechTranscriber | null>(null);
  const activeSpeakerRef = useRef<string>(DEFAULT_LOCAL_SPEAKER);
  const durationRef = useRef<number>(0);
  const transcriptEndRef = useRef<HTMLDivElement | null>(null);
  const segmentsRef = useRef<TranscriptSegment[]>([]);
  const interimTextRef = useRef('');

  const {
    state,
    durationSeconds,
    micLevel,
    tabLevel,
    activeSpeaker,
    error: captureError,
    start,
    pause,
    resume,
    stop,
  } = useAudioCapture({
    onPcmChunk: (pcm16Base64) => {
      geminiRef.current?.sendAudioChunk(pcm16Base64);
    },
    onActiveSpeakerChange: (speaker) => {
      activeSpeakerRef.current = speaker;
    },
    onStreamEnded: () => {
      void handleStop();
    },
  });

  durationRef.current = durationSeconds;
  activeSpeakerRef.current = activeSpeaker;

  useEffect(() => {
    onRecordingStateChange?.(state, durationSeconds);
  }, [state, durationSeconds, onRecordingStateChange]);

  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [segments, interimText]);

  const appendDelta = (text: string, isFinal: boolean) => {
    if (!isFinal) {
      interimTextRef.current = text;
      setInterimText(text);
      return;
    }
    interimTextRef.current = '';
    setInterimText('');
    const segment: TranscriptSegment = {
      text,
      speaker: activeSpeakerRef.current,
      timestamp: durationRef.current,
      source: 'live',
    };
    setSegments((prev) => {
      const next = [...prev, segment];
      segmentsRef.current = next;
      return next;
    });
  };

  const handleStart = async () => {
    setStatusNote(null);
    segmentsRef.current = [];
    interimTextRef.current = '';
    setSegments([]);
    setInterimText('');
    setHighlights([]);
    setEngine(null);

    try {
      await start(sourceMode);
    } catch {
      return;
    }

    const gemini = new GeminiLiveTranscriber({
      onTranscriptDelta: appendDelta,
      onEngineChange: (eng) => setEngine(eng),
      onError: (msg) => setStatusNote(msg),
    });
    geminiRef.current = gemini;

    const connected = await gemini.connect();
    if (!connected && (sourceMode === 'mic' || sourceMode === 'both')) {
      const speech = new BrowserSpeechTranscriber({
        onTranscriptDelta: appendDelta,
        onEngineChange: (eng) => setEngine(eng),
        onError: (msg) => setStatusNote(msg),
      });
      if (speech.start()) {
        speechRef.current = speech;
        setStatusNote('Using browser speech recognition fallback.');
      }
    }
  };

  const handleStop = async () => {
    if (saving || state === 'idle') return;
    setSaving(true);

    const { blob, objectUrl, durationSeconds: finalDuration } = await stop();

    // Allow the transcription engines to deliver their final buffered result
    // before closing the live connection and snapshotting the transcript.
    speechRef.current?.stop();
    speechRef.current = null;
    await new Promise((resolve) => window.setTimeout(resolve, 400));
    geminiRef.current?.disconnect();
    geminiRef.current = null;

    const pendingText = interimTextRef.current.trim();
    const finalSegments = pendingText
      ? [
          ...segmentsRef.current,
          {
            text: pendingText,
            speaker: activeSpeakerRef.current,
            timestamp: finalDuration,
            source: 'live' as const,
          },
        ]
      : segmentsRef.current;

    setInterimText('');
    interimTextRef.current = '';

    const finalTitle = title.trim() || defaultMeetingTitle();
    const speakers = extractSpeakers(finalSegments);
    const transcriptSource =
      engine === 'gemini-live'
        ? 'gemini-live'
        : engine === 'browser-speech'
          ? 'browser-speech'
          : null;

    try {
      const created = await createMeeting({
        title: finalTitle,
        durationSeconds: finalDuration,
        transcript: finalSegments,
        speakers:
          speakers.length > 0
            ? speakers
            : [sourceMode === 'tab' ? DEFAULT_REMOTE_SPEAKER : DEFAULT_LOCAL_SPEAKER],
        highlights,
        transcriptSource,
        language: navigator.language || 'en-US',
      });

      onMeetingCreated(created, objectUrl);

      if (blob) {
        void tryUploadMeetingAudio(created.id, blob);
      }

      if (finalSegments.length > 0) {
        try {
          const updated = await generateMeetingNotes({
            meetingId: created.id,
            transcript: finalSegments,
            durationSeconds: finalDuration,
            highlights,
          });
          onMeetingUpdated(updated);
        } catch {
          // Error state already persisted on the meeting row
        }
      }
    } catch (err) {
      setStatusNote(
        err instanceof Error ? err.message : 'Failed to save meeting to Supabase.'
      );
    } finally {
      setTitle('');
      setSaving(false);
    }
  };

  const handleFlagHighlight = () => {
    setHighlights((prev) => [...prev, { timestamp: durationSeconds }]);
  };

  return (
    <section className="card p-6 sm:p-8 animate-fade-up">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <span className="eyebrow">Studio</span>
          <h1 className="mt-1 font-serif text-3xl font-medium tracking-tight text-midnight">
            {state === 'idle' ? 'Start a new meeting' : 'Recording in progress'}
          </h1>
        </div>
        <div className="flex items-center gap-2 font-mono text-sm text-charcoal">
          {engine && (
            <span className="rounded-full border border-border bg-cream/70 px-3 py-1 text-[11px] text-warmgray">
              {engine === 'gemini-live' ? 'Gemini Live' : 'Browser Speech'}
            </span>
          )}
          <span className="rounded-full border border-border bg-white/80 px-3.5 py-1 font-medium">
            {formatTime(durationSeconds)}
          </span>
        </div>
      </div>

      {/* Title input */}
      <div className="mt-6">
        <label htmlFor="meeting-title" className="eyebrow block mb-2">
          Meeting Title
        </label>
        <input
          id="meeting-title"
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          disabled={saving}
          placeholder="e.g., Weekly Product Sync"
          className="field"
        />
      </div>

      {/* Source selector */}
      <div className="mt-5">
        <span className="eyebrow block mb-2">Audio Source</span>
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          {SOURCE_OPTIONS.map((opt) => {
            const Icon = opt.icon;
            const active = sourceMode === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                disabled={state !== 'idle' || saving}
                onClick={() => setSourceMode(opt.id)}
                className={`flex items-center gap-3 rounded-xl border p-3.5 text-left transition-all ${
                  active
                    ? 'border-gold bg-white shadow-card'
                    : 'border-border bg-white/40 hover:bg-white/70'
                } disabled:opacity-60`}
              >
                <div
                  className={`flex h-9 w-9 items-center justify-center rounded-lg ${
                    active ? 'bg-midnight text-ivory' : 'bg-cream text-charcoal'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                </div>
                <div>
                  <div className="text-sm font-medium text-midnight">{opt.label}</div>
                  <div className="text-[11px] text-warmgray">{opt.desc}</div>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Live audio meters & active speaker */}
      {state !== 'idle' && (
        <div className="mt-5 grid grid-cols-1 gap-3 rounded-xl border border-border bg-cream/40 p-4 sm:grid-cols-3">
          {(sourceMode === 'mic' || sourceMode === 'both') && (
            <div>
              <div className="flex justify-between text-[11px] text-warmgray mb-1.5">
                <span>Microphone</span>
                <span className="font-mono">{Math.round(micLevel * 100)}%</span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-border/60">
                <div
                  className="h-full rounded-full bg-midnight transition-all duration-75"
                  style={{ width: `${Math.round(micLevel * 100)}%` }}
                />
              </div>
            </div>
          )}
          {(sourceMode === 'tab' || sourceMode === 'both') && (
            <div>
              <div className="flex justify-between text-[11px] text-warmgray mb-1.5">
                <span>Tab Audio</span>
                <span className="font-mono">{Math.round(tabLevel * 100)}%</span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-border/60">
                <div
                  className="h-full rounded-full bg-gold-deep transition-all duration-75"
                  style={{ width: `${Math.round(tabLevel * 100)}%` }}
                />
              </div>
            </div>
          )}
          <div className="flex items-center justify-between sm:justify-end gap-2">
            <span className="text-[11px] text-warmgray">Active speaker:</span>
            <span className="rounded-full border border-gold/40 bg-gold/15 px-3 py-0.5 text-xs font-medium text-gold-deep">
              {activeSpeaker}
            </span>
          </div>
        </div>
      )}

      {/* Controls */}
      <div className="mt-6 flex flex-wrap items-center gap-3">
        {state === 'idle' ? (
          <button
            type="button"
            onClick={handleStart}
            disabled={saving}
            className="btn-primary"
          >
            {saving ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Mic className="h-4 w-4" />
            )}
            {saving ? 'Saving & Summarizing…' : 'Start Recording'}
          </button>
        ) : (
          <>
            <button
              type="button"
              onClick={state === 'recording' ? pause : resume}
              className="btn-ghost"
            >
              {state === 'recording' ? (
                <>
                  <Pause className="h-4 w-4" /> Pause
                </>
              ) : (
                <>
                  <Play className="h-4 w-4" /> Resume
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleFlagHighlight}
              className="btn-gold"
            >
              <Bookmark className="h-4 w-4" />
              Highlight ({highlights.length})
            </button>

            <button
              type="button"
              onClick={handleStop}
              disabled={saving}
              className="btn-danger"
            >
              <Square className="h-4 w-4 fill-current" />
              Stop &amp; Summarize
            </button>
          </>
        )}
      </div>

      {(captureError || statusNote) && (
        <div className="mt-4 rounded-xl border border-warn/30 bg-warn/10 px-4 py-3 text-xs text-charcoal">
          {captureError || statusNote}
        </div>
      )}

      {/* Live transcript feed */}
      {(state !== 'idle' || segments.length > 0) && (
        <div className="mt-6 rounded-2xl border border-border bg-white/75 p-5">
          <div className="flex items-center justify-between mb-3">
            <span className="eyebrow">Live Transcript</span>
            <span className="font-mono text-[11px] text-warmgray">
              {segments.length} {segments.length === 1 ? 'segment' : 'segments'}
            </span>
          </div>

          <div className="max-h-72 space-y-3 overflow-y-auto pr-1">
            {segments.length === 0 && !interimText ? (
              <p className="text-xs italic text-warmgray">
                Listening for speech…
              </p>
            ) : (
              segments.map((seg, idx) => (
                <div key={idx} className="flex gap-3 text-sm">
                  <span className="shrink-0 pt-0.5 font-mono text-[11px] text-warmgray">
                    {formatTime(seg.timestamp)}
                  </span>
                  <div>
                    <span className="mr-2 inline-block rounded-md bg-cream px-2 py-0.5 text-[11px] font-medium text-midnight">
                      {seg.speaker || DEFAULT_LOCAL_SPEAKER}
                    </span>
                    <span className="text-charcoal leading-relaxed">{seg.text}</span>
                  </div>
                </div>
              ))
            )}
            {interimText && (
              <div className="flex gap-3 text-sm opacity-65">
                <span className="shrink-0 pt-0.5 font-mono text-[11px] text-warmgray">
                  {formatTime(durationSeconds)}
                </span>
                <div>
                  <span className="mr-2 inline-block rounded-md bg-cream px-2 py-0.5 text-[11px] font-medium text-midnight">
                    {activeSpeaker}
                  </span>
                  <span className="italic text-charcoal">{interimText}</span>
                </div>
              </div>
            )}
            <div ref={transcriptEndRef} />
          </div>
        </div>
      )}
    </section>
  );
}
