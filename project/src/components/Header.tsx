import { Sparkles, Plus } from 'lucide-react';
import { RecordingState } from '@/hooks/useAudioCapture';
import { formatTime } from '@/lib/format';

interface HeaderProps {
  recordingState: RecordingState;
  durationSeconds: number;
  meetingsCount: number;
  onOpenAskNotes: () => void;
  onNewMeeting: () => void;
  showNewMeetingButton: boolean;
}

export function Header({
  recordingState,
  durationSeconds,
  meetingsCount,
  onOpenAskNotes,
  onNewMeeting,
  showNewMeetingButton,
}: HeaderProps) {
  return (
    <header className="sticky top-0 z-30 border-b border-border/80 bg-ivory/90 backdrop-blur-md">
      <div className="mx-auto flex max-w-6xl items-center justify-between px-5 py-4 sm:px-8">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-midnight text-ivory shadow-card">
            <svg
              viewBox="0 0 32 32"
              className="h-5 w-5"
              aria-hidden="true"
            >
              <path
                d="M9 9l7 14 7-14"
                stroke="#F5F0E6"
                strokeWidth="2.4"
                fill="none"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <circle cx="16" cy="9" r="1.8" fill="#B49A70" />
            </svg>
          </div>
          <div>
            <div className="flex items-center gap-2.5">
              <span className="font-serif text-xl font-medium tracking-tight text-midnight">
                Vinxa
              </span>
              {recordingState !== 'idle' && (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-error/25 bg-error/10 px-2.5 py-0.5 font-mono text-[11px] font-medium text-error">
                  <span
                    className={`rec-dot ${
                      recordingState === 'recording' ? 'animate-pulse' : 'opacity-50'
                    }`}
                  />
                  {recordingState === 'recording' ? 'LIVE' : 'PAUSED'}{' '}
                  {formatTime(durationSeconds)}
                </span>
              )}
            </div>
            <p className="hidden text-xs text-warmgray sm:block">
              Open a tab. Start talking.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          {showNewMeetingButton && (
            <button type="button" onClick={onNewMeeting} className="btn-ghost px-4 py-2 text-xs">
              <Plus className="h-3.5 w-3.5" />
              New Recording
            </button>
          )}
          <button
            type="button"
            onClick={onOpenAskNotes}
            disabled={meetingsCount === 0}
            className="btn-gold px-4 py-2 text-xs"
            title={meetingsCount === 0 ? 'Record a meeting first' : 'Ask across past meetings'}
          >
            <Sparkles className="h-3.5 w-3.5" />
            Ask Notes
          </button>
        </div>
      </div>
    </header>
  );
}
