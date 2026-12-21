import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, Calendar, RotateCcw, Volume2 } from 'lucide-react';
import { useStudyStore } from '../hooks/useStudyStore';
import { listVoices, speakText, isSpeechSupported, VoiceOption } from '../lib/audio';
import { getStrictnessSummary } from '../lib/grading';
import { computeDailyPlan } from '../lib/srs';
import {
  ALL_QUESTION_TYPES,
  AnswerWith,
  formatExamCountdown,
  GradingStrictness,
  LearnSessionConfig,
  QUESTION_TYPE_LABELS,
  QuestionType,
  RetypeMode,
  StudyGoal,
  TargetType,
} from '../types';
import { ConfirmModal } from './ConfirmModal';

interface LearnSetupViewProps {
  initialSetId?: string | null;
  onBack: () => void;
  onStartSession: (config: LearnSessionConfig) => void;
  onOpenSet: (setId: string) => void;
}

const GOAL_INFO: Array<{ id: StudyGoal; label: string; desc: string }> = [
  { id: 'learn', label: 'Learn it all', desc: 'Move every card from New through Familiar to Mastered' },
  { id: 'review', label: 'Quick review', desc: 'Prioritize cards due today and weak spots fast' },
  { id: 'cram', label: 'Cram', desc: 'Drill the entire set regardless of spacing schedule' },
];

