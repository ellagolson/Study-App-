import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { StudySet } from '../types';

interface SetFormModalProps {
  open: boolean;
  editingSet?: StudySet | null;
  onClose: () => void;
  onSave: (data: { title: string; description: string; examDate?: string }) => Promise<void>;
}

export function SetFormModal({ open, editingSet, onClose, onSave }: SetFormModalProps) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [examDate, setExamDate] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setTitle(editingSet?.title ?? '');
      setDescription(editingSet?.description ?? '');
      setExamDate(editingSet?.examDate ?? '');
    }
  }, [open, editingSet]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || saving) return;
    setSaving(true);
    try {
      await onSave({
        title: title.trim(),
        description: description.trim(),
        examDate: examDate || undefined,
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4 backdrop-blur-sm">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="set-form-title"
        className="w-full max-w-md rounded-t-3xl sm:rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6 pb-safe"
      >
        <div className="flex items-start justify-between gap-4">
          <h2 id="set-form-title" className="font-display text-2xl font-semibold text-[var(--ink)]">
            {editingSet ? 'Edit set' : 'Create study set'}
          </h2>
          <button
            onClick={onClose}
            aria-label="Close modal"
            className="flex h-9 w-9 items-center justify-center rounded-lg text-[var(--ink-muted)] hover:bg-[var(--surface-muted)] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="mt-5 space-y-4">
          <div>
            <label htmlFor="set-title" className="block text-xs font-medium text-[var(--ink-muted)] mb-1.5">
              Set title
            </label>
            <input
              id="set-title"
              type="text"
              required
              autoFocus
              maxLength={140}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Organic Chemistry Exam 2"
              className="min-h-[44px] w-full rounded-xl border border-[var(--border)] bg-[var(--canvas)] px-3.5 text-sm text-[var(--ink)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
            />
          </div>

          <div>
            <label htmlFor="set-desc" className="block text-xs font-medium text-[var(--ink-muted)] mb-1.5">
              Description (optional)
            </label>
            <textarea
              id="set-desc"
              rows={2}
              maxLength={600}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Topics, textbook chapters, or notes"
              className="w-full rounded-xl border border-[var(--border)] bg-[var(--canvas)] p-3 text-sm text-[var(--ink)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
            />
          </div>

          <div>
            <label htmlFor="set-exam" className="block text-xs font-medium text-[var(--ink-muted)] mb-1.5">
              Exam date (optional — unlocks backward SRS scheduling)
            </label>
            <input
              id="set-exam"
              type="date"
              value={examDate}
              onChange={(e) => setExamDate(e.target.value)}
              className="min-h-[44px] w-full rounded-xl border border-[var(--border)] bg-[var(--canvas)] px-3.5 text-sm text-[var(--ink)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
            />
            {examDate && (
              <button
                type="button"
                onClick={() => setExamDate('')}
                className="mt-1.5 text-xs text-[var(--ink-muted)] hover:text-[var(--ink)] cursor-pointer"
              >
                Clear exam date
              </button>
            )}
          </div>

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] rounded-xl border border-[var(--border)] px-4 py-2 text-sm font-medium text-[var(--ink)] hover:bg-[var(--surface-muted)] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!title.trim() || saving}
              className="min-h-[44px] rounded-xl bg-[var(--accent)] px-5 py-2 text-sm font-medium text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] disabled:opacity-45 cursor-pointer"
            >
              {saving ? 'Saving…' : editingSet ? 'Save changes' : 'Create set'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
