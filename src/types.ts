export type MasteryStage = 'new' | 'learning' | 'familiar' | 'mastered';

export type QuestionType =
  | 'multiple_choice'
  | 'select_all'
  | 'true_false'
  | 'flashcard'
  | 'written'
  | 'spelling';

export type StudyGoal = 'learn' | 'review' | 'cram';

export type AnswerWith = 'term' | 'definition' | 'both';

export type GradingStrictness = 'relaxed' | 'moderate' | 'strict';

export type RetypeMode = 'copy' | 'memory';

export type ThemeMode = 'light' | 'dark' | 'system';

export type PlantSpecies = 'monstera' | 'fern' | 'bonsai' | 'lavender';

export type TargetType = 'cards' | 'minutes';

export type LastOutcome = 'correct' | 'incorrect' | 'none';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

/** Validation constants mirrored verbatim from firebase-blueprint.json & firestore.rules */
export const LIMITS = {
  ID_MAX: 128,
  ID_REGEX: /^[a-zA-Z0-9_\-]+$/,
  DISPLAY_NAME_MAX: 120,
  EMAIL_MAX: 200,
  PHOTO_URL_MAX: 500,
  TITLE_MAX: 140,
  DESC_MAX: 600,
  EXAM_DATE_MAX: 20,
  TERM_MAX: 1000,
  DEF_MAX: 2000,
  HINT_MAX: 300,
  ACCEPTED_LIST_MAX: 10,
  ACCEPTED_ITEM_MAX: 300,
  CORRECT_SESSIONS_MAX: 10,
  AUDIO_VOICE_MAX: 200,
} as const;

export const ALL_QUESTION_TYPES: QuestionType[] = [
  'multiple_choice',
  'select_all',
  'true_false',
  'flashcard',
  'written',
  'spelling',
];

export const RECOGNITION_TYPES: QuestionType[] = [
  'multiple_choice',
  'true_false',
  'flashcard',
  'select_all',
];

export const RECALL_TYPES: QuestionType[] = ['written', 'spelling'];

export interface PlantState {
  species: PlantSpecies;
  xp: number;
  totalWaterings: number;
  lastWateredAt?: string;
}

export interface DailyStats {
  streak: number;
  longestStreak: number;
  lastStudyDate?: string;
  todayDate: string;
  todayCount: number;
  todayMinutes: number;
}

export interface UserPreferences {
  theme: ThemeMode;
  answerWith: AnswerWith;
  strictness: GradingStrictness;
  audioEnabled: boolean;
  audioVoice?: string;
  audioRate: number;
  retypeEnabled: boolean;
  retypeCount: 1 | 2 | 3;
  retypeMode: RetypeMode;
  shuffle: boolean;
  enabledTypes: QuestionType[];
  defaultTargetType: TargetType;
  defaultTargetValue: number;
}

export interface UserProfile {
  ownerId: string;
  displayName?: string;
  email?: string;
  photoURL?: string;
  plant: PlantState;
  dailyStats: DailyStats;
  preferences: UserPreferences;
  createdAt?: string;
  updatedAt?: string;
}

