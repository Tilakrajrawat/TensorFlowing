import { FormEvent, useState } from 'react';
import { Loader2, Send, Sparkles, X } from 'lucide-react';
import { Meeting } from '@/lib/supabase';
import { askAcrossMeetings } from '@/lib/notesApi';

interface AskNotesDrawerProps {
  open: boolean;
  meetings: Meeting[];
  onClose: () => void;
  onSelectMeetingByTitle: (title: string) => void;
}

export function AskNotesDrawer({
  open,
  meetings,
  onClose,
  onSelectMeetingByTitle,
}: AskNotesDrawerProps) {
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  const [answer, setAnswer] = useState<string | null>(null);
  const [sources, setSources] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = question.trim();
    if (!trimmed || loading) return;

    setLoading(true);
    setError(null);
    try {
      const res = await askAcrossMeetings(trimmed, meetings);
      setAnswer(res.answer);
      setSources(res.sources);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to search meetings.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-midnight/40 p-4 backdrop-blur-sm animate-fade-in">
      <div className="card w-full max-w-2xl bg-ivory p-6 shadow-lift sm:p-8">
        <div className="flex items-start justify-between gap-4">
          <div>
            <span className="eyebrow inline-flex items-center gap-1.5">
              <Sparkles className="h-3 w-3 text-gold-deep" />
              Gemini Cross-Meeting Q&amp;A
            </span>
            <h2 className="mt-1 font-serif text-2xl font-medium text-midnight">
              Ask across your notes
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-2 text-warmgray transition-colors hover:bg-cream hover:text-midnight"
            aria-label="Close Ask Notes"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 flex gap-2.5">
          <input
            type="text"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="e.g., What deadlines were agreed on last week?"
            className="field flex-1"
            autoFocus
          />
          <button
            type="submit"
            disabled={loading || !question.trim()}
            className="btn-primary px-5"
          >
            {loading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Send className="h-4 w-4" />
            )}
            Ask
          </button>
        </form>

        {error && (
          <div className="mt-4 rounded-xl border border-error/30 bg-error/5 px-4 py-3 text-xs text-error">
            {error}
          </div>
        )}

        {answer !== null && (
          <div className="mt-5 rounded-2xl border border-border bg-white/80 p-5">
            <p className="whitespace-pre-wrap text-sm leading-relaxed text-charcoal">
              {answer || 'No answer returned.'}
            </p>
            {sources.length > 0 && (
              <div className="mt-4 border-t border-border/70 pt-3">
                <span className="eyebrow">Sources</span>
                <div className="mt-2 flex flex-wrap gap-2">
                  {sources.map((title) => (
                    <button
                      key={title}
                      type="button"
                      onClick={() => {
                        onSelectMeetingByTitle(title);
                        onClose();
                      }}
                      className="rounded-full border border-gold/40 bg-gold/10 px-3 py-1 text-xs font-medium text-gold-deep transition-colors hover:bg-gold/20"
                    >
                      {title}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
