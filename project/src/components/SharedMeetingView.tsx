import { useEffect, useState } from 'react';
import { ArrowLeft, Loader2 } from 'lucide-react';
import { MeetingDetail } from '@/components/MeetingDetail';
import { getMeetingByToken, Meeting } from '@/lib/supabase';

interface SharedMeetingViewProps {
  shareToken: string;
}

export function SharedMeetingView({ shareToken }: SharedMeetingViewProps) {
  const [meeting, setMeeting] = useState<Meeting | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    getMeetingByToken(shareToken)
      .then((res) => {
        if (!cancelled) setMeeting(res);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Failed to load shared notes.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [shareToken]);

  return (
    <div className="min-h-screen bg-ivory">
      <header className="border-b border-border/80 bg-ivory/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-4xl items-center justify-between px-5 py-4 sm:px-8">
          <a href="/" className="inline-flex items-center gap-2 text-xs font-medium text-warmgray hover:text-midnight">
            <ArrowLeft className="h-3.5 w-3.5" />
            Vinxa Web
          </a>
          <span className="eyebrow">Shared Meeting Notes</span>
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-5 py-8 sm:px-8">
        {loading ? (
          <div className="card flex items-center justify-center gap-2 p-10 text-sm text-warmgray">
            <Loader2 className="h-4 w-4 animate-spin" />
            Loading shared meeting…
          </div>
        ) : error ? (
          <div className="card p-8 text-center text-sm text-error">{error}</div>
        ) : !meeting ? (
          <div className="card p-8 text-center">
            <h1 className="font-serif text-2xl text-midnight">Notes not found</h1>
            <p className="mt-2 text-sm text-warmgray">
              This share link may have been disabled or does not exist.
            </p>
          </div>
        ) : (
          <MeetingDetail meeting={meeting} readOnly />
        )}
      </main>
    </div>
  );
}
