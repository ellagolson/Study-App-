import { ArrowRight, RotateCcw } from 'lucide-react';
import { useStudyStore } from '../hooks/useStudyStore';
import { getPlantStage } from '../lib/plant';
import { PlantVisual } from './PlantVisual';
import { SessionResultSummary } from './LearnSessionView';

interface SessionSummaryViewProps {
  summary: SessionResultSummary;
  onContinue: () => void;
  onReviewMissed: () => void;
  onOpenSet: () => void;
  onOpenGarden: () => void;
}

export function SessionSummaryView({
  summary,
  onContinue,
  onReviewMissed,
  onOpenSet,
  onOpenGarden,
}: SessionSummaryViewProps) {
  const { plant } = useStudyStore();
  const stage = getPlantStage(plant.xp);
  const accuracy =
    summary.answeredCount > 0
      ? Math.round((summary.correctCount / summary.answeredCount) * 100)
      : 0;
  const mins = Math.floor(summary.durationSec / 60);
  const secs = summary.durationSec % 60;

  return (
    <div className="mx-auto max-w-3xl px-4 sm:px-6 py-8 sm:py-12 space-y-8">
      <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6 sm:p-8 flex flex-col sm:flex-row items-center gap-6">
        <PlantVisual species={plant.species} xp={plant.xp} size="md" watering />
        <div className="flex-1 text-center sm:text-left space-y-2">
          <p className="text-xs font-medium text-[var(--accent)]">
            Session complete · +{summary.xpEarned} XP watered
          </p>
          <h1 className="font-display text-3xl font-semibold tracking-tight text-[var(--ink)]">
            {summary.setTitle}
          </h1>
          <p className="text-sm text-[var(--ink-muted)] leading-relaxed">
            Your {stage.current.name.toLowerCase()} plant absorbed this session’s progress and synced across your devices.
          </p>
          <div className="pt-2">
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--surface-muted)]">
              <div
                className="h-full rounded-full bg-[var(--accent)] transition-[width] duration-300"
                style={{ width: `${Math.round(stage.progress * 100)}%` }}
              />
            </div>
            <p className="mt-1.5 font-mono-num text-xs text-[var(--ink-muted)]">
              {plant.xp} XP {stage.next ? `· ${stage.next.minXp - plant.xp} XP to ${stage.next.name}` : '· Fully flourishing'}
            </p>
          </div>
        </div>
      </div>

      {/* Metrics Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
          <p className="text-xs text-[var(--ink-muted)]">Answered</p>
          <p className="mt-1 font-mono-num text-2xl font-semibold text-[var(--ink)]">{summary.answeredCount}</p>
        </div>
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
          <p className="text-xs text-[var(--ink-muted)]">Accuracy</p>
          <p className="mt-1 font-mono-num text-2xl font-semibold text-[var(--accent)]">{accuracy}%</p>
        </div>
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
          <p className="text-xs text-[var(--ink-muted)]">Best streak</p>
          <p className="mt-1 font-mono-num text-2xl font-semibold text-[var(--ink)]">{summary.bestStreak}</p>
        </div>
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
          <p className="text-xs text-[var(--ink-muted)]">Time</p>
          <p className="mt-1 font-mono-num text-2xl font-semibold text-[var(--ink)]">
            {mins}:{String(secs).padStart(2, '0')}
          </p>
        </div>
      </div>

      {(summary.promotedToFamiliar > 0 || summary.promotedToMastered > 0) && (
        <p className="text-sm text-[var(--ink-muted)] text-center sm:text-left">
          Progress gained:{' '}
          <strong className="text-[var(--ink)]">{summary.promotedToFamiliar} moved to Familiar</strong>
          {summary.promotedToMastered > 0 && (
            <>
              {' '}·{' '}
              <strong className="text-[var(--accent)]">{summary.promotedToMastered} Mastered</strong>
            </>
          )}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <button
          onClick={onContinue}
          className="inline-flex min-h-[46px] items-center gap-2 rounded-xl bg-[var(--accent)] px-6 text-sm font-medium text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] cursor-pointer"
        >
          Keep learning
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </button>

        {summary.missedCardIds.length > 0 && (
          <button
            onClick={onReviewMissed}
            className="inline-flex min-h-[46px] items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-5 text-sm font-medium text-[var(--ink)] hover:bg-[var(--surface-muted)] cursor-pointer"
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            Review {summary.missedCardIds.length} missed
          </button>
        )}

        <button
          onClick={onOpenSet}
          className="min-h-[46px] rounded-xl border border-[var(--border)] px-4 text-sm font-medium text-[var(--ink-muted)] hover:text-[var(--ink)] cursor-pointer"
        >
          Back to set
        </button>

        <button
          onClick={onOpenGarden}
          className="min-h-[46px] px-3 text-sm font-medium text-[var(--accent)] hover:underline cursor-pointer"
        >
          Visit Garden
        </button>
      </div>
    </div>
  );
}
