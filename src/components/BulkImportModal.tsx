import { useMemo, useState } from 'react';
import { ArrowLeftRight, X } from 'lucide-react';

interface BulkImportModalProps {
  open: boolean;
  onClose: () => void;
  onImport: (items: Array<{ term: string; definition: string; acceptedDefinitions?: string[] }>) => Promise<void>;
}

type SeparatorChoice = 'tab' | 'comma' | 'semicolon' | 'dash' | 'pipe' | 'custom';
type RowSeparatorChoice = 'newline' | 'blankline';

export function BulkImportModal({ open, onClose, onImport }: BulkImportModalProps) {
  const [raw, setRaw] = useState('');
  const [sepChoice, setSepChoice] = useState<SeparatorChoice>('tab');
  const [customSep, setCustomSep] = useState(': ');
  const [rowSep, setRowSep] = useState<RowSeparatorChoice>('newline');
  const [swapSides, setSwapSides] = useState(false);
  const [splitAlternates, setSplitAlternates] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const separator = useMemo(() => {
    switch (sepChoice) {
      case 'tab':
        return '\t';
      case 'comma':
        return ',';
      case 'semicolon':
        return ';';
      case 'dash':
        return ' - ';
      case 'pipe':
        return '|';
      case 'custom':
        return customSep || ',';
    }
  }, [sepChoice, customSep]);

  const parsed = useMemo(() => {
    if (!raw.trim()) return [];
    const rows =
      rowSep === 'newline'
        ? raw.split(/\r?\n/)
        : raw.split(/\r?\n\s*\r?\n/);

    const items: Array<{ term: string; definition: string; acceptedDefinitions?: string[] }> = [];
    for (const row of rows) {
      const trimmed = row.trim();
      if (!trimmed) continue;
      const idx = trimmed.indexOf(separator);
      if (idx === -1) continue;
      const left = trimmed.slice(0, idx).trim();
      const right = trimmed.slice(idx + separator.length).trim();
      if (!left || !right) continue;

      const term = swapSides ? right : left;
      const defRaw = swapSides ? left : right;
      const altList =
        splitAlternates && defRaw.includes(';')
          ? defRaw
              .split(';')
              .map((s) => s.trim())
              .filter(Boolean)
          : undefined;
      items.push({
        term,
        definition: defRaw,
        acceptedDefinitions: altList && altList.length > 1 ? altList : undefined,
      });
    }
    return items;
  }, [raw, separator, rowSep, swapSides, splitAlternates]);

  if (!open) return null;

  const handleSubmit = async () => {
    if (parsed.length === 0 || submitting) return;
    setSubmitting(true);
    try {
      await onImport(parsed);
      setRaw('');
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4 backdrop-blur-sm">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="bulk-import-title"
        className="flex max-h-[92dvh] w-full max-w-2xl flex-col rounded-t-3xl sm:rounded-2xl border border-[var(--border)] bg-[var(--surface)]"
      >
        <div className="flex items-center justify-between border-b border-[var(--border)] px-6 py-4">
          <div>
            <h2 id="bulk-import-title" className="font-display text-xl font-semibold">
              Bulk paste cards
            </h2>
            <p className="text-xs text-[var(--ink-muted)] mt-0.5">
              Paste from Notes, Quizlet exports, or spreadsheets using any separator.
            </p>
          </div>
          <button
            onClick={onClose}
            aria-label="Close bulk import"
            className="flex h-10 w-10 items-center justify-center rounded-xl text-[var(--ink-muted)] hover:bg-[var(--surface-muted)] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[var(--ink-muted)] mb-1.5">
                Between term and definition
              </label>
              <select
                value={sepChoice}
                onChange={(e) => setSepChoice(e.target.value as SeparatorChoice)}
                className="min-h-[44px] w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 text-sm text-[var(--ink)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
              >
                <option value="tab">Tab (spreadsheet paste)</option>
                <option value="comma">Comma (,)</option>
                <option value="dash">Hyphen ( - )</option>
                <option value="semicolon">Semicolon (;)</option>
                <option value="pipe">Pipe (|)</option>
                <option value="custom">Custom separator</option>
              </select>
              {sepChoice === 'custom' && (
                <input
                  type="text"
                  value={customSep}
                  onChange={(e) => setCustomSep(e.target.value)}
                  placeholder="e.g. :: or =>"
                  className="mt-2 min-h-[40px] w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 text-sm text-[var(--ink)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
                />
              )}
            </div>

            <div>
              <label className="block text-xs font-medium text-[var(--ink-muted)] mb-1.5">
                Between cards
              </label>
              <select
                value={rowSep}
                onChange={(e) => setRowSep(e.target.value as RowSeparatorChoice)}
                className="min-h-[44px] w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 text-sm text-[var(--ink)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
              >
                <option value="newline">New line</option>
                <option value="blankline">Blank line</option>
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-4">
            <button
              type="button"
              onClick={() => setSwapSides((v) => !v)}
              className={`inline-flex min-h-[40px] items-center gap-2 rounded-xl border px-3.5 text-xs font-medium transition-colors cursor-pointer ${
                swapSides
                  ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                  : 'border-[var(--border)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
              }`}
            >
              <ArrowLeftRight className="h-3.5 w-3.5" aria-hidden="true" />
              {swapSides ? 'Swapped: definition → term' : 'Order: term → definition'}
            </button>
            <label className="inline-flex min-h-[40px] items-center gap-2 text-xs text-[var(--ink-muted)] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={splitAlternates}
                onChange={(e) => setSplitAlternates(e.target.checked)}
                className="h-4 w-4 accent-[var(--accent)] rounded"
              />
              Accept semicolon-separated alternates in definitions
            </label>
          </div>

          <div>
            <label htmlFor="bulk-textarea" className="block text-xs font-medium text-[var(--ink-muted)] mb-1.5">
              Paste cards here
            </label>
            <textarea
              id="bulk-textarea"
              value={raw}
              onChange={(e) => setRaw(e.target.value)}
              rows={7}
              placeholder={
                sepChoice === 'tab'
                  ? 'Osmosis\tDiffusion of water across a membrane\nMitosis\tDivision producing two identical cells'
                  : `Osmosis${separator}Diffusion of water across a membrane\nMitosis${separator}Division producing two identical cells`
              }
              className="w-full rounded-xl border border-[var(--border)] bg-[var(--canvas)] p-3.5 font-mono-num text-sm text-[var(--ink)] placeholder:text-[var(--ink-muted)]/60 focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
            />
          </div>

          {parsed.length > 0 && (
            <div>
              <div className="flex items-center justify-between text-xs text-[var(--ink-muted)] mb-2">
                <span>Preview</span>
                <span className="font-mono-num">{parsed.length} cards ready</span>
              </div>
              <div className="max-h-44 overflow-y-auto divide-y divide-[var(--border)] rounded-xl border border-[var(--border)] bg-[var(--canvas)]">
                {parsed.slice(0, 12).map((item, idx) => (
                  <div key={idx} className="grid grid-cols-2 gap-3 px-3.5 py-2.5 text-sm">
                    <span className="font-medium text-[var(--ink)] truncate">{item.term}</span>
                    <span className="text-[var(--ink-muted)] truncate">{item.definition}</span>
                  </div>
                ))}
                {parsed.length > 12 && (
                  <div className="px-3.5 py-2 text-xs text-[var(--ink-muted)]">
                    + {parsed.length - 12} more cards
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-3 border-t border-[var(--border)] px-6 py-4 pb-safe">
          <button
            onClick={onClose}
            className="min-h-[44px] rounded-xl border border-[var(--border)] px-4 py-2 text-sm font-medium text-[var(--ink)] hover:bg-[var(--surface-muted)] cursor-pointer"
          >
            Cancel
          </button>
          <button
            onClick={() => {
              void handleSubmit();
            }}
            disabled={parsed.length === 0 || submitting}
            className="min-h-[44px] rounded-xl bg-[var(--accent)] px-5 py-2 text-sm font-medium text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] disabled:opacity-45 disabled:cursor-not-allowed transition-colors cursor-pointer"
          >
            {submitting ? 'Adding…' : `Add ${parsed.length || ''} cards`}
          </button>
        </div>
      </div>
    </div>
  );
}
