import {
  AnswerWith,
  CardProgress,
  DailyPlan,
  getDaysUntilExam,
  LIMITS,
  LearnSessionConfig,
  MasteryStage,
  QuestionType,
  RECALL_TYPES,
  RECOGNITION_TYPES,
  StudyCard,
} from '../types';

export function createInitialProgress(cardId: string, setId: string, ownerId: string): CardProgress {
  const now = new Date().toISOString();
  return {
    cardId,
    setId,
    ownerId,
    stage: 'new',
    recognitionHits: 0,
    recallHits: 0,
    correctSessions: [],
    ease: 2.5,
    intervalDays: 0,
    reps: 0,
    lapses: 0,
    dueAt: now,
    lastOutcome: 'none',
    updatedAt: now,
  };
}

export function isRecallType(qType: QuestionType): boolean {
  return RECALL_TYPES.includes(qType);
}

/**
 * Update card adaptive mastery + backward-scheduled SM-2 interval after one graded answer.
 * Note: Retype-on-miss calls NEVER invoke this function (practice only).
 */
export function applyAnswerToProgress(
  prev: CardProgress,
  params: {
    correct: boolean;
    qType: QuestionType;
    sessionId: string;
    examDate?: string;
    quality?: 1 | 2 | 3 | 4; // 1=Again, 2=Hard, 3=Good, 4=Easy
    hasRecallEnabled: boolean;
  },
): CardProgress {
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const recall = isRecallType(params.qType);
  const quality = params.quality ?? (params.correct ? 3 : 1);

  let ease = prev.ease;
  let intervalDays = prev.intervalDays;
  let reps = prev.reps;
  let lapses = prev.lapses;
  let recognitionHits = prev.recognitionHits;
  let recallHits = prev.recallHits;
  let correctSessions = [...prev.correctSessions];

  if (!params.correct || quality === 1) {
    lapses += 1;
    reps = 0;
    ease = Math.max(1.3, Number((ease - 0.2).toFixed(2)));
    intervalDays = 0.25; // bring back within hours / next session
    // Demote one step on miss (never below learning once seen)
    const demoted: MasteryStage =
      prev.stage === 'mastered' ? 'familiar' : prev.stage === 'familiar' ? 'learning' : 'learning';
    return {
      ...prev,
      stage: demoted,
      recognitionHits,
      recallHits,
      correctSessions,
      ease,
      intervalDays,
      reps,
      lapses,
      dueAt: new Date(nowMs + 1000 * 60 * 60 * 4).toISOString(),
      lastReviewedAt: nowIso,
      lastOutcome: 'incorrect',
      updatedAt: nowIso,
    };
  }

  // Correct answer
  reps += 1;
  if (recall) {
    recallHits += 1;
    if (!correctSessions.includes(params.sessionId)) {
      correctSessions.push(params.sessionId);
    }
  } else {
    recognitionHits += 1;
    if (!params.hasRecallEnabled && !correctSessions.includes(params.sessionId)) {
      correctSessions.push(params.sessionId);
    }
  }

  // Bound correctSessions to blueprint max (keep most recent 10)
  if (correctSessions.length > LIMITS.CORRECT_SESSIONS_MAX) {
    correctSessions = correctSessions.slice(-LIMITS.CORRECT_SESSIONS_MAX);
  }

  // SM-2 interval calculation
  if (quality === 2) {
    ease = Math.max(1.3, Number((ease - 0.12).toFixed(2)));
    intervalDays = reps === 1 ? 0.5 : Math.max(1, Number((intervalDays * 1.2).toFixed(1)));
  } else if (quality === 4) {
    ease = Math.min(3.5, Number((ease + 0.15).toFixed(2)));
    intervalDays = reps === 1 ? 3 : reps === 2 ? 7 : Math.max(2, Number((intervalDays * ease * 1.25).toFixed(1)));
  } else {
    intervalDays = reps === 1 ? 1 : reps === 2 ? 3 : Math.max(1, Number((intervalDays * ease).toFixed(1)));
  }

  // Backward-schedule cap from exam date so card gets consolidated BEFORE the exam
  const daysToExam = getDaysUntilExam(params.examDate);
  if (daysToExam !== null && daysToExam > 0) {
    const bufferDays = daysToExam >= 4 ? 1 : 0;
    const maxAllowed = Math.max(0.5, (daysToExam - bufferDays) * (reps <= 1 ? 0.45 : 0.7));
    intervalDays = Math.min(intervalDays, Number(maxAllowed.toFixed(1)));
  }

  // Mastery stage logic:
  // - New -> Learning after first correct
  // - Learning -> Familiar after >= 1 recall hit OR >= 2 recognition hits
  // - Familiar -> Mastered requires correct recall in MORE THAN ONE session (unless all recall types are disabled)
  let stage: MasteryStage = prev.stage;
  const distinctSessions = correctSessions.length;
  if (params.hasRecallEnabled) {
    if (recallHits >= 2 && distinctSessions >= 2) {
      stage = 'mastered';
    } else if (recallHits >= 1 || recognitionHits >= 2) {
      stage = 'familiar';
    } else {
      stage = 'learning';
    }
  } else {
    if (recognitionHits >= 3 && distinctSessions >= 2) {
      stage = 'mastered';
    } else if (recognitionHits >= 2) {
      stage = 'familiar';
    } else {
      stage = 'learning';
    }
  }

  const dueAt = new Date(nowMs + intervalDays * 24 * 60 * 60 * 1000).toISOString();

  return {
    ...prev,
    stage,
    recognitionHits,
    recallHits,
    correctSessions,
    ease,
    intervalDays,
    reps,
    lapses,
    dueAt,
    lastReviewedAt: nowIso,
    lastOutcome: 'correct',
    updatedAt: nowIso,
  };
}

