import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, FileText, Loader2, Sparkles, Trash2, Upload, X } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { useStudyStore } from '../hooks/useStudyStore';
import {
  ExtractMode,
  GeneratedCardDraft,
  generateFlashcardsFromSections,
  isSupportedDocument,
  ParsedSection,
  parseStudyFiles,
} from '../lib/docParser';
import { generateFlashcardsWithGemini, isGeminiProxyConfigured } from '../lib/geminiClient';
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

type GeneratorEngine = 'local' | 'gemini';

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
  const { user } = useStudyStore();
  const online = useOnlineStatus();
  const proxyConfigured = isGeminiProxyConfigured();

  const inputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [parsing, setParsing] = useState(false);
  const [generatingAI, setGeneratingAI] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastSource, setLastSource] = useState<'local' | 'gemini' | null>(null);

  const [engine, setEngine] = useState<GeneratorEngine>(proxyConfigured ? 'gemini' : 'local');
  const [sections, setSections] = useState<ParsedSection[]>([]);
  const [rawPdfFile, setRawPdfFile] = useState<File | null>(null);
  const [fileSummaries, setFileSummaries] = useState<Array<{ name: string; sections: number; type: string }>>([]);
  const [drafts, setDrafts] = useState<GeneratedCardDraft[]>([]);

  const [mode, setMode] = useState<ExtractMode>('auto');
  const [maxCards, setMaxCards] = useState(30);
  const [includeNotes, setIncludeNotes] = useState(true);

  const [targetSetId, setTargetSetId] = useState<string>(defaultSetId ?? (sets[0]?.id || '__new__'));
  const [newSetTitle, setNewSetTitle] = useState('');
  const [newSetExamDate, setNewSetExamDate] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setTargetSetId(defaultSetId ?? '__new__');
    }
  }, [open, defaultSetId]);

  const selectedCount = useMemo(() => drafts.filter((d) => d.selected).length, [drafts]);
  const hasContent = sections.length > 0 || rawPdfFile !== null;
  const canUseGemini = proxyConfigured && online && Boolean(user);

  if (!open) return null;

  const resetAll = () => {
    setSections([]);
    setRawPdfFile(null);
    setFileSummaries([]);
    setDrafts([]);
    setError(null);
    setLastSource(null);
    setNewSetTitle('');
    setNewSetExamDate('');
  };

  const regenerateLocal = (
    nextSections: ParsedSection[],
    nextMode: ExtractMode,
    nextMax: number,
    nextNotes: boolean,
  ) => {
    const generated = generateFlashcardsFromSections(nextSections, {
      mode: nextMode,
      maxCards: nextMax,
      includeNotesAsHints: nextNotes,
    });
    setDrafts(generated);
    setLastSource('local');
  };

  const runGemini = async (
    nextSections: ParsedSection[],
    nextPdfFile: File | null,
    nextMode: ExtractMode,
    nextMax: number,
    nextNotes: boolean,
  ) => {
    setError(null);
    setGeneratingAI(true);
    try {
      const cards = await generateFlashcardsWithGemini({
        sections: nextSections,
        pdfFile: nextPdfFile && nextSections.length === 0 ? nextPdfFile : null,
        mode: nextMode,
        maxCards: Math.min(100, nextMax),
        includeNotes: nextNotes,
      });
      setDrafts(cards);
      setLastSource('gemini');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gemini could not generate flashcards.');
    } finally {
      setGeneratingAI(false);
    }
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
    setRawPdfFile(null);
    try {
      const result = await parseStudyFiles(valid);
      const singlePdf = valid.length === 1 && /\.pdf$/i.test(valid[0].name) ? valid[0] : null;

      if (result.sections.length === 0) {
        if (singlePdf && singlePdf.size <= 7 * 1024 * 1024) {
          setSections([]);
          setRawPdfFile(singlePdf);
          setFileSummaries([{ name: singlePdf.name, sections: 0, type: 'Scanned PDF' }]);
          if (!newSetTitle) setNewSetTitle(result.suggestedSetTitle);
          if (!defaultSetId) setTargetSetId('__new__');
          setDrafts([]);
          setLastSource(null);
          if (proxyConfigured && canUseGemini) {
            setEngine('gemini');
            await runGemini([], singlePdf, mode, maxCards, includeNotes);
          } else {
            setEngine('gemini');
            setError(
              proxyConfigured
                ? !online
                  ? 'This PDF looks scanned (no embedded text). Connect to the internet to read it with Gemini.'
                  : 'This PDF looks scanned (no embedded text). Sign in with Google in Settings to read it with Gemini.'
                : 'This PDF looks scanned (no embedded text). Connect the free Cloudflare Worker proxy to read scanned PDFs with Gemini.',
            );
          }
          return;
        }
        setError('No readable text was found. Scanned image-only PDFs require Gemini via the Cloudflare Worker proxy.');
        return;
      }

      setSections(result.sections);
      setRawPdfFile(singlePdf);
      setFileSummaries(result.fileSummaries);
      if (!newSetTitle) {
        setNewSetTitle(result.suggestedSetTitle);
      }
      if (!defaultSetId) {
        setTargetSetId('__new__');
      }

      if (engine === 'gemini' && canUseGemini) {
        await runGemini(result.sections, null, mode, maxCards, includeNotes);
      } else {
        regenerateLocal(result.sections, mode, maxCards, includeNotes);
      }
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
              Upload PowerPoint (.pptx), PDF (.pdf), Word (.docx), or notes (.txt, .md, .csv). Choose On-device (offline) or Gemini AI (via your free Cloudflare Worker proxy).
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
          {/* Engine Switch */}
          <div className="space-y-2">
            <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-[var(--surface-muted)] p-1">
              <button
                type="button"
                onClick={() => {
                  setEngine('local');
                  setError(null);
                  if (sections.length > 0) {
                    regenerateLocal(sections, mode, maxCards, includeNotes);
                  }
                }}
                className={`inline-flex min-h-[40px] items-center justify-center gap-2 rounded-lg text-xs sm:text-sm font-medium transition-colors cursor-pointer ${
                  engine === 'local'
                    ? 'bg-[var(--surface)] text-[var(--ink)] shadow-sm'
                    : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                }`}
              >
                <FileText className="h-4 w-4" aria-hidden="true" />
                On-device (offline)
              </button>
              <button
                type="button"
                onClick={() => {
                  setEngine('gemini');
                  setError(null);
                }}
                className={`inline-flex min-h-[40px] items-center justify-center gap-2 rounded-lg text-xs sm:text-sm font-medium transition-colors cursor-pointer ${
                  engine === 'gemini'
                    ? 'bg-[var(--surface)] text-[var(--ink)] shadow-sm'
                    : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                }`}
              >
                <Sparkles className="h-4 w-4" aria-hidden="true" />
                Gemini AI
              </button>
            </div>

            {engine === 'gemini' && !proxyConfigured && (
              <p className="rounded-xl border border-[var(--border)] bg-[var(--canvas)] px-3.5 py-2.5 text-xs text-[var(--ink-muted)] leading-relaxed">
                Gemini AI isn&apos;t linked to this build yet. Follow <span className="font-mono-num text-[var(--ink)]">cloudflare-worker/SETUP.md</span> to connect your free Cloudflare Worker proxy and set <span className="font-mono-num text-[var(--ink)]">VITE_GEMINI_PROXY_URL</span> in GitHub Actions Variables. You can keep using <strong>On-device</strong> right now.
              </p>
            )}

            {engine === 'gemini' && proxyConfigured && !online && (
              <p className="rounded-xl bg-[var(--warn-soft)] px-3.5 py-2.5 text-xs text-[var(--warn)]">
                You&apos;re offline. Reconnect to use Gemini AI, or switch to On-device mode.
              </p>
            )}

            {engine === 'gemini' && proxyConfigured && online && !user && (
              <p className="rounded-xl bg-[var(--warn-soft)] px-3.5 py-2.5 text-xs text-[var(--warn)]">
                Sign in with Google in Settings before using Gemini AI (this protects your free proxy quota).
              </p>
            )}
          </div>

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
              {parsing
                ? 'Reading document…'
                : generatingAI
                  ? 'Gemini is creating flashcards…'
                  : 'Tap to choose files or drag them here'}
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
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[var(--danger-soft)] px-4 py-3 text-sm text-[var(--danger)]">
              <span className="flex-1 min-w-[200px]">{error}</span>
              {engine === 'gemini' && sections.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setEngine('local');
                    setError(null);
                    regenerateLocal(sections, mode, maxCards, includeNotes);
                  }}
                  className="shrink-0 rounded-lg border border-current px-3 py-1.5 text-xs font-medium hover:opacity-80 cursor-pointer"
                >
                  Use on-device instead
                </button>
              )}
            </div>
          )}

          {fileSummaries.length > 0 && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-[var(--ink-muted)]">
              {fileSummaries.map((f, i) => (
                <span key={i} className="inline-flex items-center gap-1.5">
                  <FileText className="h-3.5 w-3.5 text-[var(--accent)]" aria-hidden="true" />
                  <strong className="font-medium text-[var(--ink)]">{f.name}</strong>
                  <span className="font-mono-num">
                    {f.type === 'Scanned PDF'
                      ? '(Scanned PDF)'
                      : `(${f.sections} ${f.type === 'Slides' ? 'slides' : f.type === 'PDF' ? 'pages' : 'sections'})`}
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

          {hasContent && (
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
                            if (engine === 'local' && sections.length > 0) {
                              regenerateLocal(sections, opt.id, maxCards, includeNotes);
                            }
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
                        if (engine === 'local' && sections.length > 0) {
                          regenerateLocal(sections, mode, maxCards, e.target.checked);
                        }
                      }}
                      className="h-4 w-4 accent-[var(--accent)]"
                    />
                    Include slide speaker notes as hints
                  </label>

                  <div className="flex items-center gap-2.5">
                    <label htmlFor="doc-max-cards" className="text-xs text-[var(--ink-muted)] whitespace-nowrap">
                      Max cards: <span className="font-mono-num text-[var(--ink)] font-medium">{engine === 'gemini' ? Math.min(100, maxCards) : maxCards}</span>
                    </label>
                    <input
                      id="doc-max-cards"
                      type="range"
                      min={10}
                      max={engine === 'gemini' ? 100 : 150}
                      step={5}
                      value={engine === 'gemini' ? Math.min(100, maxCards) : maxCards}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        setMaxCards(val);
                        if (engine === 'local' && sections.length > 0) {
                          regenerateLocal(sections, mode, val, includeNotes);
                        }
                      }}
                      className="w-28 accent-[var(--accent)]"
                    />
                  </div>
                </div>

                {engine === 'gemini' && (
                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border)] pt-3">
                    <p className="text-xs text-[var(--ink-muted)]">
                      {lastSource === 'gemini'
                        ? 'Drafted with Gemini AI. Adjust options and regenerate anytime.'
                        : 'Sends extracted text (or scanned PDF) to your private Cloudflare Worker proxy.'}
                    </p>
                    <button
                      type="button"
                      disabled={!canUseGemini || generatingAI}
                      onClick={() => void runGemini(sections, rawPdfFile, mode, maxCards, includeNotes)}
                      className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-[var(--accent)] px-4 text-xs font-medium text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] disabled:opacity-40 cursor-pointer"
                    >
                      {generatingAI ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      {generatingAI ? 'Generating…' : lastSource === 'gemini' ? 'Regenerate with Gemini' : 'Generate with Gemini'}
                    </button>
                  </div>
                )}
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
                    {engine === 'gemini'
                      ? 'Ready to draft cards with Gemini AI. Click "Generate with Gemini" above.'
                      : (
                        <>
                          No cards matched this extraction style. Try switching to <strong>Smart mix</strong> or <strong>Slide summaries</strong>.
                        </>
                      )}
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
            {drafts.length > 0
              ? `${selectedCount} cards ready to save${lastSource === 'gemini' ? ' · via Gemini' : ''}`
              : engine === 'gemini'
                ? proxyConfigured
                  ? 'Connected to your private Cloudflare proxy'
                  : 'Connect Cloudflare proxy or use On-device'
                : 'On-device mode — works offline'}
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