export interface StudySet {
  id: string;
  ownerId: string;
  title: string;
  description: string;
  examDate?: string; // YYYY-MM-DD
  cardCount: number;
  masteredCount: number;
  lastStudiedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface StudyCard {
  id: string;
  setId: string;
  ownerId: string;
  term: string;
  definition: string;
  acceptedTerms?: string[];
  acceptedDefinitions?: string[];
  hint?: string;
  starred: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CardProgress {
  cardId: string;
  setId: string;
  ownerId: string;
  stage: MasteryStage;
  recognitionHits: number;
  recallHits: number;
  correctSessions: string[];
  ease: number;
  intervalDays: number;
  reps: number;
  lapses: number;
  dueAt: string; // ISO string
  lastReviewedAt?: string;
  lastOutcome: LastOutcome;
  updatedAt: string;
}

export interface StudySessionLog {
  id: string;
  ownerId: string;
  setId: string;
  goal: StudyGoal;
  answeredCount: number;
  correctCount: number;
  bestStreak: number;
  xpEarned: number;
  durationSec: number;
  completedAt: string;
}

export interface LearnSessionConfig {
  setId: string;
  goal: StudyGoal;
  targetType: TargetType;
  targetValue: number;
  enabledTypes: QuestionType[];
  answerWith: AnswerWith;
  starredOnly: boolean;
  shuffle: boolean;
  audioEnabled: boolean;
  audioVoice?: string;
  audioRate: number;
  strictness: GradingStrictness;
  retypeEnabled: boolean;
  retypeCount: 1 | 2 | 3;
  retypeMode: RetypeMode;
}

export interface DailyPlan {
  daysToExam: number | null;
  newTotal: number;
  newToday: number;
  reviewToday: number;
  overdueCount: number;
  masteredCount: number;
  familiarCount: number;
  learningCount: number;
  totalCards: number;
  dailyRecommended: number;
  forecast: Array<{ label: string; count: number; isExamDay?: boolean }>;
}

export interface StudyBackupFile {
  version: 1;
  exportedAt: string;
  sets: StudySet[];
  cards: StudyCard[];
  progress: CardProgress[];
  sessions: StudySessionLog[];
  plant: PlantState;
  dailyStats: DailyStats;
  preferences: UserPreferences;
}

export const QUESTION_TYPE_LABELS: Record<QuestionType, { label: string; desc: string }> = {
  multiple_choice: { label: 'Multiple choice', desc: 'Pick one answer from four options' },
  select_all: { label: 'Select all', desc: 'Choose every matching answer' },
  true_false: { label: 'True / False', desc: 'Judge whether a pair matches' },
  flashcard: { label: 'Flashcard', desc: 'Flip and rate your recall' },
  written: { label: 'Written', desc: 'Type the answer from memory' },
  spelling: { label: 'Spelling', desc: 'Hear it spoken and type it' },
};

export function createId(prefix = 'id'): string {
  const rand = Math.random().toString(36).slice(2, 10);
  const ts = Date.now().toString(36);
  return `${prefix}_${ts}_${rand}`.replace(/[^a-zA-Z0-9_\-]/g, '').slice(0, 64);
}

export function getTodayKey(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function getDefaultPreferences(): UserPreferences {
  return {
    theme: 'system',
    answerWith: 'definition',
    strictness: 'moderate',
    audioEnabled: true,
    audioVoice: '',
    audioRate: 1.0,
    retypeEnabled: true,
    retypeCount: 1,
    retypeMode: 'copy',
    shuffle: true,
    enabledTypes: ['multiple_choice', 'select_all', 'true_false', 'flashcard', 'written', 'spelling'],
    defaultTargetType: 'cards',
    defaultTargetValue: 20,
  };
}

export function getDefaultPlant(): PlantState {
  return {
    species: 'monstera',
    xp: 0,
    totalWaterings: 0,
  };
}

export function getDefaultDailyStats(): DailyStats {
  return {
    streak: 0,
    longestStreak: 0,
    todayDate: getTodayKey(),
    todayCount: 0,
    todayMinutes: 0,
  };
}

export function getDaysUntilExam(examDate?: string): number | null {
  if (!examDate) return null;
  const parts = examDate.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) return null;
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const target = new Date(parts[0], parts[1] - 1, parts[2]).getTime();
  return Math.round((target - today) / (1000 * 60 * 60 * 24));
}

export function formatExamCountdown(examDate?: string): string | null {
  const days = getDaysUntilExam(examDate);
  if (days === null) return null;
  if (days < -1) return `${Math.abs(days)} days past`;
  if (days === -1) return 'Yesterday';
  if (days === 0) return 'Exam today';
  if (days === 1) return '1 day left';
  return `${days} days left`;
}
