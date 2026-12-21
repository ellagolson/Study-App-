import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Eye,
  EyeOff,
  Flame,
  RotateCcw,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useStudyStore } from '../hooks/useStudyStore';
import { speakText, stopSpeaking } from '../lib/audio';
import { DiffToken, gradeAnswer, GradeResult } from '../lib/grading';
import {
  applyAnswerToProgress,
  buildSessionQueue,
  createInitialProgress,
  GeneratedQuestion,
  generateQuestion,
  pickAdaptiveQuestionType,
} from '../lib/srs';
import {
  CardProgress,
  createId,
  LearnSessionConfig,
  MasteryStage,
  QUESTION_TYPE_LABELS,
  RECALL_TYPES,
  StudyCard,
} from '../types';

export interface SessionResultSummary {
  setId: string;
  setTitle: string;
  goal: LearnSessionConfig['goal'];
  answeredCount: number;
  correctCount: number;
  bestStreak: number;
  durationSec: number;
  xpEarned: number;
  promotedToFamiliar: number;
  promotedToMastered: number;
  missedCardIds: string[];
  config: LearnSessionConfig;
}

interface LearnSessionViewProps {
  config: LearnSessionConfig;
  onlyCardIds?: string[];
  onExit: () => void;
  onComplete: (summary: SessionResultSummary) => void;
}

interface QueueEntry {
  card: StudyCard;
  isRetry: boolean;
}

interface RetypeTask {
  targets: string[];
  targetIdx: number;
  rep: number; // 1..retypeCount
  totalReps: number;
  peeking: boolean;
  input: string;
  feedback: GradeResult | null;
}

function stageText(stage: MasteryStage): string {
  switch (stage) {
    case 'new':
      return 'New';
    case 'learning':
      return 'Learning';
    case 'familiar':
      return 'Familiar';
    case 'mastered':
      return 'Mastered';
  }
}

function renderDiff(tokens: DiffToken[]) {
  return (
    <span className="font-mono-num text-sm leading-relaxed break-words">
      {tokens.map((t, i) => {
        if (t.kind === 'match') {
          return (
            <span key={i} className="text-[var(--ink)]">
              {t.text}
            </span>
          );
        }
        if (t.kind === 'extra') {
          return (
            <span key={i} className="bg-[var(--danger-soft)] text-[var(--danger)] line-through px-0.5 rounded">
              {t.text}
            </span>
          );
        }
        return (
          <span key={i} className="bg-[var(--accent-soft)] text-[var(--accent)] font-semibold px-0.5 rounded">
            {t.text}
          </span>
        );
      })}
    </span>
  );
}

