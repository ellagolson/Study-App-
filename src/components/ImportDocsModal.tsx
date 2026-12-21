import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, FileText, Trash2, Upload, X } from 'lucide-react';
import {
  ExtractMode,
  GeneratedCardDraft,
  generateFlashcardsFromSections,
  isSupportedDocument,
  ParsedSection,
  parseStudyFiles,
} from '../lib/docParser';
import { StudySet } from '../types';

interface ImportDocsModalProps {
  open: boolean;
  sets: StudySet[];
  defaultSetId?: string | null;
  onClose: () => void;
  onCommit: (payload: {
    targetSetId: string | null;
    newSetTitle: string;
    newSetExamDate?: string;
    cards: Array<{ term: string; definition: string; hint?: string }>;
  }) => Promise<void>;
}

const MODE_OPTIONS: Array<{ id: ExtractMode; label: string; desc: string }> = [
  { id: 'auto', label: 'Smart mix', desc: 'Definitions, key sentences, and slide summaries' },
  { id: 'definitions', label: 'Definitions', desc: 'Lines with :, —, -, =, bold terms, or CSV' },
  { id: 'slides', label: 'Slide summaries', desc: 'One recall card per slide or section heading' },
  { id: 'sentences', label: 'Key sentences', desc: 'Sentences like "X refers to Y" or "X causes Y"' },
];