export function LearnSetupView({
  initialSetId,
  onBack,
  onStartSession,
  onOpenSet,
}: LearnSetupViewProps) {
  const {
    sets,
    cardsBySet,
    progressBySet,
    preferences,
    ensureSetLoaded,
    updatePreferences,
    restartSetProgress,
  } = useStudyStore();

  const [selectedSetId, setSelectedSetId] = useState<string>(
    initialSetId && sets.some((s) => s.id === initialSetId) ? initialSetId : sets[0]?.id ?? '',
  );
  const [goal, setGoal] = useState<StudyGoal>('learn');
  const [targetType, setTargetType] = useState<TargetType>(preferences.defaultTargetType);
  const [targetValue, setTargetValue] = useState<number>(preferences.defaultTargetValue);
  const [enabledTypes, setEnabledTypes] = useState<QuestionType[]>(
    preferences.enabledTypes.length > 0 ? preferences.enabledTypes : [...ALL_QUESTION_TYPES],
  );
  const [answerWith, setAnswerWith] = useState<AnswerWith>(preferences.answerWith);
  const [starredOnly, setStarredOnly] = useState(false);
  const [shuffle, setShuffle] = useState(preferences.shuffle);
  const [audioEnabled, setAudioEnabled] = useState(preferences.audioEnabled);
  const [audioVoice, setAudioVoice] = useState(preferences.audioVoice ?? '');
  const [audioRate, setAudioRate] = useState(preferences.audioRate);
  const [strictness, setStrictness] = useState<GradingStrictness>(preferences.strictness);
  const [retypeEnabled, setRetypeEnabled] = useState(preferences.retypeEnabled);
  const [retypeCount, setRetypeCount] = useState<1 | 2 | 3>(preferences.retypeCount);
  const [retypeMode, setRetypeMode] = useState<RetypeMode>(preferences.retypeMode);
  const [voices, setVoices] = useState<VoiceOption[]>([]);
  const [confirmRestart, setConfirmRestart] = useState(false);

  useEffect(() => {
    if (!selectedSetId && sets.length > 0) {
      setSelectedSetId(sets[0].id);
    }
  }, [sets, selectedSetId]);

  useEffect(() => {
    if (selectedSetId) {
      void ensureSetLoaded(selectedSetId);
    }
  }, [selectedSetId, ensureSetLoaded]);

  useEffect(() => {
    if (!isSpeechSupported()) return;
    const load = () => setVoices(listVoices());
    load();
    window.speechSynthesis.addEventListener?.('voiceschanged', load);
    return () => {
      window.speechSynthesis.removeEventListener?.('voiceschanged', load);
    };
  }, []);

  const currentSet = sets.find((s) => s.id === selectedSetId);
  const cards = cardsBySet[selectedSetId] ?? [];
  const progMap = progressBySet[selectedSetId] ?? {};
  const starredCount = useMemo(() => cards.filter((c) => c.starred).length, [cards]);

  const plan = useMemo(
    () => computeDailyPlan(cards, progMap, currentSet?.examDate),
    [cards, progMap, currentSet?.examDate],
  );

  const toggleQuestionType = (qt: QuestionType) => {
    setEnabledTypes((prev) => {
      if (prev.includes(qt)) {
        if (prev.length === 1) return prev; // Keep at least one enabled
        return prev.filter((item) => item !== qt);
      }
      return [...prev, qt];
    });
  };

  const maxForecast = Math.max(1, ...plan.forecast.map((f) => f.count));
  const eligibleCount = starredOnly ? starredCount : cards.length;
  const countdown = formatExamCountdown(currentSet?.examDate);

  const handleBegin = () => {
    if (!selectedSetId || eligibleCount === 0) return;
    void updatePreferences({
      answerWith,
      strictness,
      audioEnabled,
      audioVoice,
      audioRate,
      retypeEnabled,
      retypeCount,
      retypeMode,
      shuffle,
      enabledTypes,
      defaultTargetType: targetType,
      defaultTargetValue: targetValue,
    });
    onStartSession({
      setId: selectedSetId,
      goal,
      targetType,
      targetValue: Math.max(1, targetValue),
      enabledTypes,
      answerWith,
      starredOnly,
      shuffle,
      audioEnabled,
      audioVoice,
      audioRate,
      strictness,
      retypeEnabled,
      retypeCount,
      retypeMode,
    });
  };

  if (sets.length === 0) {
    return (
      <div className="mx-auto max-w-3xl px-4 sm:px-6 py-12 text-center">
        <h1 className="font-display text-3xl font-semibold text-[var(--ink)]">Start learning</h1>
        <p className="mt-2 text-sm text-[var(--ink-muted)]">
          Create a study set first so Learn mode has cards to adapt around.
        </p>
        <button
          onClick={onBack}
          className="mt-6 min-h-[44px] rounded-xl bg-[var(--accent)] px-5 py-2.5 text-sm font-medium text-[var(--accent-ink)] cursor-pointer"
        >
          Go to library
        </button>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl px-4 sm:px-6 py-6 sm:py-8 space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          onClick={onBack}
          className="inline-flex min-h-[40px] items-center gap-1.5 text-sm font-medium text-[var(--ink-muted)] hover:text-[var(--ink)] cursor-pointer"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back
        </button>
        {currentSet && (
          <button
            onClick={() => onOpenSet(currentSet.id)}
            className="min-h-[40px] text-sm font-medium text-[var(--accent)] hover:underline cursor-pointer"
          >
            Edit cards in this set
          </button>
        )}
      </div>

      <header className="space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight text-[var(--ink)]">
              Learn setup
            </h1>
            <p className="mt-1 text-sm text-[var(--ink-muted)]">
              Choose your goal, question mix, grading strictness, and retype practice.
            </p>
          </div>
          {sets.length > 1 && (
            <select
              aria-label="Choose study set"
              value={selectedSetId}
              onChange={(e) => {
                setSelectedSetId(e.target.value);
                setStarredOnly(false);
              }}
              className="min-h-[44px] rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 text-sm font-medium text-[var(--ink)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
            >
              {sets.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title} ({s.cardCount})
                </option>
              ))}
            </select>
          )}
        </div>
      </header>

      {/* Backward-Scheduled Daily Plan */}
      <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="font-display text-xl font-semibold text-[var(--ink)]">
              {currentSet?.title}
            </h2>
            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-mono-num text-[var(--ink-muted)]">
              <span>{cards.length} cards</span>
              <span aria-hidden="true">·</span>
              <span>{plan.newToday} new today</span>
              <span aria-hidden="true">·</span>
              <span>{plan.reviewToday} review due</span>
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
          </div>
          <div className="text-right font-mono-num">
            <span className="text-2xl font-semibold text-[var(--ink)]">{plan.dailyRecommended}</span>
            <p className="text-xs text-[var(--ink-muted)]">planned today</p>
          </div>
        </div>

        {/* 7-day backward-scheduled forecast bars */}
        <div className="grid grid-cols-7 gap-2 items-end h-20 pt-2">
          {plan.forecast.map((day, idx) => {
            const pct = Math.max(8, Math.round((day.count / maxForecast) * 100));
            return (
              <div key={idx} className="flex flex-col items-center gap-1.5 h-full justify-end">
                <span className="font-mono-num text-[11px] text-[var(--ink-muted)]">{day.count}</span>
                <div
                  className={`w-full max-w-[36px] rounded-t-md transition-all ${
                    day.isExamDay
                      ? 'bg-[var(--warn)]'
                      : idx === 0
                        ? 'bg-[var(--accent)]'
                        : 'bg-[var(--border)]'
                  }`}
                  style={{ height: `${day.count === 0 ? 6 : pct}%` }}
                />
                <span className={`text-[11px] ${idx === 0 || day.isExamDay ? 'font-medium text-[var(--ink)]' : 'text-[var(--ink-muted)]'}`}>
                  {day.isExamDay ? 'Exam' : day.label}
                </span>
              </div>
            );
          })}
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Column: Goal, Target, Question Types */}
        <div className="lg:col-span-7 space-y-6">
          {/* Session Goal */}
          <section className="space-y-3">
            <h3 className="text-sm font-semibold text-[var(--ink)]">Session goal</h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {GOAL_INFO.map((item) => {
                const active = goal === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setGoal(item.id)}
                    className={`rounded-2xl border p-4 text-left transition-colors cursor-pointer ${
                      active
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                        : 'border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-muted)]'
                    }`}
                  >
                    <p className="font-medium text-sm text-[var(--ink)]">{item.label}</p>
                    <p className="mt-1 text-xs text-[var(--ink-muted)] leading-relaxed">{item.desc}</p>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Daily Target */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[var(--ink)]">Session target</h3>
              <div className="inline-flex rounded-lg bg-[var(--surface-muted)] p-0.5">
                {(['cards', 'minutes'] as TargetType[]).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => {
                      setTargetType(t);
                      setTargetValue(t === 'cards' ? 20 : 10);
                    }}
                    className={`min-h-[34px] rounded-md px-3 text-xs font-medium capitalize transition-colors cursor-pointer ${
                      targetType === t
                        ? 'bg-[var(--surface)] text-[var(--ink)] shadow-sm'
                        : 'text-[var(--ink-muted)]'
                    }`}
                  >
                    {t}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {(targetType === 'cards' ? [10, 20, 30, 50] : [5, 10, 15, 25]).map((val) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setTargetValue(val)}
                  className={`min-h-[42px] rounded-xl border px-4 font-mono-num text-sm font-medium transition-colors cursor-pointer ${
                    targetValue === val
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                      : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--surface-muted)]'
                  }`}
                >
                  {val} {targetType === 'cards' ? 'cards' : 'min'}
                </button>
              ))}
              <input
                type="number"
                min={1}
                max={300}
                aria-label={`Custom ${targetType} target`}
                value={targetValue}
                onChange={(e) => setTargetValue(Math.max(1, Math.min(300, Number(e.target.value) || 1)))}
                className="min-h-[42px] w-24 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 font-mono-num text-sm text-[var(--ink)]"
              />
            </div>
          </section>

          {/* Question Types */}
          <section className="space-y-3">
            <h3 className="text-sm font-semibold text-[var(--ink)]">Question types</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {ALL_QUESTION_TYPES.map((qt) => {
                const active = enabledTypes.includes(qt);
                return (
                  <button
                    key={qt}
                    type="button"
                    onClick={() => toggleQuestionType(qt)}
                    aria-pressed={active}
                    className={`flex items-start justify-between gap-3 rounded-xl border p-3.5 text-left transition-colors cursor-pointer ${
                      active
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                        : 'border-[var(--border)] bg-[var(--surface)] opacity-70 hover:opacity-100'
                    }`}
                  >
                    <div>
                      <p className="text-sm font-medium text-[var(--ink)]">{QUESTION_TYPE_LABELS[qt].label}</p>
                      <p className="mt-0.5 text-xs text-[var(--ink-muted)]">{QUESTION_TYPE_LABELS[qt].desc}</p>
                    </div>
                    <span
                      className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border text-[11px] font-bold ${
                        active
                          ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-ink)]'
                          : 'border-[var(--border)] bg-transparent'
                      }`}
                    >
                      {active ? '✓' : ''}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        </div>

        {/* Right Column: Retype, Grading, Audio, Misc Options */}
        <div className="lg:col-span-5 space-y-6">
          {/* Retype-on-Miss */}
          <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-[var(--ink)]">Retype on miss</h3>
                <p className="mt-0.5 text-xs text-[var(--ink-muted)] leading-relaxed">
                  Type the right answer after any miss before continuing. Practice only — the card still returns later.
                </p>
              </div>
              <input
                type="checkbox"
                aria-label="Enable retype on miss"
                checked={retypeEnabled}
                onChange={(e) => setRetypeEnabled(e.target.checked)}
                className="mt-1 h-5 w-5 accent-[var(--accent)] cursor-pointer shrink-0"
              />
            </div>

            {retypeEnabled && (
              <div className="space-y-3 border-t border-[var(--border)] pt-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-[var(--ink-muted)]">Repetitions</span>
                  <div className="inline-flex rounded-lg bg-[var(--surface-muted)] p-0.5">
                    {([1, 2, 3] as const).map((n) => (
                      <button
                        key={n}
                        type="button"
                        onClick={() => setRetypeCount(n)}
                        className={`min-h-[34px] min-w-[40px] rounded-md px-2.5 font-mono-num text-xs font-medium cursor-pointer ${
                          retypeCount === n
                            ? 'bg-[var(--surface)] text-[var(--ink)] shadow-sm'
                            : 'text-[var(--ink-muted)]'
                        }`}
                      >
                        {n}×
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  {(
                    [
                      { id: 'copy', label: 'Copy while visible' },
                      { id: 'memory', label: 'Type from memory' },
                    ] as const
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setRetypeMode(m.id)}
                      className={`min-h-[40px] rounded-xl border px-3 text-xs font-medium transition-colors cursor-pointer ${
                        retypeMode === m.id
                          ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                          : 'border-[var(--border)] text-[var(--ink-muted)]'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </section>

          {/* Answer With & Grading Strictness */}
          <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 space-y-4">
            <div>
              <span className="block text-xs font-medium text-[var(--ink-muted)] mb-2">Answer with</span>
              <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-[var(--surface-muted)] p-1">
                {(['definition', 'term', 'both'] as AnswerWith[]).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setAnswerWith(mode)}
                    className={`min-h-[38px] rounded-lg text-xs font-medium capitalize transition-colors cursor-pointer ${
                      answerWith === mode
                        ? 'bg-[var(--surface)] text-[var(--ink)] shadow-sm'
                        : 'text-[var(--ink-muted)]'
                    }`}
                  >
                    {mode}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <span className="block text-xs font-medium text-[var(--ink-muted)] mb-2">Grading strictness</span>
              <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-[var(--surface-muted)] p-1">
                {(['relaxed', 'moderate', 'strict'] as GradingStrictness[]).map((level) => (
                  <button
                    key={level}
                    type="button"
                    onClick={() => setStrictness(level)}
                    className={`min-h-[38px] rounded-lg text-xs font-medium capitalize transition-colors cursor-pointer ${
                      strictness === level
                        ? 'bg-[var(--surface)] text-[var(--ink)] shadow-sm'
                        : 'text-[var(--ink-muted)]'
                    }`}
                  >
                    {level}
                  </button>
                ))}
              </div>
              <p className="mt-2 text-xs text-[var(--ink-muted)] leading-relaxed">
                {getStrictnessSummary(strictness)}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-4 border-t border-[var(--border)] pt-3">
              <label className="inline-flex min-h-[36px] items-center gap-2 text-xs font-medium text-[var(--ink)] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={starredOnly}
                  disabled={starredCount === 0}
                  onChange={(e) => setStarredOnly(e.target.checked)}
                  className="h-4 w-4 accent-[var(--accent)]"
                />
                Starred only ({starredCount})
              </label>
              <label className="inline-flex min-h-[36px] items-center gap-2 text-xs font-medium text-[var(--ink)] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={shuffle}
                  onChange={(e) => setShuffle(e.target.checked)}
                  className="h-4 w-4 accent-[var(--accent)]"
                />
                Shuffle order
              </label>
            </div>
          </section>

          {/* Audio Controls */}
          <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Volume2 className="h-4 w-4 text-[var(--ink-muted)]" aria-hidden="true" />
                <h3 className="text-sm font-semibold text-[var(--ink)]">Audio & voice</h3>
              </div>
              <input
                type="checkbox"
                aria-label="Enable audio"
                checked={audioEnabled}
                onChange={(e) => setAudioEnabled(e.target.checked)}
                className="h-5 w-5 accent-[var(--accent)] cursor-pointer"
              />
            </div>

            {audioEnabled && (
              <div className="space-y-3 pt-1">
                {voices.length > 0 && (
                  <select
                    aria-label="Select voice"
                    value={audioVoice}
                    onChange={(e) => setAudioVoice(e.target.value)}
                    className="min-h-[40px] w-full rounded-xl border border-[var(--border)] bg-[var(--canvas)] px-3 text-xs text-[var(--ink)]"
                  >
                    <option value="">System default voice</option>
                    {voices.map((v) => (
                      <option key={`${v.name}_${v.lang}`} value={v.name}>
                        {v.name} ({v.lang})
                      </option>
                    ))}
                  </select>
                )}

                <div className="flex items-center gap-3">
                  <label htmlFor="audio-rate" className="text-xs text-[var(--ink-muted)] whitespace-nowrap">
                    Speed <span className="font-mono-num text-[var(--ink)]">{audioRate.toFixed(1)}×</span>
                  </label>
                  <input
                    id="audio-rate"
                    type="range"
                    min={0.6}
                    max={1.6}
                    step={0.1}
                    value={audioRate}
                    onChange={(e) => setAudioRate(Number(e.target.value))}
                    className="flex-1 accent-[var(--accent)]"
                  />
                  <button
                    type="button"
                    onClick={() => speakText('Ready to study.', { voiceName: audioVoice, rate: audioRate })}
                    className="min-h-[34px] rounded-lg border border-[var(--border)] px-3 text-xs font-medium text-[var(--ink)] hover:bg-[var(--surface-muted)] cursor-pointer"
                  >
                    Test
                  </button>
                </div>
              </div>
            )}
          </section>
        </div>
      </div>

      {/* Primary Action Footer */}
      <div className="flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-4 border-t border-[var(--border)] pt-6 pb-4">
        <button
          type="button"
          onClick={() => setConfirmRestart(true)}
          className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-[var(--border)] px-4 text-xs font-medium text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-muted)] cursor-pointer"
        >
          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          Restart progress for set
        </button>

        <button
          type="button"
          onClick={handleBegin}
          disabled={eligibleCount === 0}
          className="inline-flex min-h-[50px] items-center justify-center gap-2 rounded-xl bg-[var(--accent)] px-8 py-3 text-base font-medium text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
        >
          Begin session
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <ConfirmModal
        open={confirmRestart}
        title="Restart progress for this set?"
        description="All cards will return to New and spaced repetition intervals will reset."
        confirmLabel="Restart progress"
        destructive
        onCancel={() => setConfirmRestart(false)}
        onConfirm={() => {
          setConfirmRestart(false);
          if (selectedSetId) {
            void restartSetProgress(selectedSetId);
          }
        }}
      />
    </div>
  );
}