/** Compute backward-scheduled daily plan for a set given its optional exam date */
export function computeDailyPlan(
  cards: StudyCard[],
  progressMap: Record<string, CardProgress>,
  examDate?: string,
): DailyPlan {
  const now = new Date();
  const endOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999).getTime();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const daysToExam = getDaysUntilExam(examDate);

  let newTotal = 0;
  let learningCount = 0;
  let familiarCount = 0;
  let masteredCount = 0;
  let reviewToday = 0;
  let overdueCount = 0;

  const forecastCounts = [0, 0, 0, 0, 0, 0, 0];

  for (const card of cards) {
    const p = progressMap[card.id];
    if (!p || p.stage === 'new') {
      newTotal += 1;
      continue;
    }
    if (p.stage === 'learning') learningCount += 1;
    else if (p.stage === 'familiar') familiarCount += 1;
    else if (p.stage === 'mastered') masteredCount += 1;

    const dueMs = new Date(p.dueAt).getTime();
    if (dueMs < startOfToday) {
      overdueCount += 1;
      reviewToday += 1;
      forecastCounts[0] += 1;
    } else if (dueMs <= endOfToday) {
      reviewToday += 1;
      forecastCounts[0] += 1;
    } else {
      const dayOffset = Math.floor((dueMs - startOfToday) / (1000 * 60 * 60 * 24));
      if (dayOffset >= 1 && dayOffset < 7) {
        forecastCounts[dayOffset] += 1;
      }
    }
  }

  // Distribute new cards evenly across remaining days before final consolidation day
  let newToday: number;
  if (daysToExam !== null) {
    const studyDaysLeft = Math.max(1, daysToExam - (daysToExam >= 3 ? 1 : 0));
    newToday = Math.ceil(newTotal / studyDaysLeft);
  } else {
    newToday = Math.min(newTotal, 15);
  }

  // Add planned new cards to forecast bar so the user sees the real daily load
  if (newTotal > 0) {
    let remaining = newTotal;
    const spreadDays = daysToExam !== null ? Math.min(7, Math.max(1, daysToExam - (daysToExam >= 3 ? 1 : 0))) : 7;
    const perDay = daysToExam !== null ? newToday : Math.min(15, newToday || 10);
    for (let i = 0; i < spreadDays && remaining > 0; i++) {
      const add = Math.min(remaining, perDay);
      forecastCounts[i] += add;
      remaining -= add;
    }
  }

  const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const forecast = forecastCounts.map((count, i) => {
    const d = new Date(startOfToday + i * 86400000);
    const isExamDay = daysToExam !== null && daysToExam === i;
    return {
      label: i === 0 ? 'Today' : dayNames[d.getDay()],
      count,
      isExamDay,
    };
  });

  return {
    daysToExam,
    newTotal,
    newToday,
    reviewToday,
    overdueCount,
    masteredCount,
    familiarCount,
    learningCount,
    totalCards: cards.length,
    dailyRecommended: newToday + reviewToday,
    forecast,
  };
}

