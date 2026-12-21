import { useMemo, useRef, useState } from 'react';
import { Calendar, Cloud, Download, FileUp, Plus, Upload, ArrowRight, Sprout } from 'lucide-react';
import { useStudyStore } from '../hooks/useStudyStore';
import { computeDailyPlan } from '../lib/srs';
import { downloadBackupFile } from '../lib/storage';
import { getPlantStage } from '../lib/plant';
import { formatExamCountdown, StudySet } from '../types';
import { PlantVisual } from './PlantVisual';
import { PWAInstallButton } from './PWAInstallButton';

interface LibraryViewProps {
  onOpenSet: (setId: string) => void;
  onStartLearn: (setId: string) => void;
  onOpenGarden: () => void;
  onOpenCreateModal: () => void;
  onOpenDocImport: () => void;
}

export function LibraryView({
  onOpenSet,
  onStartLearn,
  onOpenGarden,
  onOpenCreateModal,
  onOpenDocImport,
}: LibraryViewProps) {
  const {
    user,
    sets,
    cardsBySet,
    progressBySet,
    plant,
    dailyStats,
    syncing,
    syncError,
    localPendingMigrationCount,
    loginWithGoogle,
    migrateLocalSetsToCloud,
    loadSampleStarterDecks,
    getSnapshot,
    importBackupJson,
  } = useStudyStore();

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyAuth, setBusyAuth] = useState(false);

  const totalDueToday = useMemo(() => {
    let sum = 0;
    for (const s of sets) {
      const cards = cardsBySet[s.id];
      if (!cards) {
        sum += Math.max(0, s.cardCount - s.masteredCount);
        continue;
      }
      const plan = computeDailyPlan(cards, progressBySet[s.id] ?? {}, s.examDate);
      sum += plan.dailyRecommended;
    }
    return sum;
  }, [sets, cardsBySet, progressBySet]);

  const upcomingExam = useMemo(() => {
    const withDate = sets
      .filter((s) => Boolean(s.examDate))
      .sort((a, b) => (a.examDate ?? '').localeCompare(b.examDate ?? ''));
    return withDate[0] ?? null;
  }, [sets]);

  const plantStage = getPlantStage(plant.xp);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const res = await importBackupJson(text, 'merge');
      setNotice(`Imported ${res.sets} set${res.sets === 1 ? '' : 's'} and ${res.cards} cards.`);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Could not import backup file.');
    } finally {
      e.target.value = '';
    }
  };

  const renderSetRow = (set: StudySet) => {
    const cards = cardsBySet[set.id];
    const progMap = progressBySet[set.id] ?? {};
    const masteredPct =
      set.cardCount > 0 ? Math.round((set.masteredCount / set.cardCount) * 100) : 0;
    const countdown = formatExamCountdown(set.examDate);
    const plan = cards ? computeDailyPlan(cards, progMap, set.examDate) : null;

    return (
      <article
        key={set.id}
        className="group flex flex-col justify-between rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 transition-colors hover:border-[var(--accent)]/50"
      >
        <div>
          <div className="flex items-start justify-between gap-3">
            <button
              onClick={() => onOpenSet(set.id)}
              className="text-left cursor-pointer"
            >
              <h3 className="font-display text-xl font-semibold tracking-tight text-[var(--ink)] group-hover:text-[var(--accent)] transition-colors">
                {set.title}
              </h3>
            </button>
            {countdown && (
              <span className="inline-flex items-center gap-1 font-mono-num text-xs text-[var(--ink-muted)] whitespace-nowrap shrink-0 pt-1">
                <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                {countdown}
              </span>
            )}
          </div>

          {set.description && (
            <p className="mt-1.5 text-sm text-[var(--ink-muted)] line-clamp-2 leading-relaxed">
              {set.description}
            </p>
          )}

          <div className="mt-4 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--ink-muted)] font-mono-num">
            <span>{set.cardCount} {set.cardCount === 1 ? 'card' : 'cards'}</span>
            <span aria-hidden="true">·</span>
            <span>{set.masteredCount} mastered</span>
            {plan && plan.dailyRecommended > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-[var(--accent)] font-medium">{plan.dailyRecommended} due today</span>
              </>
            )}
          </div>

          <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-[var(--surface-muted)]">
            <div
              className="h-full rounded-full bg-[var(--accent)] transition-[width] duration-300"
              style={{ width: `${masteredPct}%` }}
            />
          </div>
        </div>

        <div className="mt-5 flex items-center justify-between gap-3 pt-1">
          <button
            onClick={() => onOpenSet(set.id)}
            className="min-h-[40px] text-sm font-medium text-[var(--ink-muted)] hover:text-[var(--ink)] transition-colors cursor-pointer"
          >
            Manage cards
          </button>
          <button
            onClick={() => onStartLearn(set.id)}
            disabled={set.cardCount === 0}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[var(--accent)] px-4 py-2 text-sm font-medium text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Learn
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </article>
    );
  };

  return (
    <div className="mx-auto max-w-6xl px-4 sm:px-6 py-6 sm:py-10 space-y-8">
      {/* Top Overview Split: Focus summary + living study plant */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-8 flex flex-col justify-between">
          <div>
            <p className="text-sm text-[var(--ink-muted)]">
              {user ? `Signed in as ${user.displayName || user.email}` : 'Local browser mode — sign in to sync across devices'}
            </p>
            <h1 className="mt-2 font-display text-[clamp(2rem,4vw,3rem)] font-semibold leading-[1.1] tracking-tight text-[var(--ink)] [text-wrap:balance]">
              {sets.length === 0
                ? 'Build lasting recall, one session at a time.'
                : totalDueToday > 0
                  ? `${totalDueToday} cards ready for today’s plan.`
                  : 'All caught up for today.'}
            </h1>
            <p className="mt-3 max-w-xl text-[15px] leading-relaxed text-[var(--ink-muted)]">
              Study schedules reviews backward from your exam dates and adapts from recognition to written recall automatically.
            </p>
          </div>

          <div className="mt-6 flex flex-wrap items-center gap-3">
            {sets.length > 0 ? (
              <button
                onClick={() => onStartLearn(sets[0].id)}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[var(--accent)] px-5 py-2.5 text-sm font-medium text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] transition-colors cursor-pointer"
              >
                Start Learn session
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
            ) : (
              <button
                onClick={onOpenCreateModal}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[var(--accent)] px-5 py-2.5 text-sm font-medium text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] transition-colors cursor-pointer"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                Create your first set
              </button>
            )}

            {!user && (
              <button
                onClick={() => {
                  setBusyAuth(true);
                  void loginWithGoogle().catch(() => {}).finally(() => setBusyAuth(false));
                }}
                disabled={busyAuth}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-2.5 text-sm font-medium text-[var(--ink)] hover:bg-[var(--surface-muted)] transition-colors cursor-pointer"
              >
                <Cloud className="h-4 w-4" aria-hidden="true" />
                {busyAuth ? 'Connecting…' : 'Sign in with Google'}
              </button>
            )}

            <PWAInstallButton />
          </div>

          {/* Quiet inline stats row (no pills, no heavy boxes) */}
          <div className="mt-7 flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-[var(--border)] pt-4 text-sm text-[var(--ink-muted)]">
            <span className="font-mono-num">
              <strong className="font-semibold text-[var(--ink)]">{dailyStats.streak}</strong> day streak
            </span>
            <span className="font-mono-num">
              <strong className="font-semibold text-[var(--ink)]">{dailyStats.todayCount}</strong> reviewed today
            </span>
            <span className="font-mono-num">
              <strong className="font-semibold text-[var(--ink)]">{sets.length}</strong> {sets.length === 1 ? 'set' : 'sets'}
            </span>
            {upcomingExam?.examDate && (
              <span className="font-mono-num">
                Next exam: <strong className="font-semibold text-[var(--ink)]">{formatExamCountdown(upcomingExam.examDate)}</strong>
              </span>
            )}
          </div>
        </div>

        {/* Living Study Plant Companion */}
        <button
          onClick={onOpenGarden}
          className="lg:col-span-4 flex flex-col justify-between rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 text-left hover:border-[var(--accent)]/50 transition-colors cursor-pointer"
        >
          <div className="flex items-start justify-between gap-2 w-full">
            <div>
              <p className="text-xs font-medium text-[var(--ink-muted)]">Study plant</p>
              <h2 className="mt-0.5 font-display text-lg font-semibold text-[var(--ink)]">{plantStage.current.name}</h2>
            </div>
            <span className="font-mono-num text-xs text-[var(--ink-muted)]">{plant.xp} XP</span>
          </div>
          <div className="my-2 flex items-center justify-center w-full">
            <PlantVisual species={plant.species} xp={plant.xp} size="md" />
          </div>
          <div className="w-full">
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--surface-muted)]">
              <div
                className="h-full rounded-full bg-[var(--accent)] transition-[width] duration-300"
                style={{ width: `${Math.round(plantStage.progress * 100)}%` }}
              />
            </div>
            <p className="mt-2 text-xs text-[var(--ink-muted)]">
              {plantStage.next
                ? `${plantStage.next.minXp - plant.xp} XP to ${plantStage.next.name}`
                : 'Conservatory stage reached'}
            </p>
          </div>
        </button>
      </section>

      {/* Contextual banners */}
      {syncError && (
        <div className="rounded-xl border border-[var(--border)] bg-[var(--warn-soft)] px-4 py-3 text-sm text-[var(--warn)]">
          {syncError}
        </div>
      )}

      {user && localPendingMigrationCount > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border)] bg-[var(--accent-soft)] px-4 py-3 text-sm">
          <span className="text-[var(--ink)]">
            Found <strong>{localPendingMigrationCount}</strong> local {localPendingMigrationCount === 1 ? 'set' : 'sets'} created before sign-in.
          </span>
          <button
            onClick={() => {
              void migrateLocalSetsToCloud().then((n) =>
                setNotice(`Uploaded ${n} local set${n === 1 ? '' : 's'} to your Google account.`),
              );
            }}
            className="min-h-[38px] rounded-lg bg-[var(--accent)] px-3.5 py-1.5 text-xs font-medium text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] cursor-pointer"
          >
            Upload to cloud
          </button>
        </div>
      )}

      {notice && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-sm text-[var(--ink)]">
          <span>{notice}</span>
          <button
            onClick={() => setNotice(null)}
            className="text-xs font-medium text-[var(--ink-muted)] hover:text-[var(--ink)] cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Sets Section */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-2xl font-semibold tracking-tight text-[var(--ink)]">
            Your sets{syncing ? ' · syncing…' : ''}
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={onOpenDocImport}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[var(--accent)]/40 bg-[var(--accent-soft)] px-3.5 py-2 text-xs font-medium text-[var(--accent)] hover:opacity-90 transition-opacity cursor-pointer"
            >
              <FileUp className="h-3.5 w-3.5" aria-hidden="true" />
              From slides / docs
            </button>
            <button
              onClick={() => downloadBackupFile(getSnapshot())}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2 text-xs font-medium text-[var(--ink)] hover:bg-[var(--surface-muted)] transition-colors cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              Export backup
            </button>
            <button
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2 text-xs font-medium text-[var(--ink)] hover:bg-[var(--surface-muted)] transition-colors cursor-pointer"
            >
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              Import backup
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={(e) => {
                void handleFileChange(e);
              }}
            />
          </div>
        </div>

        {sets.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[var(--border)] bg-[var(--surface)] p-8 sm:p-12 text-center">
            <Sprout className="mx-auto h-8 w-8 text-[var(--accent)]" aria-hidden="true" />
            <h3 className="mt-3 font-display text-xl font-semibold text-[var(--ink)]">No study sets yet</h3>
            <p className="mx-auto mt-1.5 max-w-md text-sm text-[var(--ink-muted)] leading-relaxed">
              Create your own deck with an exam date and bulk paste your notes, or load two sample decks to try Learn mode right away.
            </p>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              <button
                onClick={onOpenCreateModal}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[var(--accent)] px-5 py-2.5 text-sm font-medium text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] transition-colors cursor-pointer"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                Create set
              </button>
              <button
                onClick={onOpenDocImport}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-2.5 text-sm font-medium text-[var(--ink)] hover:bg-[var(--surface-muted)] transition-colors cursor-pointer"
              >
                <FileUp className="h-4 w-4 text-[var(--accent)]" aria-hidden="true" />
                Upload slides / docs
              </button>
              <button
                onClick={() => {
                  void loadSampleStarterDecks();
                }}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-2.5 text-sm font-medium text-[var(--ink)] hover:bg-[var(--surface-muted)] transition-colors cursor-pointer"
              >
                Load sample sets
              </button>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {sets.map(renderSetRow)}
          </div>
        )}
      </section>
    </div>
  );
}
