import { useCallback, useEffect, useState } from 'react';
import { AskNotesDrawer } from '@/components/AskNotesDrawer';
import { Header } from '@/components/Header';
import { MeetingDetail } from '@/components/MeetingDetail';
import { MeetingsList } from '@/components/MeetingsList';
import { RecorderStudio } from '@/components/RecorderStudio';
import { SharedMeetingView } from '@/components/SharedMeetingView';
import { RecordingState } from '@/hooks/useAudioCapture';
import { deleteMeeting, listMeetings, Meeting } from '@/lib/supabase';

function parseShareToken(pathname: string): string | null {
  const match = pathname.match(/^\/notes\/([^/]+)\/?$/);
  return match ? decodeURIComponent(match[1]) : null;
}

export function App() {
  const [shareToken, setShareToken] = useState<string | null>(() =>
    parseShareToken(window.location.pathname)
  );
  const [meetings, setMeetings] = useState<Meeting[]>([]);
  const [loadingMeetings, setLoadingMeetings] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadMeetings, setReloadMeetings] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [audioUrls, setAudioUrls] = useState<Record<string, string>>({});
  const [askOpen, setAskOpen] = useState(false);
  const [recordingState, setRecordingState] = useState<RecordingState>('idle');
  const [recordingDuration, setRecordingDuration] = useState(0);

  useEffect(() => {
    const onPopState = () => {
      setShareToken(parseShareToken(window.location.pathname));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    if (shareToken) return;
    let cancelled = false;
    setLoadingMeetings(true);
    setLoadError(null);
    listMeetings()
      .then((data) => {
        if (!cancelled) setMeetings(data);
      })
      .catch((err) => {
        if (!cancelled) setLoadError(err instanceof Error ? err.message : 'Could not load meetings.');
      })
      .finally(() => {
        if (!cancelled) setLoadingMeetings(false);
      });
    return () => {
      cancelled = true;
    };
  }, [shareToken, reloadMeetings]);

  const handleRecordingStateChange = useCallback(
    (state: RecordingState, duration: number) => {
      setRecordingState(state);
      setRecordingDuration(duration);
    },
    []
  );

  const handleMeetingCreated = useCallback(
    (meeting: Meeting, localAudioUrl: string | null) => {
      setMeetings((prev) => [meeting, ...prev]);
      if (localAudioUrl) {
        setAudioUrls((prev) => ({ ...prev, [meeting.id]: localAudioUrl }));
      }
      setSelectedId(meeting.id);
    },
    []
  );

  const handleMeetingUpdated = useCallback((updated: Meeting) => {
    setMeetings((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
  }, []);

  const handleDeleteMeeting = useCallback(
    async (id: string) => {
      await deleteMeeting(id);
      setMeetings((prev) => prev.filter((m) => m.id !== id));
      if (selectedId === id) setSelectedId(null);
    },
    [selectedId]
  );

  const handleSelectByTitle = useCallback(
    (title: string) => {
      const match = meetings.find(
        (m) => m.title.toLowerCase() === title.toLowerCase()
      );
      if (match) setSelectedId(match.id);
    },
    [meetings]
  );

  if (shareToken) {
    return <SharedMeetingView shareToken={shareToken} />;
  }

  const selectedMeeting = meetings.find((m) => m.id === selectedId) ?? null;

  return (
    <div className="min-h-screen bg-ivory text-charcoal">
      <Header
        recordingState={recordingState}
        durationSeconds={recordingDuration}
        meetingsCount={meetings.length}
        onOpenAskNotes={() => setAskOpen(true)}
        onNewMeeting={() => setSelectedId(null)}
        showNewMeetingButton={selectedMeeting !== null}
      />

      <main className="mx-auto grid max-w-6xl grid-cols-1 gap-8 px-5 py-8 sm:px-8 lg:grid-cols-[300px_1fr]">
        {loadError && (
          <div role="alert" className="col-span-full rounded-xl border border-error/30 bg-error/5 px-4 py-3 text-sm text-error">
            Could not load your meetings: {loadError}
            <button type="button" className="ml-3 underline" onClick={() => setReloadMeetings((value) => value + 1)}>Retry</button>
          </div>
        )}
        <div className="order-2 lg:order-1">
          <MeetingsList
            meetings={meetings}
            selectedId={selectedId}
            loading={loadingMeetings}
            onSelect={(m) => setSelectedId(m.id)}
            onDelete={(id) => void handleDeleteMeeting(id)}
          />
        </div>

        <div className="order-1 lg:order-2">
          {selectedMeeting ? (
            <MeetingDetail
              meeting={selectedMeeting}
              localAudioUrl={audioUrls[selectedMeeting.id] ?? null}
              onUpdate={handleMeetingUpdated}
            />
          ) : (
            <RecorderStudio
              onRecordingStateChange={handleRecordingStateChange}
              onMeetingCreated={handleMeetingCreated}
              onMeetingUpdated={handleMeetingUpdated}
            />
          )}
        </div>
      </main>

      <AskNotesDrawer
        open={askOpen}
        meetings={meetings}
        onClose={() => setAskOpen(false)}
        onSelectMeetingByTitle={handleSelectByTitle}
      />
    </div>
  );
}

export default App;
