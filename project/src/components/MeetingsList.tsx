import { useMemo, useState } from 'react';
import { Clock, Search, Trash2, Users } from 'lucide-react';
import { Meeting } from '@/lib/supabase';
import { formatMeetingDate, formatTime } from '@/lib/format';

interface MeetingsListProps {
  meetings: Meeting[];
  selectedId: string | null;
  loading: boolean;
  onSelect: (meeting: Meeting) => void;
  onDelete: (id: string) => void;
}

export function MeetingsList({
  meetings,
  selectedId,
  loading,
  onSelect,
  onDelete,
}: MeetingsListProps) {
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return meetings;
    return meetings.filter(
      (m) =>
        m.title.toLowerCase().includes(q) ||
        (m.summary ?? '').toLowerCase().includes(q)
    );
  }, [meetings, query]);

  return (
    <aside className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <span className="eyebrow">Library ({meetings.length})</span>
      </div>

      <div className="relative">
        <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-warmgray" />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search meetings..."
          className="field pl-10 py-2.5 text-xs"
        />
      </div>

      {loading ? (
        <div className="card p-5 text-center text-xs text-warmgray">
          Loading meetings...
        </div>
      ) : filtered.length === 0 ? (
        <div className="card p-5 text-center text-xs text-warmgray">
          {meetings.length === 0
            ? 'No meetings recorded yet. Start a session to generate notes.'
            : 'No meetings match your search.'}
        </div>
      ) : (
        <div className="flex flex-col gap-2.5">
          {filtered.map((m) => {
            const isSelected = m.id === selectedId;
            return (
              <div
                key={m.id}
                onClick={() => onSelect(m)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelect(m);
                  }
                }}
                className={`group relative cursor-pointer rounded-2xl border p-4 transition-all duration-150 ${
                  isSelected
                    ? 'border-gold bg-white shadow-lift'
                    : 'border-border bg-white/55 hover:border-gold/60 hover:bg-white/80'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <h3 className="line-clamp-1 font-serif text-base font-medium text-midnight">
                    {m.title}
                  </h3>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDelete(m.id);
                    }}
                    className="rounded-lg p-1 text-warmgray opacity-0 transition-opacity hover:bg-error/10 hover:text-error group-hover:opacity-100"
                    title="Delete meeting"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px] text-warmgray">
                  <span>{formatMeetingDate(m.created_at)}</span>
                  <span className="inline-flex items-center gap-1">
                    <Clock className="h-3 w-3" />
                    {formatTime(m.duration_seconds)}
                  </span>
                  {m.speakers.length > 0 && (
                    <span className="inline-flex items-center gap-1">
                      <Users className="h-3 w-3" />
                      {m.speakers.length}
                    </span>
                  )}
                </div>

                {m.summary && (
                  <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-fog/80">
                    {m.summary}
                  </p>
                )}

                <div className="mt-2.5 flex items-center gap-2">
                  <StatusPill status={m.notes_status} />
                  {m.is_public && (
                    <span className="rounded-full border border-gold/40 bg-gold/10 px-2 py-0.5 text-[10px] font-medium text-gold-deep">
                      Shared
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </aside>
  );
}

function StatusPill({ status }: { status: Meeting['notes_status'] }) {
  const styles: Record<Meeting['notes_status'], string> = {
    ready: 'border-success/30 bg-success/10 text-success',
    processing: 'border-gold/40 bg-gold/10 text-gold-deep',
    pending: 'border-border bg-cream/60 text-warmgray',
    error: 'border-error/30 bg-error/10 text-error',
  };
  const labels: Record<Meeting['notes_status'], string> = {
    ready: 'Notes ready',
    processing: 'Summarizing…',
    pending: 'Pending',
    error: 'Notes error',
  };
  return (
    <span
      className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${styles[status]}`}
    >
      {labels[status]}
    </span>
  );
}