export function ImportDocsModal({
  open,
  sets,
  defaultSetId,
  onClose,
  onCommit,
}: ImportDocsModalProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [parsing, setParsing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [sections, setSections] = useState<ParsedSection[]>([]);
  const [fileSummaries, setFileSummaries] = useState<Array<{ name: string; sections: number; type: string }>>([]);
  const [drafts, setDrafts] = useState<GeneratedCardDraft[]>([]);

  const [mode, setMode] = useState<ExtractMode>('auto');
  const [maxCards, setMaxCards] = useState(40);
  const [includeNotes, setIncludeNotes] = useState(true);

  const [targetSetId, setTargetSetId] = useState<string>(defaultSetId ?? (sets[0]?.id || '__new__'));
  const [newSetTitle, setNewSetTitle] = useState('');
  const [newSetExamDate, setNewSetExamDate] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setTargetSetId(defaultSetId ?? (sets.length > 0 ? '__new__' : '__new__'));
    }
  }, [open, defaultSetId, sets.length]);

  const selectedCount = useMemo(() => drafts.filter((d) => d.selected).length, [drafts]);

  if (!open) return null;

  const resetAll = () => {
    setSections([]);
    setFileSummaries([]);
    setDrafts([]);
    setError(null);
    setNewSetTitle('');
    setNewSetExamDate('');
  };

  const regenerate = (nextSections: ParsedSection[], nextMode: ExtractMode, nextMax: number, nextNotes: boolean) => {
    const generated = generateFlashcardsFromSections(nextSections, {
      mode: nextMode,
      maxCards: nextMax,
      includeNotesAsHints: nextNotes,
    });
    setDrafts(generated);
  };

  const handleFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);
    const valid = files.filter(isSupportedDocument);
    if (valid.length === 0) {
      setError('Please upload .pdf, .pptx, .docx, .txt, .md, or .csv files.');
      return;
    }

    setError(null);
    setParsing(true);
    try {
      const result = await parseStudyFiles(valid);
      if (result.sections.length === 0) {
        setError('No readable text was found. Scanned image-only PDFs are not supported offline.');
        setParsing(false);
        return;
      }
      setSections(result.sections);
      setFileSummaries(result.fileSummaries);
      if (!newSetTitle) {
        setNewSetTitle(result.suggestedSetTitle);
      }
      if (!defaultSetId) {
        setTargetSetId('__new__');
      }
      regenerate(result.sections, mode, maxCards, includeNotes);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not read that file. Please try another document.');
    } finally {
      setParsing(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const handleSave = async () => {
    const chosen = drafts.filter((d) => d.selected && d.term.trim() && d.definition.trim());
    if (chosen.length === 0 || saving) return;
    const creatingNew = targetSetId === '__new__' || sets.length === 0;
    if (creatingNew && !newSetTitle.trim()) {
      setError('Enter a name for the new study set.');
      return;
    }
    setSaving(true);
    try {
      await onCommit({
        targetSetId: creatingNew ? null : targetSetId,
        newSetTitle: newSetTitle.trim() || 'Uploaded Study Set',
        newSetExamDate: creatingNew ? newSetExamDate || undefined : undefined,
        cards: chosen.map((c) => ({
          term: c.term.trim(),
          definition: c.definition.trim(),
          hint: c.hint?.trim() || undefined,
        })),
      });
      resetAll();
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
        aria-labelledby="import-docs-title"
        className="flex max-h-[94dvh] w-full max-w-3xl flex-col rounded-t-3xl sm:rounded-2xl border border-[var(--border)] bg-[var(--surface)]"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-[var(--border)] px-6 py-4">
          <div>
            <h2 id="import-docs-title" className="font-display text-xl sm:text-2xl font-semibold text-[var(--ink)]">
              Create cards from slides or documents
            </h2>
            <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
              Upload PowerPoint (.pptx), PDF (.pdf), Word (.docx), or notes (.txt, .md, .csv). Processed privately on your device — works offline.
            </p>
          </div>
          <button
            onClick={() => {
              resetAll();
              onClose();
            }}
            aria-label="Close document importer"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-[var(--ink-muted)] hover:bg-[var(--surface-muted)] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          {/* Drop Zone */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              void handleFiles(e.dataTransfer.files);
            }}
            onClick={() => inputRef.current?.click()}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                inputRef.current?.click();
              }
            }}
            className={`flex flex-col items-center justify-center rounded-2xl border-2 border-dashed p-6 sm:p-8 text-center transition-colors cursor-pointer ${
              dragging
                ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                : 'border-[var(--border)] bg-[var(--canvas)] hover:border-[var(--accent)]/60'
            }`}
          >
            <Upload className="h-7 w-7 text-[var(--accent)]" aria-hidden="true" />
            <p className="mt-2.5 text-sm font-medium text-[var(--ink)]">
              {parsing ? 'Reading document…' : 'Tap to choose files or drag them here'}
            </p>
            <p className="mt-1 text-xs text-[var(--ink-muted)]">
              .pptx · .pdf · .docx · .txt · .md · .csv (multiple files supported)
            </p>
            <input
              ref={inputRef}
              type="file"
              multiple
              accept=".pdf,.pptx,.docx,.txt,.md,.csv,application/pdf"
              className="hidden"
              onChange={(e) => {
                void handleFiles(e.target.files);
              }}
            />
          </div>

          {error && (
            <div className="rounded-xl bg-[var(--danger-soft)] px-4 py-3 text-sm text-[var(--danger)]">
              {error}
            </div>
          )}

          {fileSummaries.length > 0 && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-[var(--ink-muted)]">
              {fileSummaries.map((f, i) => (
                <span key={i} className="inline-flex items-center gap-1.5">
                  <FileText className="h-3.5 w-3.5 text-[var(--accent)]" aria-hidden="true" />
                  <strong className="font-medium text-[var(--ink)]">{f.name}</strong>
                  <span className="font-mono-num">
                    ({f.sections} {f.type === 'Slides' ? 'slides' : f.type === 'PDF' ? 'pages' : 'sections'})
                  </span>
                </span>
              ))}
              <button
                type="button"
                onClick={resetAll}
                className="text-xs font-medium text-[var(--ink-muted)] hover:text-[var(--ink)] underline cursor-pointer ml-auto"
              >
                Clear files
              </button>
            </div>
          )}

          {sections.length > 0 && (
            <>
              {/* Extraction Controls */}
              <div className="space-y-4 rounded-2xl border border-[var(--border)] bg-[var(--canvas)] p-4">
                <div>
                  <span className="block text-xs font-medium text-[var(--ink-muted)] mb-2">
                    How should cards be generated?
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                    {MODE_OPTIONS.map((opt) => {
                      const active = mode === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => {
                            setMode(opt.id);
                            regenerate(sections, opt.id, maxCards, includeNotes);
                          }}
                          className={`rounded-xl border p-2.5 text-left transition-colors cursor-pointer ${
                            active
                              ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                              : 'border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-muted)]'
                          }`}
                        >
                          <p className="text-xs font-semibold text-[var(--ink)]">{opt.label}</p>
                          <p className="mt-0.5 text-[11px] text-[var(--ink-muted)] leading-snug">{opt.desc}</p>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-4 border-t border-[var(--border)] pt-3">
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-[var(--ink)] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={includeNotes}
                      onChange={(e) => {
                        setIncludeNotes(e.target.checked);
                        regenerate(sections, mode, maxCards, e.target.checked);
                      }}
                      className="h-4 w-4 accent-[var(--accent)]"
                    />
                    Include slide speaker notes as hints
                  </label>

                  <div className="flex items-center gap-2.5">
                    <label htmlFor="doc-max-cards" className="text-xs text-[var(--ink-muted)] whitespace-nowrap">
                      Max cards: <span className="font-mono-num text-[var(--ink)] font-medium">{maxCards}</span>
                    </label>
                    <input
                      id="doc-max-cards"
                      type="range"
                      min={10}
                      max={150}
                      step={5}
                      value={maxCards}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        setMaxCards(val);
                        regenerate(sections, mode, val, includeNotes);
                      }}
                      className="w-28 accent-[var(--accent)]"
                    />
                  </div>
                </div>
              </div>

              {/* Destination Set */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="doc-dest" className="block text-xs font-medium text-[var(--ink-muted)] mb-1">
                    Save cards to
                  </label>
                  <select
                    id="doc-dest"
                    value={targetSetId}
                    onChange={(e) => setTargetSetId(e.target.value)}
                    className="min-h-[42px] w-full rounded-xl border border-[var(--border)] bg-[var(--canvas)] px-3 text-sm text-[var(--ink)]"
                  >
                    <option value="__new__">+ Create a new study set</option>
                    {sets.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.title} ({s.cardCount} cards)
                      </option>
                    ))}
                  </select>
                </div>

                {(targetSetId === '__new__' || sets.length === 0) && (
                  <div>
                    <label htmlFor="doc-new-title" className="block text-xs font-medium text-[var(--ink-muted)] mb-1">
                      New set title
                    </label>
                    <input
                      id="doc-new-title"
                      type="text"
                      value={newSetTitle}
                      onChange={(e) => setNewSetTitle(e.target.value)}
                      placeholder="e.g. Week 4 Lecture Slides"
                      className="min-h-[42px] w-full rounded-xl border border-[var(--border)] bg-[var(--canvas)] px-3 text-sm text-[var(--ink)]"
                    />
                  </div>
                )}

                {(targetSetId === '__new__' || sets.length === 0) && (
                  <div>
                    <label htmlFor="doc-new-exam" className="block text-xs font-medium text-[var(--ink-muted)] mb-1">
                      Exam date (optional)
                    </label>
                    <input
                      id="doc-new-exam"
                      type="date"
                      value={newSetExamDate}
                      onChange={(e) => setNewSetExamDate(e.target.value)}
                      className="min-h-[42px] w-full rounded-xl border border-[var(--border)] bg-[var(--canvas)] px-3 text-sm text-[var(--ink)]"
                    />
                  </div>
                )}
              </div>

              {/* Editable Preview */}
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--ink-muted)]">
                  <span className="font-medium text-[var(--ink)]">
                    Review generated cards ({selectedCount} selected of {drafts.length})
                  </span>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => setDrafts((prev) => prev.map((d) => ({ ...d, selected: true })))}
                      className="hover:text-[var(--ink)] cursor-pointer"
                    >
                      Select all
                    </button>
                    <button
                      type="button"
                      onClick={() => setDrafts((prev) => prev.map((d) => ({ ...d, selected: false })))}
                      className="hover:text-[var(--ink)] cursor-pointer"
                    >
                      Deselect all
                    </button>
                  </div>
                </div>

                {drafts.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-[var(--border)] p-6 text-center text-sm text-[var(--ink-muted)]">
                    No cards matched this extraction style. Try switching to <strong>Smart mix</strong> or <strong>Slide summaries</strong>.
                  </p>
                ) : (
                  <div className="max-h-72 overflow-y-auto divide-y divide-[var(--border)] rounded-xl border border-[var(--border)] bg-[var(--canvas)]">
                    {drafts.map((card) => (
                      <div key={card.id} className={`flex items-start gap-3 p-3 ${card.selected ? '' : 'opacity-50'}`}>
                        <button
                          type="button"
                          onClick={() =>
                            setDrafts((prev) =>
                              prev.map((d) => (d.id === card.id ? { ...d, selected: !d.selected } : d)),
                            )
                          }
                          aria-label={card.selected ? 'Deselect card' : 'Select card'}
                          className={`mt-1 flex h-5 w-5 shrink-0 items-center justify-center rounded border text-[11px] font-bold cursor-pointer ${
                            card.selected
                              ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-ink)]'
                              : 'border-[var(--border)] bg-[var(--surface)]'
                          }`}
                        >
                          {card.selected ? <Check className="h-3.5 w-3.5" /> : null}
                        </button>

                        <div className="flex-1 grid grid-cols-1 sm:grid-cols-2 gap-2 min-w-0">
                          <input
                            value={card.term}
                            onChange={(e) =>
                              setDrafts((prev) =>
                                prev.map((d) => (d.id === card.id ? { ...d, term: e.target.value } : d)),
                              )
                            }
                            aria-label="Card term"
                            className="min-h-[36px] rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 text-xs font-medium text-[var(--ink)]"
                          />
                          <input
                            value={card.definition}
                            onChange={(e) =>
                              setDrafts((prev) =>
                                prev.map((d) => (d.id === card.id ? { ...d, definition: e.target.value } : d)),
                              )
                            }
                            aria-label="Card definition"
                            className="min-h-[36px] rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 text-xs text-[var(--ink-muted)]"
                          />
                          <p className="sm:col-span-2 text-[11px] text-[var(--ink-muted)]">
                            {card.source} · {card.kind}
                            {card.hint ? ` · Hint added` : ''}
                          </p>
                        </div>

                        <button
                          type="button"
                          onClick={() => setDrafts((prev) => prev.filter((d) => d.id !== card.id))}
                          aria-label="Remove generated card"
                          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--ink-muted)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)] cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-3 border-t border-[var(--border)] px-6 py-4 pb-safe">
          <span className="text-xs text-[var(--ink-muted)]">
            {drafts.length > 0 ? `${selectedCount} cards ready to save` : 'No server uploads or API keys needed'}
          </span>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => {
                resetAll();
                onClose();
              }}
              className="min-h-[44px] rounded-xl border border-[var(--border)] px-4 text-sm font-medium text-[var(--ink)] hover:bg-[var(--surface-muted)] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={selectedCount === 0 || saving}
              onClick={() => void handleSave()}
              className="min-h-[44px] rounded-xl bg-[var(--accent)] px-5 text-sm font-medium text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] disabled:opacity-40 cursor-pointer"
            >
              {saving ? 'Saving…' : `Save ${selectedCount || ''} cards`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