export function shuffleArray<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/** Build ordered queue of cards for a Learn session based on goal & settings */
export function buildSessionQueue(
  cards: StudyCard[],
  progressMap: Record<string, CardProgress>,
  config: LearnSessionConfig,
): StudyCard[] {
  let pool = config.starredOnly ? cards.filter((c) => c.starred) : [...cards];
  if (pool.length === 0) return [];

  const nowMs = Date.now();
  const scored = pool.map((card) => {
    const p = progressMap[card.id];
    const stage = p?.stage ?? 'new';
    const dueMs = p ? new Date(p.dueAt).getTime() : 0;
    const isDue = dueMs <= nowMs;
    const stageOrder: Record<MasteryStage, number> = {
      learning: 0,
      new: 1,
      familiar: 2,
      mastered: 3,
    };

    let priority = 0;
    if (config.goal === 'learn') {
      priority = stageOrder[stage] * 100 + (isDue ? -20 : 20);
    } else if (config.goal === 'review') {
      priority = (isDue ? 0 : 200) + (stage === 'learning' ? 10 : stage === 'familiar' ? 20 : stage === 'new' ? 40 : 80);
    } else {
      // Cram: include everything, prioritize weakest/most lapsed first
      priority = (stage === 'learning' ? 0 : stage === 'new' ? 10 : stage === 'familiar' ? 20 : 30) - (p?.lapses ?? 0) * 5;
    }
    return { card, priority, jitter: config.shuffle ? Math.random() * 12 : 0 };
  });

  scored.sort((a, b) => a.priority + a.jitter - (b.priority + b.jitter));
  let ordered = scored.map((s) => s.card);

  // In Learn mode, skip already-mastered cards unless all are mastered or we want variety
  if (config.goal === 'learn') {
    const nonMastered = ordered.filter((c) => (progressMap[c.id]?.stage ?? 'new') !== 'mastered');
    if (nonMastered.length > 0) {
      ordered = nonMastered;
    }
  }

  return ordered;
}

/** Pick best adaptive question type for a card based on mastery stage & enabled toggles */
export function pickAdaptiveQuestionType(
  card: StudyCard,
  progress: CardProgress | undefined,
  enabledTypes: QuestionType[],
  totalCardsInSet: number,
): QuestionType {
  const safeEnabled: QuestionType[] = enabledTypes.length > 0 ? enabledTypes : ['flashcard'];
  const stage: MasteryStage = progress?.stage ?? 'new';
  const recEnabled = safeEnabled.filter((t) => RECOGNITION_TYPES.includes(t));
  const recallEnabled = safeEnabled.filter((t) => RECALL_TYPES.includes(t));

  // Filter out MCQ / Select All / True-False if deck only has 1 card
  const filterBySize = (types: QuestionType[]) => {
    if (totalCardsInSet < 2) {
      const f = types.filter((t) => t === 'flashcard' || t === 'written' || t === 'spelling');
      return f.length > 0 ? f : types;
    }
    return types;
  };

  const validRec = filterBySize(recEnabled);
  const validRecall = filterBySize(recallEnabled);

  // Start with recognition when New or early Learning
  if (stage === 'new') {
    if (validRec.length > 0) {
      return validRec[Math.floor(Math.random() * validRec.length)];
    }
    return validRecall[Math.floor(Math.random() * validRecall.length)] ?? safeEnabled[0];
  }

  if (stage === 'learning') {
    const recHits = progress?.recognitionHits ?? 0;
    if (recHits >= 1 && validRecall.length > 0 && Math.random() < 0.55) {
      return validRecall[Math.floor(Math.random() * validRecall.length)];
    }
    if (validRec.length > 0) {
      return validRec[Math.floor(Math.random() * validRec.length)];
    }
    return validRecall[Math.floor(Math.random() * validRecall.length)] ?? safeEnabled[0];
  }

  // Familiar or Mastered: strongly prefer written/spelling recall!
  if (validRecall.length > 0 && Math.random() < 0.78) {
    return validRecall[Math.floor(Math.random() * validRecall.length)];
  }
  const allValid = filterBySize(safeEnabled);
  return allValid[Math.floor(Math.random() * allValid.length)];
}