export function LearnSessionView({
  config,
  onlyCardIds,
  onExit,
  onComplete,
}: LearnSessionViewProps) {
  const {
    user,
    sets,
    cardsBySet,
    progressBySet,
    saveCardProgress,
    completeSession,
  } = useStudyStore();

  const set = sets.find((s) => s.id === config.setId);
  const allCards = useMemo(() => cardsBySet[config.setId] ?? [], [cardsBySet, config.setId]);
  const hasRecallEnabled = useMemo(
    () => config.enabledTypes.some((t) => RECALL_TYPES.includes(t)),
    [config.enabledTypes],
  );

  const sessionIdRef = useRef<string>(createId('sess'));
  const startMsRef = useRef<number>(Date.now());
  const localProgressRef = useRef<Record<string, CardProgress>>({
    ...(progressBySet[config.setId] ?? {}),
  });

  const [audioOn, setAudioOn] = useState(config.audioEnabled);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [queue, setQueue] = useState<QueueEntry[]>(() => {
    const basePool = onlyCardIds && onlyCardIds.length > 0
      ? allCards.filter((c) => onlyCardIds.includes(c.id))
      : buildSessionQueue(allCards, progressBySet[config.setId] ?? {}, config);
    return basePool.map((card) => ({ card, isRetry: false }));
  });

  const [currentQuestion, setCurrentQuestion] = useState<GeneratedQuestion | null>(null);
  const [answeredCount, setAnsweredCount] = useState(0);
  const [correctCount, setCorrectCount] = useState(0);
  const [streak, setStreak] = useState(0);
  const [bestStreak, setBestStreak] = useState(0);
  const [promotedFamiliar, setPromotedFamiliar] = useState(0);
  const [promotedMastered, setPromotedMastered] = useState(0);
  const [missedIdsSet, setMissedIdsSet] = useState<Set<string>>(() => new Set());
  const [stageChangeBanner, setStageChangeBanner] = useState<string | null>(null);

  // Per-question UI states
  const [flipped, setFlipped] = useState(false);
  const [selectedSingle, setSelectedSingle] = useState<string | null>(null);
  const [selectedMulti, setSelectedMulti] = useState<string[]>([]);
  const [typedInput, setTypedInput] = useState('');
  const [showHint, setShowHint] = useState(false);
  const [feedback, setFeedback] = useState<{
    correct: boolean;
    dontKnow?: boolean;
    grade?: GradeResult;
    message?: string;
    overridden?: boolean;
    prevProgress?: CardProgress;
  } | null>(null);
  const [retypeTask, setRetypeTask] = useState<RetypeTask | null>(null);
  const finishingRef = useRef(false);
  const typedInputRef = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null);
  const retypeInputRef = useRef<HTMLInputElement | null>(null);

  // Session clock timer
  useEffect(() => {
    const id = window.setInterval(() => {
      setElapsedSec(Math.floor((Date.now() - startMsRef.current) / 1000));
    }, 1000);
    return () => {
      window.clearInterval(id);
      stopSpeaking();
    };
  }, []);

  const buildNextQuestion = useCallback(
    (entry: QueueEntry | undefined) => {
      if (!entry) {
        setCurrentQuestion(null);
        return;
      }
      const prog = localProgressRef.current[entry.card.id];
      const qType = pickAdaptiveQuestionType(
        entry.card,
        prog,
        config.enabledTypes,
        allCards.length,
      );
      const q = generateQuestion(entry.card, allCards, qType, config.answerWith, entry.isRetry);
      setCurrentQuestion(q);
      setFlipped(false);
      setSelectedSingle(null);
      setSelectedMulti([]);
      setTypedInput('');
      setShowHint(false);
      setFeedback(null);
      setRetypeTask(null);
      setStageChangeBanner(null);

      // Auto-speak spelling questions (and prompt on audio-enabled recall)
      if (audioOn && q.type === 'spelling') {
        setTimeout(() => {
          speakText(q.answerText, { voiceName: config.audioVoice, rate: config.audioRate });
        }, 120);
      }
    },
    [allCards, audioOn, config.answerWith, config.audioRate, config.audioVoice, config.enabledTypes],
  );

  // Initialize first question
  useEffect(() => {
    if (!currentQuestion && queue.length > 0 && answeredCount === 0 && !feedback) {
      buildNextQuestion(queue[0]);
    }
  }, [currentQuestion, queue, answeredCount, feedback, buildNextQuestion]);

  // Autofocus input for typed or retype steps
  useEffect(() => {
    if (retypeTask) {
      setTimeout(() => retypeInputRef.current?.focus(), 60);
    } else if (
      currentQuestion &&
      (currentQuestion.type === 'written' || currentQuestion.type === 'spelling') &&
      !feedback
    ) {
      setTimeout(() => typedInputRef.current?.focus(), 60);
    }
  }, [currentQuestion, retypeTask, feedback]);

  const finishSessionNow = useCallback(async () => {
    if (finishingRef.current) return;
    finishingRef.current = true;
    stopSpeaking();
    const durationSec = Math.max(1, Math.floor((Date.now() - startMsRef.current) / 1000));
    const res = await completeSession({
      setId: config.setId,
      goal: config.goal,
      answeredCount,
      correctCount,
      bestStreak,
      durationSec,
    });
    onComplete({
      setId: config.setId,
      setTitle: set?.title ?? 'Study set',
      goal: config.goal,
      answeredCount,
      correctCount,
      bestStreak,
      durationSec,
      xpEarned: res.xpEarned,
      promotedToFamiliar: promotedFamiliar,
      promotedToMastered: promotedMastered,
      missedCardIds: Array.from(missedIdsSet),
      config,
    });
  }, [
    answeredCount,
    bestStreak,
    completeSession,
    config,
    correctCount,
    missedIdsSet,
    onComplete,
    promotedFamiliar,
    promotedMastered,
    set?.title,
  ]);

  const recordOutcome = useCallback(
    (
      q: GeneratedQuestion,
      correct: boolean,
      opts?: { grade?: GradeResult; dontKnow?: boolean; quality?: 1 | 2 | 3 | 4; message?: string },
    ) => {
      const prev =
        localProgressRef.current[q.card.id] ??
        createInitialProgress(q.card.id, config.setId, user?.uid ?? 'local');
      const next = applyAnswerToProgress(prev, {
        correct,
        qType: q.type,
        sessionId: sessionIdRef.current,
        examDate: set?.examDate,
        quality: opts?.quality,
        hasRecallEnabled,
      });

      localProgressRef.current[q.card.id] = next;
      void saveCardProgress(next);

      if (prev.stage !== next.stage) {
        if (next.stage === 'familiar') setPromotedFamiliar((v) => v + 1);
        if (next.stage === 'mastered') setPromotedMastered((v) => v + 1);
        setStageChangeBanner(`${stageText(prev.stage)} → ${stageText(next.stage)}`);
      } else {
        setStageChangeBanner(null);
      }

      setAnsweredCount((v) => v + 1);

      if (correct) {
        setCorrectCount((v) => v + 1);
        setStreak((s) => {
          const ns = s + 1;
          setBestStreak((b) => Math.max(b, ns));
          return ns;
        });
      } else {
        setStreak(0);
        setMissedIdsSet((prevSet) => {
          const copy = new Set(prevSet);
          copy.add(q.card.id);
          return copy;
        });
        // Re-queue missed card 2 to 4 questions later!
        setQueue((prevQueue) => {
          const rest = prevQueue.slice(1);
          const insertAt = Math.min(rest.length, 2 + Math.floor(Math.random() * 2));
          const updated = [...rest];
          updated.splice(insertAt, 0, { card: q.card, isRetry: true });
          return [prevQueue[0], ...updated];
        });
      }

      setFeedback({
        correct,
        dontKnow: opts?.dontKnow,
        grade: opts?.grade,
        message: opts?.message,
        prevProgress: prev,
      });

      if (audioOn && q.type !== 'spelling') {
        speakText(q.answerText, { voiceName: config.audioVoice, rate: config.audioRate });
      }
    },
    [
      audioOn,
      config.audioRate,
      config.audioVoice,
      config.setId,
      hasRecallEnabled,
      saveCardProgress,
      set?.examDate,
      user?.uid,
    ],
  );

  const handleOverrideCorrect = () => {
    if (!currentQuestion || !feedback || feedback.correct || feedback.overridden) return;
    const prev = feedback.prevProgress ?? createInitialProgress(currentQuestion.card.id, config.setId, user?.uid ?? 'local');
    const restored = applyAnswerToProgress(prev, {
      correct: true,
      qType: currentQuestion.type,
      sessionId: sessionIdRef.current,
      examDate: set?.examDate,
      quality: 3,
      hasRecallEnabled,
    });
    localProgressRef.current[currentQuestion.card.id] = restored;
    void saveCardProgress(restored);

    setCorrectCount((v) => v + 1);
    setStreak((s) => {
      const ns = s + 1;
      setBestStreak((b) => Math.max(b, ns));
      return ns;
    });
    setMissedIdsSet((prevSet) => {
      const copy = new Set(prevSet);
      copy.delete(currentQuestion.card.id);
      return copy;
    });
    // Remove the retry copy we just added
    setQueue((prevQueue) => {
      const idx = prevQueue.findIndex((item, i) => i > 0 && item.isRetry && item.card.id === currentQuestion.card.id);
      if (idx === -1) return prevQueue;
      return prevQueue.filter((_, i) => i !== idx);
    });
    setRetypeTask(null);
    setFeedback({
      ...feedback,
      correct: true,
      overridden: true,
      message: 'Marked correct — progress and streak updated.',
    });
  };

  const advanceToNextCard = useCallback(() => {
    const nextAnswered = answeredCount;
    const hitCardTarget = config.targetType === 'cards' && nextAnswered >= config.targetValue;
    const hitTimeTarget = config.targetType === 'minutes' && elapsedSec >= config.targetValue * 60;

    if (hitCardTarget || hitTimeTarget) {
      void finishSessionNow();
      return;
    }

    const remaining = queue.slice(1);
    if (remaining.length === 0) {
      // If cramming and under target, refill shuffled queue so user hits their full target
      if (config.goal === 'cram' && config.targetType === 'cards' && nextAnswered < config.targetValue) {
        const refill = buildSessionQueue(allCards, localProgressRef.current, config).map((card) => ({
          card,
          isRetry: false,
        }));
        setQueue(refill);
        buildNextQuestion(refill[0]);
        return;
      }
      void finishSessionNow();
      return;
    }

    setQueue(remaining);
    buildNextQuestion(remaining[0]);
  }, [allCards, answeredCount, buildNextQuestion, config, elapsedSec, finishSessionNow, queue]);

  const handleContinueOrStartRetype = () => {
    if (!currentQuestion || !feedback) return;
    if (!feedback.correct && !feedback.overridden && config.retypeEnabled && !retypeTask) {
      const targets =
        currentQuestion.type === 'select_all' && currentQuestion.correctAnswers && currentQuestion.correctAnswers.length > 0
          ? currentQuestion.correctAnswers
          : [currentQuestion.answerText];
      setRetypeTask({
        targets,
        targetIdx: 0,
        rep: 1,
        totalReps: config.retypeCount,
        peeking: config.retypeMode === 'copy',
        input: '',
        feedback: null,
      });
      return;
    }
    advanceToNextCard();
  };

  // Handle Retype Submission (practice only — never updates mastery or progress)
  const submitRetype = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!retypeTask || !currentQuestion) return;
    const target = retypeTask.targets[retypeTask.targetIdx];
    const extras =
      currentQuestion.type === 'select_all'
        ? undefined
        : currentQuestion.acceptedExtras;
    const res = gradeAnswer(retypeTask.input, target, extras, config.strictness);

    if (!res.correct) {
      setRetypeTask({ ...retypeTask, feedback: res });
      return;
    }

    // Move to next answer in Select All, or next repetition, or advance
    if (retypeTask.targetIdx < retypeTask.targets.length - 1) {
      setRetypeTask({
        ...retypeTask,
        targetIdx: retypeTask.targetIdx + 1,
        input: '',
        feedback: null,
        peeking: config.retypeMode === 'copy',
      });
    } else if (retypeTask.rep < retypeTask.totalReps) {
      setRetypeTask({
        ...retypeTask,
        targetIdx: 0,
        rep: retypeTask.rep + 1,
        input: '',
        feedback: null,
        peeking: config.retypeMode === 'copy',
      });
    } else {
      // Finished retype practice — card still comes back later!
      setRetypeTask(null);
      advanceToNextCard();
    }
  };

  const handleSubmitTyped = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!currentQuestion || feedback) return;
    const grade = gradeAnswer(
      typedInput,
      currentQuestion.answerText,
      currentQuestion.acceptedExtras,
      config.strictness,
    );
    recordOutcome(currentQuestion, grade.correct, { grade, message: grade.note });
  };

  const handleSubmitMultipleChoice = (option: string) => {
    if (!currentQuestion || feedback) return;
    setSelectedSingle(option);
    const correct = option.trim().toLowerCase() === currentQuestion.answerText.trim().toLowerCase();
    recordOutcome(currentQuestion, correct);
  };

  const handleSubmitSelectAll = () => {
    if (!currentQuestion || feedback || !currentQuestion.multiOptions) return;
    const correctTexts = currentQuestion.multiOptions
      .filter((o) => o.isCorrect)
      .map((o) => o.text);
    const exactMatch =
      selectedMulti.length === correctTexts.length &&
      correctTexts.every((c) => selectedMulti.includes(c));
    recordOutcome(currentQuestion, exactMatch, {
      message: exactMatch
        ? 'Every matching answer selected.'
        : 'Some correct options were missed or extra ones were selected.',
    });
  };

  const handleSubmitTrueFalse = (choice: boolean) => {
    if (!currentQuestion || feedback) return;
    const correct = choice === currentQuestion.tfIsTrue;
    recordOutcome(currentQuestion, correct);
  };

  const handleDontKnow = () => {
    if (!currentQuestion || feedback) return;
    recordOutcome(currentQuestion, false, {
      dontKnow: true,
      message: 'No problem — we’ll bring this card back shortly.',
    });
  };

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA');

      if (!currentQuestion || retypeTask) return;

      if (feedback && e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        handleContinueOrStartRetype();
        return;
      }

      if (inInput) return;

      if (e.key.toLowerCase() === 'r' && audioOn) {
        speakText(currentQuestion.type === 'spelling' ? currentQuestion.answerText : currentQuestion.promptText, {
          voiceName: config.audioVoice,
          rate: config.audioRate,
        });
      } else if (e.key.toLowerCase() === 'd' && !feedback) {
        handleDontKnow();
      } else if (currentQuestion.type === 'flashcard' && !feedback && e.code === 'Space') {
        e.preventDefault();
        setFlipped((v) => !v);
      } else if (currentQuestion.type === 'multiple_choice' && !feedback && currentQuestion.options) {
        const idx = Number(e.key) - 1;
        if (idx >= 0 && idx < currentQuestion.options.length) {
          handleSubmitMultipleChoice(currentQuestion.options[idx]);
        }
      } else if (currentQuestion.type === 'true_false' && !feedback) {
        if (e.key.toLowerCase() === 't') handleSubmitTrueFalse(true);
        if (e.key.toLowerCase() === 'f') handleSubmitTrueFalse(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  if (!currentQuestion) {
    return (
      <div className="mx-auto max-w-xl px-4 py-16 text-center">
        <p className="text-sm text-[var(--ink-muted)]">Preparing your next card…</p>
      </div>
    );
  }

  const progressPct =
    config.targetType === 'cards'
      ? Math.min(100, Math.round((answeredCount / Math.max(1, config.targetValue)) * 100))
      : Math.min(100, Math.round((elapsedSec / Math.max(1, config.targetValue * 60)) * 100));

  const formatTimer = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
  };

  const cardStage = localProgressRef.current[currentQuestion.card.id]?.stage ?? 'new';

  return (
    <div className="mx-auto max-w-3xl px-4 sm:px-6 py-4 sm:py-8 pb-24 sm:pb-12 flex flex-col min-h-[calc(100dvh-6rem)]">
      {/* Top Session Bar */}
      <div className="flex items-center justify-between gap-3 mb-4">
        <button
          onClick={() => {
            stopSpeaking();
            if (answeredCount > 0) {
              void finishSessionNow();
            } else {
              onExit();
            }
          }}
          className="inline-flex min-h-[40px] items-center gap-1.5 text-sm font-medium text-[var(--ink-muted)] hover:text-[var(--ink)] cursor-pointer whitespace-nowrap"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          {answeredCount > 0 ? 'Finish' : 'Exit'}
        </button>

        <div className="flex items-center gap-4 text-xs font-mono-num text-[var(--ink-muted)]">
          {streak > 0 && (
            <span className="inline-flex items-center gap-1 text-[var(--accent)] font-medium">
              <Flame className="h-3.5 w-3.5" aria-hidden="true" />
              {streak}
            </span>
          )}
          <span>
            {config.targetType === 'cards'
              ? `${answeredCount}/${config.targetValue}`
              : `${formatTimer(elapsedSec)}/${config.targetValue}:00`}
          </span>
          <button
            onClick={() => {
              if (audioOn) stopSpeaking();
              setAudioOn((v) => !v);
            }}
            aria-label={audioOn ? 'Mute audio' : 'Unmute audio'}
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] cursor-pointer"
          >
            {audioOn ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4 text-[var(--ink-muted)]" />}
          </button>
        </div>
      </div>

      {/* Progress Track */}
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--surface-muted)] mb-6">
        <div
          className="h-full rounded-full bg-[var(--accent)] transition-[width] duration-300"
          style={{ width: `${progressPct}%` }}
        />
      </div>

      {/* RETYPE-ON-MISS PRACTICE VIEW */}
      {retypeTask ? (
        <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6 sm:p-8 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--ink-muted)]">
            <span className="font-medium text-[var(--warn)]">
              Practice retype · does not count toward mastery
            </span>
            <span className="font-mono-num">
              {retypeTask.targets.length > 1
                ? `Answer ${retypeTask.targetIdx + 1} of ${retypeTask.targets.length} · `
                : ''}
              Rep {retypeTask.rep} of {retypeTask.totalReps}
            </span>
          </div>

          <div>
            <p className="text-xs text-[var(--ink-muted)] mb-1">Prompt</p>
            <h2 className="font-display text-2xl sm:text-3xl font-semibold text-[var(--ink)] leading-snug">
              {currentQuestion.promptText}
            </h2>
          </div>

          <div className="rounded-xl border border-[var(--border)] bg-[var(--canvas)] p-4">
            <div className="flex items-center justify-between gap-3 mb-2">
              <span className="text-xs font-medium text-[var(--ink-muted)]">
                {config.retypeMode === 'memory' && !retypeTask.peeking
                  ? 'Type from memory (answer hidden)'
                  : 'Correct answer'}
              </span>
              {config.retypeMode === 'memory' && (
                <button
                  type="button"
                  onClick={() => setRetypeTask({ ...retypeTask, peeking: !retypeTask.peeking })}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[var(--accent)] cursor-pointer"
                >
                  {retypeTask.peeking ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  {retypeTask.peeking ? 'Hide' : 'Peek'}
                </button>
              )}
            </div>

            {retypeTask.peeking ? (
              <p className="text-base font-medium text-[var(--ink)] leading-relaxed break-words">
                {retypeTask.targets[retypeTask.targetIdx]}
              </p>
            ) : (
              <p className="text-sm italic text-[var(--ink-muted)]">
                Hidden so you can recall it actively. Tap Peek if you get stuck.
              </p>
            )}
          </div>

          <form onSubmit={submitRetype} className="space-y-4">
            <div>
              <label htmlFor="retype-input" className="sr-only">
                Retype the correct answer
              </label>
              <input
                ref={retypeInputRef}
                id="retype-input"
                type="text"
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                value={retypeTask.input}
                onChange={(e) =>
                  setRetypeTask({ ...retypeTask, input: e.target.value, feedback: null })
                }
                placeholder="Type the exact answer to continue…"
                className="min-h-[50px] w-full rounded-xl border border-[var(--border)] bg-[var(--canvas)] px-4 text-base text-[var(--ink)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
              />
            </div>

            {retypeTask.feedback && !retypeTask.feedback.correct && (
              <div className="rounded-xl bg-[var(--danger-soft)] p-3.5 space-y-1.5">
                <p className="text-xs font-medium text-[var(--danger)]">
                  Not quite — check the highlighted difference ({config.strictness} grading):
                </p>
                {renderDiff(retypeTask.feedback.diffTokens)}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => {
                  setRetypeTask(null);
                  advanceToNextCard();
                }}
                className="min-h-[44px] rounded-xl border border-[var(--border)] px-4 text-sm font-medium text-[var(--ink-muted)] hover:text-[var(--ink)] cursor-pointer"
              >
                Skip retype
              </button>
              <button
                type="submit"
                disabled={!retypeTask.input.trim()}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[var(--accent)] px-6 text-sm font-medium text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] disabled:opacity-40 cursor-pointer"
              >
                Check retype
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </form>

          <p className="text-xs text-[var(--ink-muted)]">
            This card will still come back in a few questions to test true recall.
          </p>
        </section>
      ) : (
        /* MAIN ADAPTIVE QUESTION STAGE */
        <section className="space-y-5 flex-1">
          {/* Quiet unboxed metadata line */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--ink-muted)]">
            <span>
              {QUESTION_TYPE_LABELS[currentQuestion.type].label}
              <span aria-hidden="true"> · </span>
              {stageText(cardStage)}
              {currentQuestion.isRetry && (
                <>
                  <span aria-hidden="true"> · </span>
                  <span className="text-[var(--warn)] font-medium">Reviewing miss</span>
                </>
              )}
            </span>
            <span>
              Answer with {currentQuestion.answerSide}
            </span>
          </div>

          {/* FLASHCARD MODE */}
          {currentQuestion.type === 'flashcard' && (
            <div className="space-y-5">
              <div
                onClick={() => setFlipped((v) => !v)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setFlipped((v) => !v);
                  }
                }}
                aria-label={flipped ? 'Show front of card' : 'Flip card to reveal answer'}
                className="flip-stage cursor-pointer"
              >
                <div className={`flip-inner relative min-h-[260px] sm:min-h-[300px] ${flipped ? 'is-flipped' : ''}`}>
                  <div className="flip-face absolute inset-0 flex flex-col justify-between rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6 sm:p-8">
                    <div className="flex items-center justify-between text-xs text-[var(--ink-muted)]">
                      <span>{currentQuestion.answerSide === 'definition' ? 'Term' : 'Definition'}</span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          speakText(currentQuestion.promptText, { voiceName: config.audioVoice, rate: config.audioRate });
                        }}
                        aria-label="Speak prompt"
                        className="flex h-9 w-9 items-center justify-center rounded-lg hover:bg-[var(--surface-muted)] cursor-pointer"
                      >
                        <Volume2 className="h-4 w-4" />
                      </button>
                    </div>
                    <p className="font-display text-2xl sm:text-4xl font-semibold text-center text-[var(--ink)] leading-snug break-words my-6">
                      {currentQuestion.promptText}
                    </p>
                    <p className="text-center text-xs text-[var(--ink-muted)]">Tap or press Space to flip</p>
                  </div>

                  <div className="flip-face flip-back absolute inset-0 flex flex-col justify-between rounded-2xl border border-[var(--accent)]/40 bg-[var(--surface)] p-6 sm:p-8">
                    <div className="flex items-center justify-between text-xs text-[var(--ink-muted)]">
                      <span>{currentQuestion.answerSide === 'definition' ? 'Definition' : 'Term'}</span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          speakText(currentQuestion.answerText, { voiceName: config.audioVoice, rate: config.audioRate });
                        }}
                        aria-label="Speak answer"
                        className="flex h-9 w-9 items-center justify-center rounded-lg hover:bg-[var(--surface-muted)] cursor-pointer"
                      >
                        <Volume2 className="h-4 w-4" />
                      </button>
                    </div>
                    <p className="font-display text-xl sm:text-3xl font-medium text-center text-[var(--ink)] leading-relaxed break-words my-6">
                      {currentQuestion.answerText}
                    </p>
                    <p className="text-center text-xs text-[var(--ink-muted)]">Rate how well you remembered it</p>
                  </div>
                </div>
              </div>

              {!feedback && flipped && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <button
                    onClick={() => recordOutcome(currentQuestion, false, { quality: 1, message: 'We’ll revisit this soon.' })}
                    className="min-h-[48px] rounded-xl border border-[var(--danger)]/40 bg-[var(--danger-soft)] px-3 text-sm font-medium text-[var(--danger)] cursor-pointer"
                  >
                    Again
                  </button>
                  <button
                    onClick={() => recordOutcome(currentQuestion, true, { quality: 2, message: 'Scheduled sooner for reinforcement.' })}
                    className="min-h-[48px] rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 text-sm font-medium text-[var(--warn)] cursor-pointer"
                  >
                    Hard
                  </button>
                  <button
                    onClick={() => recordOutcome(currentQuestion, true, { quality: 3 })}
                    className="min-h-[48px] rounded-xl bg-[var(--accent)] px-3 text-sm font-medium text-[var(--accent-ink)] cursor-pointer"
                  >
                    Good
                  </button>
                  <button
                    onClick={() => recordOutcome(currentQuestion, true, { quality: 4, message: 'Pushed further out before your exam.' })}
                    className="min-h-[48px] rounded-xl border border-[var(--accent)]/40 bg-[var(--accent-soft)] px-3 text-sm font-medium text-[var(--accent)] cursor-pointer"
                  >
                    Easy
                  </button>
                </div>
              )}
            </div>
          )}

          {/* ALL OTHER QUESTION TYPES SHARE A CLEAN PROMPT CARD */}
          {currentQuestion.type !== 'flashcard' && (
            <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6 sm:p-8 space-y-6">
              {currentQuestion.type === 'spelling' ? (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      onClick={() =>
                        speakText(currentQuestion.answerText, {
                          voiceName: config.audioVoice,
                          rate: config.audioRate,
                        })
                      }
                      className="inline-flex min-h-[48px] items-center gap-2 rounded-xl bg-[var(--accent)] px-5 text-sm font-medium text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] cursor-pointer"
                    >
                      <Volume2 className="h-4 w-4" aria-hidden="true" />
                      Hear it
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        speakText(currentQuestion.answerText, {
                          voiceName: config.audioVoice,
                          rate: Math.max(0.55, config.audioRate * 0.72),
                        })
                      }
                      className="inline-flex min-h-[48px] items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--canvas)] px-4 text-sm font-medium text-[var(--ink)] hover:bg-[var(--surface-muted)] cursor-pointer"
                    >
                      <RotateCcw className="h-4 w-4" aria-hidden="true" />
                      Slow
                    </button>
                  </div>
                  <p className="text-sm text-[var(--ink-muted)]">
                    Listen carefully and type what you hear.
                    {showHint ? ` Clue: ${currentQuestion.promptText}` : ''}
                  </p>
                  {!showHint && (
                    <button
                      type="button"
                      onClick={() => setShowHint(true)}
                      className="text-xs font-medium text-[var(--accent)] hover:underline cursor-pointer"
                    >
                      Show meaning clue
                    </button>
                  )}
                </div>
              ) : (
                <div className="flex items-start justify-between gap-4">
                  <h2 className="font-display text-2xl sm:text-3xl font-semibold text-[var(--ink)] leading-snug break-words">
                    {currentQuestion.promptText}
                  </h2>
                  <button
                    type="button"
                    onClick={() =>
                      speakText(currentQuestion.promptText, {
                        voiceName: config.audioVoice,
                        rate: config.audioRate,
                      })
                    }
                    aria-label="Speak prompt"
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-[var(--ink-muted)] hover:bg-[var(--surface-muted)] cursor-pointer"
                  >
                    <Volume2 className="h-4 w-4" />
                  </button>
                </div>
              )}

              {/* MULTIPLE CHOICE */}
              {currentQuestion.type === 'multiple_choice' && currentQuestion.options && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {currentQuestion.options.map((opt, idx) => {
                    const isAnswer = opt.trim().toLowerCase() === currentQuestion.answerText.trim().toLowerCase();
                    const isPicked = selectedSingle === opt;
                    let cls =
                      'border-[var(--border)] bg-[var(--canvas)] text-[var(--ink)] hover:border-[var(--accent)]/60';
                    if (feedback) {
                      if (isAnswer) {
                        cls = 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--ink)]';
                      } else if (isPicked && !isAnswer) {
                        cls = 'border-[var(--danger)] bg-[var(--danger-soft)] text-[var(--ink)]';
                      } else {
                        cls = 'border-[var(--border)] bg-[var(--canvas)] opacity-55';
                      }
                    }
                    return (
                      <button
                        key={idx}
                        type="button"
                        disabled={Boolean(feedback)}
                        onClick={() => handleSubmitMultipleChoice(opt)}
                        className={`flex min-h-[56px] items-start gap-3 rounded-xl border p-4 text-left text-sm leading-relaxed transition-colors cursor-pointer disabled:cursor-default ${cls}`}
                      >
                        <span className="font-mono-num text-xs text-[var(--ink-muted)] pt-0.5 shrink-0">
                          {idx + 1}
                        </span>
                        <span className="break-words">{opt}</span>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* SELECT ALL THAT APPLY */}
              {currentQuestion.type === 'select_all' && currentQuestion.multiOptions && (
                <div className="space-y-4">
                  <p className="text-xs text-[var(--ink-muted)]">Select every option that applies:</p>
                  <div className="space-y-2.5">
                    {currentQuestion.multiOptions.map((opt, idx) => {
                      const checked = selectedMulti.includes(opt.text);
                      let cls = checked
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                        : 'border-[var(--border)] bg-[var(--canvas)] hover:border-[var(--accent)]/50';
                      if (feedback) {
                        if (opt.isCorrect) cls = 'border-[var(--accent)] bg-[var(--accent-soft)]';
                        else if (checked && !opt.isCorrect) cls = 'border-[var(--danger)] bg-[var(--danger-soft)]';
                        else cls = 'border-[var(--border)] bg-[var(--canvas)] opacity-55';
                      }
                      return (
                        <button
                          key={idx}
                          type="button"
                          disabled={Boolean(feedback)}
                          onClick={() => {
                            setSelectedMulti((prev) =>
                              prev.includes(opt.text)
                                ? prev.filter((x) => x !== opt.text)
                                : [...prev, opt.text],
                            );
                          }}
                          className={`flex min-h-[52px] w-full items-center gap-3 rounded-xl border px-4 py-3 text-left text-sm transition-colors cursor-pointer disabled:cursor-default ${cls}`}
                        >
                          <span
                            className={`flex h-5 w-5 shrink-0 items-center justify-center rounded border text-xs font-bold ${
                              checked || (feedback && opt.isCorrect)
                                ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-ink)]'
                                : 'border-[var(--border)] bg-[var(--surface)]'
                            }`}
                          >
                            {checked || (feedback && opt.isCorrect) ? '✓' : ''}
                          </span>
                          <span className="break-words text-[var(--ink)]">{opt.text}</span>
                        </button>
                      );
                    })}
                  </div>
                  {!feedback && (
                    <button
                      type="button"
                      disabled={selectedMulti.length === 0}
                      onClick={handleSubmitSelectAll}
                      className="min-h-[46px] rounded-xl bg-[var(--accent)] px-6 text-sm font-medium text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] disabled:opacity-40 cursor-pointer"
                    >
                      Submit selection
                    </button>
                  )}
                </div>
              )}

              {/* TRUE / FALSE */}
              {currentQuestion.type === 'true_false' && (
                <div className="space-y-5">
                  <div className="rounded-xl border border-[var(--border)] bg-[var(--canvas)] p-4">
                    <p className="text-xs text-[var(--ink-muted)] mb-1">Proposed match</p>
                    <p className="text-base sm:text-lg text-[var(--ink)] leading-relaxed break-words">
                      {currentQuestion.tfCandidate}
                    </p>
                  </div>
                  {!feedback && (
                    <div className="grid grid-cols-2 gap-3">
                      <button
                        type="button"
                        onClick={() => handleSubmitTrueFalse(true)}
                        className="min-h-[52px] rounded-xl border border-[var(--border)] bg-[var(--canvas)] text-sm font-semibold text-[var(--ink)] hover:border-[var(--accent)] hover:bg-[var(--accent-soft)] transition-colors cursor-pointer"
                      >
                        True
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSubmitTrueFalse(false)}
                        className="min-h-[52px] rounded-xl border border-[var(--border)] bg-[var(--canvas)] text-sm font-semibold text-[var(--ink)] hover:border-[var(--danger)] hover:bg-[var(--danger-soft)] transition-colors cursor-pointer"
                      >
                        False
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* WRITTEN & SPELLING */}
              {(currentQuestion.type === 'written' || currentQuestion.type === 'spelling') && (
                <form onSubmit={handleSubmitTyped} className="space-y-4">
                  {currentQuestion.card.hint && currentQuestion.type === 'written' && !feedback && (
                    <div>
                      {showHint ? (
                        <p className="text-xs text-[var(--ink-muted)]">Hint: {currentQuestion.card.hint}</p>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setShowHint(true)}
                          className="text-xs font-medium text-[var(--accent)] hover:underline cursor-pointer"
                        >
                          Show hint
                        </button>
                      )}
                    </div>
                  )}
                  <input
                    ref={typedInputRef as React.RefObject<HTMLInputElement>}
                    type="text"
                    disabled={Boolean(feedback)}
                    autoComplete="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    value={typedInput}
                    onChange={(e) => setTypedInput(e.target.value)}
                    placeholder={
                      currentQuestion.type === 'spelling'
                        ? 'Type what you heard…'
                        : `Type the ${currentQuestion.answerSide}…`
                    }
                    className="min-h-[52px] w-full rounded-xl border border-[var(--border)] bg-[var(--canvas)] px-4 text-base text-[var(--ink)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)] disabled:opacity-70"
                  />
                  {!feedback && (
                    <button
                      type="submit"
                      disabled={!typedInput.trim()}
                      className="min-h-[46px] rounded-xl bg-[var(--accent)] px-6 text-sm font-medium text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] disabled:opacity-40 cursor-pointer"
                    >
                      Check answer
                    </button>
                  )}
                </form>
              )}
            </div>
          )}

          {/* Don't Know Action Bar (before grading) */}
          {!feedback && (
            <div className="flex items-center justify-between pt-1">
              <button
                type="button"
                onClick={handleDontKnow}
                className="min-h-[42px] text-sm font-medium text-[var(--ink-muted)] hover:text-[var(--ink)] cursor-pointer"
              >
                Don’t know
              </button>
              <span className="hidden sm:inline text-xs text-[var(--ink-muted)]">
                Shortcuts: D don’t know · R audio
                {currentQuestion.type === 'multiple_choice' ? ' · 1–4 pick' : ''}
                {currentQuestion.type === 'true_false' ? ' · T/F' : ''}
              </span>
            </div>
          )}

          {/* Feedback & Continue Drawer */}
          {feedback && (
            <div
              className={`rounded-2xl border p-5 sm:p-6 space-y-4 ${
                feedback.correct
                  ? 'border-[var(--accent)]/40 bg-[var(--accent-soft)]'
                  : 'border-[var(--danger)]/40 bg-[var(--danger-soft)]'
              }`}
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="flex items-center gap-2 font-semibold text-sm">
                  {feedback.correct ? (
                    <>
                      <Check className="h-4 w-4 text-[var(--accent)]" aria-hidden="true" />
                      <span className="text-[var(--accent)]">
                        {feedback.overridden ? 'Counted as correct' : 'Correct'}
                      </span>
                    </>
                  ) : (
                    <>
                      <X className="h-4 w-4 text-[var(--danger)]" aria-hidden="true" />
                      <span className="text-[var(--danger)]">
                        {feedback.dontKnow ? 'Shown for study' : 'Not quite'}
                      </span>
                    </>
                  )}
                </div>
                {stageChangeBanner && (
                  <span className="font-mono-num text-xs text-[var(--ink-muted)]">
                    {stageChangeBanner}
                  </span>
                )}
              </div>

              {feedback.message && (
                <p className="text-xs text-[var(--ink-muted)]">{feedback.message}</p>
              )}

              {(!feedback.correct || feedback.grade?.diffTokens) && (
                <div className="space-y-1.5">
                  <p className="text-xs font-medium text-[var(--ink-muted)]">Correct answer</p>
                  <p className="text-base font-medium text-[var(--ink)] leading-relaxed break-words">
                    {currentQuestion.type === 'select_all' && currentQuestion.correctAnswers
                      ? currentQuestion.correctAnswers.join(' · ')
                      : currentQuestion.answerText}
                  </p>
                  {feedback.grade && !feedback.grade.exactMatch && typedInput.trim() && (
                    <div className="pt-1">
                      <p className="text-xs text-[var(--ink-muted)] mb-0.5">Your input compared</p>
                      {renderDiff(feedback.grade.diffTokens)}
                    </div>
                  )}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                {!feedback.correct && !feedback.overridden ? (
                  <button
                    type="button"
                    onClick={handleOverrideCorrect}
                    className="min-h-[42px] rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 text-xs font-medium text-[var(--ink)] hover:bg-[var(--surface-muted)] cursor-pointer"
                  >
                    I was correct
                  </button>
                ) : (
                  <span />
                )}

                <button
                  type="button"
                  onClick={handleContinueOrStartRetype}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[var(--accent)] px-6 text-sm font-medium text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] cursor-pointer"
                >
                  {!feedback.correct && !feedback.overridden && config.retypeEnabled
                    ? `Practice retype (${config.retypeCount}×)`
                    : 'Continue'}
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
