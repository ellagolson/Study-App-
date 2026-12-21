import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Calendar,
  ClipboardPaste,
  FileUp,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Star,
  Trash2,
  Check,
  X,
} from 'lucide-react';
import { useStudyStore } from '../hooks/useStudyStore';
import { computeDailyPlan } from '../lib/srs';
import { formatExamCountdown, StudyCard } from '../types';
import { BulkImportModal } from './BulkImportModal';
import { ConfirmModal } from './ConfirmModal';

interface SetDetailViewProps {
  setId: string;
  onBack: () => void;
  onStartLearn: (setId: string) => void;
  onEditSetMeta: (setId: string) => void;
  onOpenDocImport: (setId: string) => void;
}

export function SetDetailView({ setId, onBack, onStartLearn, onEditSetMeta, onOpenDocImport }: SetDetailViewProps) {
  const {
    sets,
    cardsBySet,
    progressBySet,
    ensureSetLoaded,
    addCard,
    addCardsBulk,
    updateCard,
    deleteCard,
    deleteSet,
    restartSetProgress,
  } = useStudyStore();

  const set = sets.find((s) => s.id === setId);
  const cards = cardsBySet[setId] ?? [];
  const progMap = progressBySet[setId] ?? {};

  const [queryText, setQueryText] = useState('');
  const [starredFilter, setStarredFilter] = useState(false);
  const [newTerm, setNewTerm] = useState('');
  const [newDef, setNewDef] = useState('');
  const [newAltDef, setNewAltDef] = useState('');
  const [newHint, setNewHint] = useState('');
  const [showAdvancedNew, setShowAdvancedNew] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTerm, setEditTerm] = useState('');
  const [editDef, setEditDef] = useState('');
  const [editAltDef, setEditAltDef] = useState('');
  const [editHint, setEditHint] = useState('');

  const [showBulkModal, setShowBulkModal] = useState(false);
  const [confirmDeleteSet, setConfirmDeleteSet] = useState(false);
  const [confirmResetProgress, setConfirmResetProgress] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    void ensureSetLoaded(setId);
  }, [setId, ensureSetLoaded]);

  const plan = useMemo(
    () => computeDailyPlan(cards, progMap, set?.examDate),
    [cards, progMap, set?.examDate],
  );

  const filteredCards = useMemo(() => {
    const q = queryText.trim().toLowerCase();
    return cards.filter((c) => {
      if (starredFilter && !c.starred) return false;
      if (!q) return true;
      return c.term.toLowerCase().includes(q) || c.definition.toLowerCase().includes(q);
    });
  }, [cards, queryText, starredFilter]);

  if (!set) {
    return (
      <div className="mx-auto max-w-4xl px-4 sm:px-6 py-12 text-center">
        <p className="text-sm text-[var(--ink-muted)]">This set could not be found.</p>
        <button
          onClick={onBack}
          className="mt-4 min-h-[44px] rounded-xl bg-[var(--accent)] px-5 py-2 text-sm font-medium text-[var(--accent-ink)] cursor-pointer"
        >
          Back to library
        </button>
      </div>
    );
  }

  const countdown = formatExamCountdown(set.examDate);

  const handleAddCard = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTerm.trim() || !newDef.trim()) return;
    const altDefs = newAltDef
      .split(';')
      .map((s) => s.trim())
      .filter(Boolean);
    await addCard(setId, {
      term: newTerm,
      definition: newDef,
      acceptedDefinitions: altDefs.length > 0 ? altDefs : undefined,
      hint: newHint.trim() || undefined,
    });
    setNewTerm('');
    setNewDef('');
    setNewAltDef('');
    setNewHint('');
    setFeedback('Card added.');
    setTimeout(() => setFeedback(null), 2000);
  };

  const beginEdit = (card: StudyCard) => {
    setEditingId(card.id);
    setEditTerm(card.term);
    setEditDef(card.definition);
    setEditAltDef((card.acceptedDefinitions ?? []).join('; '));
    setEditHint(card.hint ?? '');
  };

  const saveEdit = async () => {
    if (!editingId || !editTerm.trim() || !editDef.trim()) return;
    const altDefs = editAltDef
      .split(';')
      .map((s) => s.trim())
      .filter(Boolean);
    await updateCard(setId, editingId, {
      term: editTerm,
      definition: editDef,
      acceptedDefinitions: altDefs,
      hint: editHint.trim(),
    });
    setEditingId(null);
  };

  return (
    <div className="mx-auto max-w-5xl px-4 sm:px-6 py-6 sm:py-8 space-y-8">
      <button
        onClick={onBack}
        className="inline-flex min-h-[40px] items-center gap-1.5 text-sm font-medium text-[var(--ink-muted)] hover:text-[var(--ink)] transition-colors cursor-pointer"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        All sets
      </button>

      {/* Set Header */}
      <section className="flex flex-col md:flex-row md:items-end justify-between gap-6 border-b border-[var(--border)] pb-6">
        <div className="space-y-2 max-w-2xl">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-mono-num text-[var(--ink-muted)]">
            <span>{cards.length} {cards.length === 1 ? 'card' : 'cards'}</span>
            <span aria-hidden="true">·</span>
            <span>{plan.masteredCount} mastered</span>
            <span aria-hidden="true">·</span>
            <span>{plan.familiarCount} familiar</span>
            {countdown && (
              <>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1 text-[var(--accent)] font-medium">
                  <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                  {countdown}
                </span>
              </>
            )}
          </div>
          <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight text-[var(--ink)]">
            {set.title}
          </h1>
          {set.description && (
            <p className="text-[15px] text-[var(--ink-muted)] leading-relaxed">{set.description}</p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            onClick={() => onEditSetMeta(setId)}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2 text-sm font-medium text-[var(--ink)] hover:bg-[var(--surface-muted)] cursor-pointer"
          >
            <Pencil className="h-4 w-4" aria-hidden="true" />
            Edit set
          </button>
          <button
            onClick={() => onStartLearn(setId)}
            disabled={cards.length === 0}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[var(--accent)] px-5 py-2 text-sm font-medium text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
          >
            Learn mode
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </section>

      {/* Compact Daily Plan Strip */}
      {cards.length > 0 && (
        <section className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
            <p className="text-xs text-[var(--ink-muted)]">New today</p>
            <p className="mt-1 font-mono-num text-2xl font-semibold text-[var(--ink)]">{plan.newToday}</p>
          </div>
          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
            <p className="text-xs text-[var(--ink-muted)]">Due for review</p>
            <p className="mt-1 font-mono-num text-2xl font-semibold text-[var(--ink)]">{plan.reviewToday}</p>
          </div>
          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
            <p className="text-xs text-[var(--ink-muted)]">Learning</p>
            <p className="mt-1 font-mono-num text-2xl font-semibold text-[var(--ink)]">{plan.learningCount}</p>
          </div>
          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
            <p className="text-xs text-[var(--ink-muted)]">Mastered</p>
            <p className="mt-1 font-mono-num text-2xl font-semibold text-[var(--accent)]">{plan.masteredCount}</p>
          </div>
        </section>
      )}

      {/* Add Card Form */}
      <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <h2 className="font-display text-lg font-semibold text-[var(--ink)]">Add a card</h2>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onOpenDocImport(setId)}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[var(--accent)]/40 bg-[var(--accent-soft)] px-3.5 py-2 text-xs font-medium text-[var(--accent)] hover:opacity-90 cursor-pointer"
            >
              <FileUp className="h-3.5 w-3.5" aria-hidden="true" />
              From slides / docs
            </button>
            <button
              type="button"
              onClick={() => setShowBulkModal(true)}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[var(--border)] px-3.5 py-2 text-xs font-medium text-[var(--ink)] hover:bg-[var(--surface-muted)] cursor-pointer"
            >
              <ClipboardPaste className="h-3.5 w-3.5" aria-hidden="true" />
              Bulk paste cards
            </button>
          </div>
        </div>

        <form onSubmit={(e) => void handleAddCard(e)} className="space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label htmlFor="new-term" className="block text-xs font-medium text-[var(--ink-muted)] mb-1">
                Term
              </label>
              <input
                id="new-term"
                type="text"
                value={newTerm}
                onChange={(e) => setNewTerm(e.target.value)}
                placeholder="e.g. Osmosis"
                className="min-h-[44px] w-full rounded-xl border border-[var(--border)] bg-[var(--canvas)] px-3.5 text-sm text-[var(--ink)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
              />
            </div>
            <div>
              <label htmlFor="new-def" className="block text-xs font-medium text-[var(--ink-muted)] mb-1">
                Definition
              </label>
              <input
                id="new-def"
                type="text"
                value={newDef}
                onChange={(e) => setNewDef(e.target.value)}
                placeholder="e.g. Diffusion of water across a membrane"
                className="min-h-[44px] w-full rounded-xl border border-[var(--border)] bg-[var(--canvas)] px-3.5 text-sm text-[var(--ink)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
              />
            </div>
          </div>

          {showAdvancedNew && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
              <div>
                <label htmlFor="new-alt" className="block text-xs font-medium text-[var(--ink-muted)] mb-1">
                  Alternate accepted answers (optional, separate with ;)
                </label>
                <input
                  id="new-alt"
                  type="text"
                  value={newAltDef}
                  onChange={(e) => setNewAltDef(e.target.value)}
                  placeholder="e.g. water diffusion; passive water movement"
                  className="min-h-[42px] w-full rounded-xl border border-[var(--border)] bg-[var(--canvas)] px-3.5 text-sm text-[var(--ink)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
                />
              </div>
              <div>
                <label htmlFor="new-hint" className="block text-xs font-medium text-[var(--ink-muted)] mb-1">
                  Hint (optional)
                </label>
                <input
                  id="new-hint"
                  type="text"
                  value={newHint}
                  onChange={(e) => setNewHint(e.target.value)}
                  placeholder="e.g. Remember selectively permeable"
                  className="min-h-[42px] w-full rounded-xl border border-[var(--border)] bg-[var(--canvas)] px-3.5 text-sm text-[var(--ink)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
                />
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <button
              type="button"
              onClick={() => setShowAdvancedNew((v) => !v)}
              className="text-xs font-medium text-[var(--ink-muted)] hover:text-[var(--ink)] cursor-pointer"
            >
              {showAdvancedNew ? 'Hide alternates & hint' : '+ Add alternate answers or hint'}
            </button>
            <div className="flex items-center gap-3">
              {feedback && <span className="text-xs text-[var(--accent)] font-medium">{feedback}</span>}
              <button
                type="submit"
                disabled={!newTerm.trim() || !newDef.trim()}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[var(--accent)] px-5 py-2 text-sm font-medium text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                Add card
              </button>
            </div>
          </div>
        </form>
      </section>

      {/* Card List */}
      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[var(--ink-muted)]" aria-hidden="true" />
            <input
              type="search"
              value={queryText}
              onChange={(e) => setQueryText(e.target.value)}
              placeholder="Search cards in this set"
              className="min-h-[44px] w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] pl-10 pr-4 text-sm text-[var(--ink)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
            />
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setStarredFilter((v) => !v)}
              className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border px-3.5 text-xs font-medium transition-colors cursor-pointer ${
                starredFilter
                  ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                  : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
              }`}
            >
              <Star className="h-3.5 w-3.5" fill={starredFilter ? 'currentColor' : 'none'} aria-hidden="true" />
              Starred only
            </button>
          </div>
        </div>

        {filteredCards.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[var(--border)] bg-[var(--surface)] p-8 text-center text-sm text-[var(--ink-muted)]">
            {cards.length === 0
              ? 'No cards yet. Add one above or use Bulk paste cards.'
              : 'No cards match your current filter.'}
          </div>
        ) : (
          <div className="divide-y divide-[var(--border)] rounded-2xl border border-[var(--border)] bg-[var(--surface)] overflow-hidden">
            {filteredCards.map((card) => {
              const stage = progMap[card.id]?.stage ?? 'new';
              const stageLabel =
                stage === 'mastered' ? 'Mastered' : stage === 'familiar' ? 'Familiar' : stage === 'learning' ? 'Learning' : 'New';
              const isEditing = editingId === card.id;

              if (isEditing) {
                return (
                  <div key={card.id} className="p-4 sm:p-5 bg-[var(--canvas)] space-y-3">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <input
                        value={editTerm}
                        onChange={(e) => setEditTerm(e.target.value)}
                        aria-label="Edit term"
                        className="min-h-[42px] rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 text-sm text-[var(--ink)]"
                      />
                      <input
                        value={editDef}
                        onChange={(e) => setEditDef(e.target.value)}
                        aria-label="Edit definition"
                        className="min-h-[42px] rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 text-sm text-[var(--ink)]"
                      />
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <input
                        value={editAltDef}
                        onChange={(e) => setEditAltDef(e.target.value)}
                        placeholder="Alternate answers separated by ;"
                        aria-label="Edit alternate answers"
                        className="min-h-[40px] rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 text-xs text-[var(--ink)]"
                      />
                      <input
                        value={editHint}
                        onChange={(e) => setEditHint(e.target.value)}
                        placeholder="Optional hint"
                        aria-label="Edit hint"
                        className="min-h-[40px] rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 text-xs text-[var(--ink)]"
                      />
                    </div>
                    <div className="flex justify-end gap-2">
                      <button
                        onClick={() => setEditingId(null)}
                        className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-[var(--border)] px-3 text-xs font-medium text-[var(--ink)] cursor-pointer"
                      >
                        <X className="h-3.5 w-3.5" /> Cancel
                      </button>
                      <button
                        onClick={() => void saveEdit()}
                        className="inline-flex min-h-[38px] items-center gap-1 rounded-lg bg-[var(--accent)] px-3 text-xs font-medium text-[var(--accent-ink)] cursor-pointer"
                      >
                        <Check className="h-3.5 w-3.5" /> Save
                      </button>
                    </div>
                  </div>
                );
              }

              return (
                <div
                  key={card.id}
                  className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 px-4 sm:px-5 py-4"
                >
                  <div className="grid flex-1 grid-cols-1 md:grid-cols-12 gap-2 md:gap-4 min-w-0">
                    <div className="md:col-span-5">
                      <p className="font-medium text-[var(--ink)] break-words">{card.term}</p>
                      <p className="mt-1 text-xs font-mono-num text-[var(--ink-muted)]">{stageLabel}</p>
                    </div>
                    <div className="md:col-span-7">
                      <p className="text-sm text-[var(--ink-muted)] leading-relaxed break-words">{card.definition}</p>
                      {(card.hint || (card.acceptedDefinitions && card.acceptedDefinitions.length > 0)) && (
                        <p className="mt-1 text-xs text-[var(--ink-muted)]/80">
                          {card.hint ? `Hint: ${card.hint}` : ''}
                          {card.hint && card.acceptedDefinitions?.length ? ' · ' : ''}
                          {card.acceptedDefinitions?.length ? `Also accepts: ${card.acceptedDefinitions.join('; ')}` : ''}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0 self-end sm:self-start">
                    <button
                      onClick={() => void updateCard(setId, card.id, { starred: !card.starred })}
                      aria-label={card.starred ? 'Unstar card' : 'Star card'}
                      className={`flex h-10 w-10 items-center justify-center rounded-xl transition-colors cursor-pointer ${
                        card.starred
                          ? 'text-[var(--warn)] bg-[var(--warn-soft)]'
                          : 'text-[var(--ink-muted)] hover:bg-[var(--surface-muted)]'
                      }`}
                    >
                      <Star className="h-4 w-4" fill={card.starred ? 'currentColor' : 'none'} />
                    </button>
                    <button
                      onClick={() => beginEdit(card)}
                      aria-label="Edit card"
                      className="flex h-10 w-10 items-center justify-center rounded-xl text-[var(--ink-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--ink)] cursor-pointer"
                    >
                      <Pencil className="h-4 w-4" />
                    </button>
                    <button
                      onClick={() => void deleteCard(setId, card.id)}
                      aria-label="Delete card"
                      className="flex h-10 w-10 items-center justify-center rounded-xl text-[var(--ink-muted)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)] cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Danger Zone actions */}
      <section className="flex flex-wrap items-center justify-between gap-4 border-t border-[var(--border)] pt-6">
        <button
          onClick={() => setConfirmResetProgress(true)}
          className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-[var(--border)] px-4 py-2 text-xs font-medium text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-muted)] cursor-pointer"
        >
          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          Restart progress
        </button>
        <button
          onClick={() => setConfirmDeleteSet(true)}
          className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-medium text-[var(--danger)] hover:bg-[var(--danger-soft)] cursor-pointer"
        >
          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
          Delete set
        </button>
      </section>

      <BulkImportModal
        open={showBulkModal}
        onClose={() => setShowBulkModal(false)}
        onImport={async (items) => {
          const added = await addCardsBulk(setId, items);
          setFeedback(`Added ${added} cards.`);
          setTimeout(() => setFeedback(null), 2600);
        }}
      />

      <ConfirmModal
        open={confirmResetProgress}
        title="Restart set progress?"
        description="Every card in this set will return to New and its review schedule will reset. Your cards themselves stay untouched."
        confirmLabel="Restart progress"
        destructive
        onCancel={() => setConfirmResetProgress(false)}
        onConfirm={() => {
          setConfirmResetProgress(false);
          void restartSetProgress(setId);
        }}
      />

      <ConfirmModal
        open={confirmDeleteSet}
        title="Delete this study set?"
        description="This permanently removes the set, all of its cards, and its study history."
        confirmLabel="Delete set"
        destructive
        onCancel={() => setConfirmDeleteSet(false)}
        onConfirm={() => {
          setConfirmDeleteSet(false);
          void deleteSet(setId).then(() => onBack());
        }}
      />
    </div>
  );
}