export interface GeneratedQuestion {
  key: string;
  card: StudyCard;
  type: QuestionType;
  answerSide: 'term' | 'definition';
  promptText: string;
  answerText: string;
  acceptedExtras?: string[];
  /** Multiple choice options (for multiple_choice) */
  options?: string[];
  /** Select all that apply options + correct texts */
  multiOptions?: Array<{ text: string; isCorrect: boolean }>;
  correctAnswers?: string[];
  /** True / False displayed candidate + truth value */
  tfCandidate?: string;
  tfIsTrue?: boolean;
  /** Whether this card is returning from a previous miss */
  isRetry?: boolean;
}

export function resolveAnswerSide(answerWith: AnswerWith): 'term' | 'definition' {
  if (answerWith === 'both') {
    return Math.random() < 0.5 ? 'definition' : 'term';
  }
  return answerWith;
}

export function generateQuestion(
  card: StudyCard,
  allCards: StudyCard[],
  type: QuestionType,
  answerWith: AnswerWith,
  isRetry = false,
): GeneratedQuestion {
  const answerSide = resolveAnswerSide(answerWith);
  const promptText = answerSide === 'definition' ? card.term : card.definition;
  const answerText = answerSide === 'definition' ? card.definition : card.term;
  const acceptedExtras = answerSide === 'definition' ? card.acceptedDefinitions : card.acceptedTerms;

  const base: GeneratedQuestion = {
    key: `${card.id}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    card,
    type,
    answerSide,
    promptText,
    answerText,
    acceptedExtras,
    isRetry,
  };

  const otherCards = allCards.filter((c) => c.id !== card.id);
  const getSide = (c: StudyCard) => (answerSide === 'definition' ? c.definition : c.term);

  if (type === 'multiple_choice') {
    const distractorSet = new Set<string>();
    const shuffledOthers = shuffleArray(otherCards);
    for (const c of shuffledOthers) {
      const text = getSide(c);
      if (text.trim().toLowerCase() !== answerText.trim().toLowerCase()) {
        distractorSet.add(text);
      }
      if (distractorSet.size >= 3) break;
    }
    const options = shuffleArray([answerText, ...Array.from(distractorSet)]);
    return { ...base, options };
  }

  if (type === 'select_all') {
    // Collect any explicit accepted answers or sibling cards with identical prompt
    const correctSet = new Set<string>([answerText]);
    for (const c of otherCards) {
      const otherPrompt = answerSide === 'definition' ? c.term : c.definition;
      if (otherPrompt.trim().toLowerCase() === promptText.trim().toLowerCase()) {
        correctSet.add(getSide(c));
      }
    }
    // Also surface accepted alternates when user added multiple valid answers!
    for (const alt of acceptedExtras ?? []) {
      const cleaned = alt.trim();
      if (cleaned && correctSet.size < 3) {
        correctSet.add(cleaned);
      }
    }

    const correctAnswers = Array.from(correctSet).slice(0, 3);
    const distractors: string[] = [];
    for (const c of shuffleArray(otherCards)) {
      const text = getSide(c);
      const low = text.trim().toLowerCase();
      if (!correctAnswers.some((a) => a.trim().toLowerCase() === low) && !distractors.includes(text)) {
        distractors.push(text);
      }
      if (correctAnswers.length + distractors.length >= Math.min(5, Math.max(4, correctAnswers.length + 2))) {
        break;
      }
    }

    const multiOptions = shuffleArray([
      ...correctAnswers.map((text) => ({ text, isCorrect: true })),
      ...distractors.map((text) => ({ text, isCorrect: false })),
    ]);

    return { ...base, multiOptions, correctAnswers };
  }

  if (type === 'true_false') {
    const showTrue = otherCards.length === 0 || Math.random() < 0.5;
    if (showTrue) {
      return { ...base, tfCandidate: answerText, tfIsTrue: true };
    }
    const candidatePool = shuffleArray(otherCards).filter(
      (c) => getSide(c).trim().toLowerCase() !== answerText.trim().toLowerCase(),
    );
    if (candidatePool.length === 0) {
      return { ...base, tfCandidate: answerText, tfIsTrue: true };
    }
    return { ...base, tfCandidate: getSide(candidatePool[0]), tfIsTrue: false };
  }

  // Spelling: always speak & grade the target text (for term/def pairs, keep natural prompt clue when answering definition)
  if (type === 'spelling') {
    return {
      ...base,
      promptText: answerSide === 'definition' ? card.term : card.definition,
      answerText: answerSide === 'definition' ? card.definition : card.term,
    };
  }

  return base;
}
