import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  auth,
  consumeRedirectSignIn,
  db,
  handleFirestoreError,
  signInWithGoogle,
  signOutUser,
} from '../lib/firebase';
import {
  buildSampleDecks,
  createEmptySnapshot,
  loadLocalSnapshot,
  LocalStudySnapshot,
  parseBackupFile,
  sanitizeId,
  sanitizeString,
  sanitizeStringArray,
  saveLocalSnapshot,
} from '../lib/storage';
import { createInitialProgress } from '../lib/srs';
import {
  CardProgress,
  createId,
  DailyStats,
  getDefaultDailyStats,
  getDefaultPlant,
  getDefaultPreferences,
  getTodayKey,
  LIMITS,
  OperationType,
  PlantSpecies,
  PlantState,
  StudyCard,
  StudySessionLog,
  StudySet,
  UserPreferences,
} from '../types';

function stripUndefined<T extends Record<string, unknown>>(obj: T): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) out[k] = v;
  }
  return out;
}

function toIso(val: unknown): string {
  if (!val) return new Date().toISOString();
  if (typeof val === 'string') return val;
  if (typeof val === 'object' && val !== null && 'toDate' in val && typeof (val as { toDate: () => Date }).toDate === 'function') {
    return (val as { toDate: () => Date }).toDate().toISOString();
  }
  return new Date().toISOString();
}

function sanitizePlantPayload(plant: PlantState): Record<string, unknown> {
  const base: Record<string, unknown> = {
    species: ['monstera', 'fern', 'bonsai', 'lavender'].includes(plant.species) ? plant.species : 'monstera',
    xp: Math.max(0, Math.min(10000000, Math.round(plant.xp || 0))),
    totalWaterings: Math.max(0, Math.min(1000000, Math.round(plant.totalWaterings || 0))),
  };
  if (plant.lastWateredAt) {
    base.lastWateredAt = sanitizeString(plant.lastWateredAt, 40);
  }
  return base;
}

function sanitizeDailyStatsPayload(stats: DailyStats): Record<string, unknown> {
  const base: Record<string, unknown> = {
    streak: Math.max(0, Math.min(100000, Math.round(stats.streak || 0))),
    longestStreak: Math.max(0, Math.min(100000, Math.round(stats.longestStreak || 0))),
    todayDate: sanitizeString(stats.todayDate || getTodayKey(), 20),
    todayCount: Math.max(0, Math.min(100000, Math.round(stats.todayCount || 0))),
    todayMinutes: Math.max(0, Math.min(10000, Number((stats.todayMinutes || 0).toFixed(2)))),
  };
  if (stats.lastStudyDate) {
    base.lastStudyDate = sanitizeString(stats.lastStudyDate, 20);
  }
  return base;
}

function sanitizePreferencesPayload(prefs: UserPreferences): Record<string, unknown> {
  const base: Record<string, unknown> = {
    theme: ['light', 'dark', 'system'].includes(prefs.theme) ? prefs.theme : 'system',
    answerWith: ['term', 'definition', 'both'].includes(prefs.answerWith) ? prefs.answerWith : 'definition',
    strictness: ['relaxed', 'moderate', 'strict'].includes(prefs.strictness) ? prefs.strictness : 'moderate',
    audioEnabled: Boolean(prefs.audioEnabled),
    audioRate: Math.max(0.5, Math.min(2.0, Number(prefs.audioRate || 1.0))),
    retypeEnabled: Boolean(prefs.retypeEnabled),
    retypeCount: [1, 2, 3].includes(prefs.retypeCount) ? prefs.retypeCount : 1,
    retypeMode: prefs.retypeMode === 'memory' ? 'memory' : 'copy',
    shuffle: Boolean(prefs.shuffle),
    enabledTypes: sanitizeStringArray(prefs.enabledTypes, 10, 40),
    defaultTargetType: prefs.defaultTargetType === 'minutes' ? 'minutes' : 'cards',
    defaultTargetValue: Math.max(1, Math.min(500, Math.round(prefs.defaultTargetValue || 20))),
  };
  if (prefs.audioVoice) {
    base.audioVoice = sanitizeString(prefs.audioVoice, LIMITS.AUDIO_VOICE_MAX);
  }
  return base;
}

function computeNextStreak(prev: DailyStats, addedCards: number, addedMinutes: number): DailyStats {
  const today = getTodayKey();
  const yesterdayDate = new Date();
  yesterdayDate.setDate(yesterdayDate.getDate() - 1);
  const yesterday = `${yesterdayDate.getFullYear()}-${String(yesterdayDate.getMonth() + 1).padStart(2, '0')}-${String(yesterdayDate.getDate()).padStart(2, '0')}`;

  let streak = prev.streak;
  if (prev.lastStudyDate === today) {
    streak = Math.max(1, prev.streak);
  } else if (prev.lastStudyDate === yesterday) {
    streak = prev.streak + 1;
  } else {
    streak = 1;
  }

  const longestStreak = Math.max(prev.longestStreak, streak);
  const todayCount = prev.todayDate === today ? prev.todayCount + addedCards : addedCards;
  const todayMinutes =
    prev.todayDate === today
      ? Number((prev.todayMinutes + addedMinutes).toFixed(2))
      : Number(addedMinutes.toFixed(2));

  return {
    streak,
    longestStreak,
    lastStudyDate: today,
    todayDate: today,
    todayCount,
    todayMinutes,
  };
}

interface StudyContextValue {
  user: User | null;
  authReady: boolean;
  syncing: boolean;
  syncError: string | null;
  sets: StudySet[];
  cardsBySet: Record<string, StudyCard[]>;
  progressBySet: Record<string, Record<string, CardProgress>>;
  sessions: StudySessionLog[];
  plant: PlantState;
  dailyStats: DailyStats;
  preferences: UserPreferences;
  localPendingMigrationCount: number;
  clearSyncError: () => void;
  loginWithGoogle: (forceRedirect?: boolean) => Promise<void>;
  logout: () => Promise<void>;
  migrateLocalSetsToCloud: () => Promise<number>;
  ensureSetLoaded: (setId: string) => Promise<void>;
  createSet: (input: { title: string; description: string; examDate?: string }) => Promise<StudySet>;
  updateSet: (setId: string, patch: { title?: string; description?: string; examDate?: string }) => Promise<void>;
  deleteSet: (setId: string) => Promise<void>;
  addCard: (setId: string, input: {
    term: string;
    definition: string;
    acceptedTerms?: string[];
    acceptedDefinitions?: string[];
    hint?: string;
    starred?: boolean;
  }) => Promise<StudyCard>;
  addCardsBulk: (setId: string, items: Array<{ term: string; definition: string; acceptedDefinitions?: string[]; hint?: string }>) => Promise<number>;
  updateCard: (setId: string, cardId: string, patch: Partial<Pick<StudyCard, 'term' | 'definition' | 'acceptedTerms' | 'acceptedDefinitions' | 'hint' | 'starred'>>) => Promise<void>;
  deleteCard: (setId: string, cardId: string) => Promise<void>;
  saveCardProgress: (progress: CardProgress) => Promise<void>;
  restartSetProgress: (setId: string) => Promise<void>;
  completeSession: (log: Omit<StudySessionLog, 'id' | 'ownerId' | 'completedAt' | 'xpEarned'>) => Promise<{ xpEarned: number; watered: boolean }>;
  updatePreferences: (patch: Partial<UserPreferences>) => Promise<void>;
  setPlantSpecies: (species: PlantSpecies) => Promise<void>;
  waterPlantNow: () => Promise<void>;
  loadSampleStarterDecks: () => Promise<void>;
  getSnapshot: () => LocalStudySnapshot;
  importBackupJson: (rawJson: string, mode: 'merge' | 'replace') => Promise<{ sets: number; cards: number }>;
}

const StudyContext = createContext<StudyContextValue | null>(null);

export function StudyProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);

  const initialLocal = useMemo(() => loadLocalSnapshot(), []);
  const [sets, setSets] = useState<StudySet[]>(initialLocal.sets);
  const [cardsBySet, setCardsBySet] = useState<Record<string, StudyCard[]>>(initialLocal.cardsBySet);
  const [progressBySet, setProgressBySet] = useState<Record<string, Record<string, CardProgress>>>(initialLocal.progressBySet);
  const [sessions, setSessions] = useState<StudySessionLog[]>(initialLocal.sessions);
  const [plant, setPlant] = useState<PlantState>(initialLocal.plant);
  const [dailyStats, setDailyStats] = useState<DailyStats>(initialLocal.dailyStats);
  const [preferences, setPreferences] = useState<UserPreferences>(initialLocal.preferences);
  const [localPendingMigrationCount, setLocalPendingMigrationCount] = useState(0);

  const loadedSetsRef = useRef<Set<string>>(new Set());
  const localCacheRef = useRef<LocalStudySnapshot>(initialLocal);

  // Keep local ref & localStorage synchronized for instant offline startup
  useEffect(() => {
    const snap: LocalStudySnapshot = {
      sets,
      cardsBySet,
      progressBySet,
      sessions,
      plant,
      dailyStats,
      preferences,
    };
    localCacheRef.current = snap;
    saveLocalSnapshot(snap);
  }, [sets, cardsBySet, progressBySet, sessions, plant, dailyStats, preferences]);

  // Apply dual-theme (.dark class on <html>)
  useEffect(() => {
    const root = document.documentElement;
    const apply = () => {
      const dark =
        preferences.theme === 'dark' ||
        (preferences.theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
      root.classList.toggle('dark', dark);
    };
    apply();
    if (preferences.theme === 'system') {
      const mq = window.matchMedia('(prefers-color-scheme: dark)');
      mq.addEventListener('change', apply);
      return () => mq.removeEventListener('change', apply);
    }
    return undefined;
  }, [preferences.theme]);

  // Complete any redirect-based Google sign-in (used on installed iPhone PWA)
  useEffect(() => {
    void consumeRedirectSignIn();
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      loadedSetsRef.current.clear();
      if (!nextUser) {
        const local = loadLocalSnapshot();
        setSets(local.sets);
        setCardsBySet(local.cardsBySet);
        setProgressBySet(local.progressBySet);
        setSessions(local.sessions);
        setPlant(local.plant);
        setDailyStats(local.dailyStats);
        setPreferences(local.preferences);
        setLocalPendingMigrationCount(0);
      }
    });
    return unsub;
  }, []);

  const ensureUserDoc = useCallback(async (u: User) => {
    const ref = doc(db, 'users', u.uid);
    try {
      const snap = await getDoc(ref);
      if (!snap.exists()) {
        const basePlant = getDefaultPlant();
        const baseStats = getDefaultDailyStats();
        const basePrefs = getDefaultPreferences();
        await setDoc(
          ref,
          stripUndefined({
            ownerId: u.uid,
            displayName: sanitizeString(u.displayName, LIMITS.DISPLAY_NAME_MAX) || undefined,
            email: sanitizeString(u.email, LIMITS.EMAIL_MAX) || undefined,
            photoURL: sanitizeString(u.photoURL, LIMITS.PHOTO_URL_MAX) || undefined,
            plant: sanitizePlantPayload(basePlant),
            dailyStats: sanitizeDailyStatsPayload(baseStats),
            preferences: sanitizePreferencesPayload(basePrefs),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          }),
        );
      }
    } catch (err) {
      setSyncError('Unable to reach cloud account right now. Working offline with cached data.');
      handleFirestoreError(err, OperationType.GET, `users/${u.uid}`);
    }
  }, []);

  // Subscribe to user's profile, sets, and recent sessions when signed in
  const uid = user?.uid;
  useEffect(() => {
    if (!authReady || !uid || !user) return;
    let active = true;
    setSyncing(true);

    const localBeforeSignIn = loadLocalSnapshot();
    const guestSets = localBeforeSignIn.sets.filter((s) => s.ownerId === 'local');
    setLocalPendingMigrationCount(guestSets.length);

    void ensureUserDoc(user).catch(() => {
      // surfaced via syncError
    });

    const userRef = doc(db, 'users', uid);
    const unsubUser = onSnapshot(
      userRef,
      (snap) => {
        if (!active || !snap.exists()) return;
        const data = snap.data();
        if (data.plant) setPlant({ ...getDefaultPlant(), ...(data.plant as PlantState) });
        if (data.dailyStats) {
          const s = data.dailyStats as DailyStats;
          const today = getTodayKey();
          setDailyStats(
            s.todayDate === today
              ? { ...getDefaultDailyStats(), ...s }
              : { ...getDefaultDailyStats(), ...s, todayDate: today, todayCount: 0, todayMinutes: 0 },
          );
        }
        if (data.preferences) {
          setPreferences({ ...getDefaultPreferences(), ...(data.preferences as UserPreferences) });
        }
      },
      (error) => {
        setSyncError('Cloud profile sync paused — using cached settings.');
        handleFirestoreError(error, OperationType.GET, `users/${uid}`);
      },
    );

    const setsPath = `users/${uid}/sets`;
    const setsQuery = query(collection(db, setsPath), where('ownerId', '==', uid), limit(100));
    const unsubSets = onSnapshot(
      setsQuery,
      (snapshot) => {
        if (!active) return;
        const cloudSets: StudySet[] = snapshot.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            ownerId: String(data.ownerId ?? uid),
            title: String(data.title ?? ''),
            description: String(data.description ?? ''),
            examDate: typeof data.examDate === 'string' && data.examDate ? data.examDate : undefined,
            cardCount: Number(data.cardCount ?? 0),
            masteredCount: Number(data.masteredCount ?? 0),
            lastStudiedAt: typeof data.lastStudiedAt === 'string' ? data.lastStudiedAt : undefined,
            createdAt: toIso(data.createdAt),
            updatedAt: toIso(data.updatedAt),
          };
        });
        cloudSets.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
        setSets(cloudSets);
        setSyncing(false);
        setSyncError(null);
      },
      (error) => {
        setSyncing(false);
        setSyncError('Cloud sets sync paused — working offline.');
        handleFirestoreError(error, OperationType.LIST, setsPath);
      },
    );

    const sessPath = `users/${uid}/sessions`;
    const sessQuery = query(collection(db, sessPath), where('ownerId', '==', uid), limit(40));
    const unsubSessions = onSnapshot(
      sessQuery,
      (snapshot) => {
        if (!active) return;
        const list: StudySessionLog[] = snapshot.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            ownerId: String(data.ownerId ?? uid),
            setId: String(data.setId ?? ''),
            goal: (data.goal as StudySessionLog['goal']) ?? 'learn',
            answeredCount: Number(data.answeredCount ?? 0),
            correctCount: Number(data.correctCount ?? 0),
            bestStreak: Number(data.bestStreak ?? 0),
            xpEarned: Number(data.xpEarned ?? 0),
            durationSec: Number(data.durationSec ?? 0),
            completedAt: toIso(data.completedAt),
          };
        });
        list.sort((a, b) => b.completedAt.localeCompare(a.completedAt));
        setSessions(list);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, sessPath);
      },
    );

    return () => {
      active = false;
      unsubUser();
      unsubSets();
      unsubSessions();
    };
  }, [authReady, uid, user, ensureUserDoc]);

  // Lazy-load cards & progress for a specific set when opened or studied
  const ensureSetLoaded = useCallback(
    async (setId: string) => {
      if (!uid) return;
      if (loadedSetsRef.current.has(setId)) return;
      loadedSetsRef.current.add(setId);

      const cardsPath = `users/${uid}/sets/${setId}/cards`;
      const progPath = `users/${uid}/sets/${setId}/progress`;
      try {
        const [cardsSnap, progSnap] = await Promise.all([
          getDocs(query(collection(db, cardsPath), where('ownerId', '==', uid), limit(500))),
          getDocs(query(collection(db, progPath), where('ownerId', '==', uid), limit(500))),
        ]);

        const loadedCards: StudyCard[] = cardsSnap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            setId,
            ownerId: String(data.ownerId ?? uid),
            term: String(data.term ?? ''),
            definition: String(data.definition ?? ''),
            acceptedTerms: Array.isArray(data.acceptedTerms) ? (data.acceptedTerms as string[]) : undefined,
            acceptedDefinitions: Array.isArray(data.acceptedDefinitions) ? (data.acceptedDefinitions as string[]) : undefined,
            hint: typeof data.hint === 'string' && data.hint ? data.hint : undefined,
            starred: Boolean(data.starred),
            createdAt: toIso(data.createdAt),
            updatedAt: toIso(data.updatedAt),
          };
        });
        loadedCards.sort((a, b) => a.createdAt.localeCompare(b.createdAt));

        const loadedProg: Record<string, CardProgress> = {};
        for (const d of progSnap.docs) {
          const data = d.data();
          loadedProg[d.id] = {
            cardId: d.id,
            setId,
            ownerId: String(data.ownerId ?? uid),
            stage: (data.stage as CardProgress['stage']) ?? 'new',
            recognitionHits: Number(data.recognitionHits ?? 0),
            recallHits: Number(data.recallHits ?? 0),
            correctSessions: Array.isArray(data.correctSessions) ? (data.correctSessions as string[]) : [],
            ease: Number(data.ease ?? 2.5),
            intervalDays: Number(data.intervalDays ?? 0),
            reps: Number(data.reps ?? 0),
            lapses: Number(data.lapses ?? 0),
            dueAt: String(data.dueAt ?? new Date().toISOString()),
            lastReviewedAt: typeof data.lastReviewedAt === 'string' ? data.lastReviewedAt : undefined,
            lastOutcome: (data.lastOutcome as CardProgress['lastOutcome']) ?? 'none',
            updatedAt: toIso(data.updatedAt),
          };
        }

        setCardsBySet((prev) => ({ ...prev, [setId]: loadedCards }));
        setProgressBySet((prev) => ({ ...prev, [setId]: loadedProg }));
      } catch (err) {
        loadedSetsRef.current.delete(setId);
        handleFirestoreError(err, OperationType.LIST, cardsPath);
      }
    },
    [uid],
  );

  const persistUserPatch = useCallback(
    async (patch: { plant?: PlantState; dailyStats?: DailyStats; preferences?: UserPreferences }) => {
      if (!uid) return;
      const ref = doc(db, 'users', uid);
      const payload: Record<string, unknown> = { updatedAt: serverTimestamp() };
      if (patch.plant) payload.plant = sanitizePlantPayload(patch.plant);
      if (patch.dailyStats) payload.dailyStats = sanitizeDailyStatsPayload(patch.dailyStats);
      if (patch.preferences) payload.preferences = sanitizePreferencesPayload(patch.preferences);
      try {
        await updateDoc(ref, payload);
      } catch (err) {
        // Fallback if doc hasn't finished initial creation yet
        try {
          await setDoc(
            ref,
            stripUndefined({
              ownerId: uid,
              displayName: sanitizeString(user?.displayName, LIMITS.DISPLAY_NAME_MAX) || undefined,
              email: sanitizeString(user?.email, LIMITS.EMAIL_MAX) || undefined,
              photoURL: sanitizeString(user?.photoURL, LIMITS.PHOTO_URL_MAX) || undefined,
              plant: sanitizePlantPayload(patch.plant ?? plant),
              dailyStats: sanitizeDailyStatsPayload(patch.dailyStats ?? dailyStats),
              preferences: sanitizePreferencesPayload(patch.preferences ?? preferences),
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            }),
          );
        } catch (err2) {
          handleFirestoreError(err2, OperationType.WRITE, `users/${uid}`);
        }
        void err;
      }
    },
    [uid, user, plant, dailyStats, preferences],
  );

  const updateSetCounts = useCallback(
    async (setId: string, nextCards: StudyCard[], nextProgMap: Record<string, CardProgress>) => {
      const cardCount = nextCards.length;
      const masteredCount = nextCards.filter((c) => nextProgMap[c.id]?.stage === 'mastered').length;
      const nowIso = new Date().toISOString();
      setSets((prev) =>
        prev.map((s) => (s.id === setId ? { ...s, cardCount, masteredCount, updatedAt: nowIso } : s)),
      );
      if (uid) {
        try {
          await updateDoc(doc(db, 'users', uid, 'sets', setId), {
            cardCount,
            masteredCount,
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `users/${uid}/sets/${setId}`);
        }
      }
    },
    [uid],
  );

  const createSet = useCallback(
    async (input: { title: string; description: string; examDate?: string }): Promise<StudySet> => {
      const nowIso = new Date().toISOString();
      const setId = createId('set');
      const ownerId = uid ?? 'local';
      const title = sanitizeString(input.title, LIMITS.TITLE_MAX) || 'Untitled set';
      const description = sanitizeString(input.description, LIMITS.DESC_MAX);
      const examDate = input.examDate ? sanitizeString(input.examDate, LIMITS.EXAM_DATE_MAX) : undefined;

      const newSet: StudySet = {
        id: setId,
        ownerId,
        title,
        description,
        examDate: examDate || undefined,
        cardCount: 0,
        masteredCount: 0,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      setSets((prev) => [newSet, ...prev]);
      setCardsBySet((prev) => ({ ...prev, [setId]: [] }));
      setProgressBySet((prev) => ({ ...prev, [setId]: {} }));
      loadedSetsRef.current.add(setId);

      if (uid) {
        const path = `users/${uid}/sets/${setId}`;
        try {
          await setDoc(
            doc(db, path),
            stripUndefined({
              id: setId,
              ownerId: uid,
              title,
              description,
              examDate: examDate || undefined,
              cardCount: 0,
              masteredCount: 0,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            }),
          );
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, path);
        }
      }

      return newSet;
    },
    [uid],
  );

  const updateSet = useCallback(
    async (setId: string, patch: { title?: string; description?: string; examDate?: string }) => {
      const cleanTitle = patch.title !== undefined ? sanitizeString(patch.title, LIMITS.TITLE_MAX) || 'Untitled set' : undefined;
      const cleanDesc = patch.description !== undefined ? sanitizeString(patch.description, LIMITS.DESC_MAX) : undefined;
      const cleanExam = patch.examDate !== undefined ? sanitizeString(patch.examDate, LIMITS.EXAM_DATE_MAX) : undefined;
      const nowIso = new Date().toISOString();

      setSets((prev) =>
        prev.map((s) => {
          if (s.id !== setId) return s;
          return {
            ...s,
            title: cleanTitle ?? s.title,
            description: cleanDesc ?? s.description,
            examDate: cleanExam !== undefined ? cleanExam || undefined : s.examDate,
            updatedAt: nowIso,
          };
        }),
      );

      if (uid) {
        const path = `users/${uid}/sets/${setId}`;
        const payload: Record<string, unknown> = { updatedAt: serverTimestamp() };
        if (cleanTitle !== undefined) payload.title = cleanTitle;
        if (cleanDesc !== undefined) payload.description = cleanDesc;
        if (cleanExam !== undefined) payload.examDate = cleanExam;
        try {
          await updateDoc(doc(db, path), payload);
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, path);
        }
      }
    },
    [uid],
  );

  const deleteSet = useCallback(
    async (setId: string) => {
      const cardsToDelete = cardsBySet[setId] ?? [];
      const progsToDelete = Object.keys(progressBySet[setId] ?? {});

      setSets((prev) => prev.filter((s) => s.id !== setId));
      setCardsBySet((prev) => {
        const copy = { ...prev };
        delete copy[setId];
        return copy;
      });
      setProgressBySet((prev) => {
        const copy = { ...prev };
        delete copy[setId];
        return copy;
      });
      loadedSetsRef.current.delete(setId);

      if (uid) {
        const path = `users/${uid}/sets/${setId}`;
        try {
          const batch = writeBatch(db);
          for (const c of cardsToDelete.slice(0, 200)) {
            batch.delete(doc(db, 'users', uid, 'sets', setId, 'cards', c.id));
          }
          for (const pid of progsToDelete.slice(0, 200)) {
            batch.delete(doc(db, 'users', uid, 'sets', setId, 'progress', pid));
          }
          batch.delete(doc(db, path));
          await batch.commit();
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, path);
        }
      }
    },
    [uid, cardsBySet, progressBySet],
  );

  const addCard = useCallback(
    async (
      setId: string,
      input: {
        term: string;
        definition: string;
        acceptedTerms?: string[];
        acceptedDefinitions?: string[];
        hint?: string;
        starred?: boolean;
      },
    ): Promise<StudyCard> => {
      const nowIso = new Date().toISOString();
      const cardId = createId('card');
      const ownerId = uid ?? 'local';
      const term = sanitizeString(input.term, LIMITS.TERM_MAX);
      const definition = sanitizeString(input.definition, LIMITS.DEF_MAX);
      const acceptedTerms = sanitizeStringArray(input.acceptedTerms, LIMITS.ACCEPTED_LIST_MAX, LIMITS.ACCEPTED_ITEM_MAX);
      const acceptedDefinitions = sanitizeStringArray(input.acceptedDefinitions, LIMITS.ACCEPTED_LIST_MAX, LIMITS.ACCEPTED_ITEM_MAX);
      const hint = input.hint ? sanitizeString(input.hint, LIMITS.HINT_MAX) : undefined;

      const card: StudyCard = {
        id: cardId,
        setId,
        ownerId,
        term,
        definition,
        acceptedTerms: acceptedTerms.length ? acceptedTerms : undefined,
        acceptedDefinitions: acceptedDefinitions.length ? acceptedDefinitions : undefined,
        hint: hint || undefined,
        starred: Boolean(input.starred),
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      const nextCards = [...(cardsBySet[setId] ?? []), card];
      setCardsBySet((prev) => ({ ...prev, [setId]: nextCards }));

      if (uid) {
        const path = `users/${uid}/sets/${setId}/cards/${cardId}`;
        try {
          await setDoc(
            doc(db, path),
            stripUndefined({
              id: cardId,
              setId,
              ownerId: uid,
              term,
              definition,
              acceptedTerms: acceptedTerms.length ? acceptedTerms : undefined,
              acceptedDefinitions: acceptedDefinitions.length ? acceptedDefinitions : undefined,
              hint: hint || undefined,
              starred: Boolean(input.starred),
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            }),
          );
          await updateSetCounts(setId, nextCards, progressBySet[setId] ?? {});
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, path);
        }
      } else {
        await updateSetCounts(setId, nextCards, progressBySet[setId] ?? {});
      }

      return card;
    },
    [uid, cardsBySet, progressBySet, updateSetCounts],
  );

  const addCardsBulk = useCallback(
    async (
      setId: string,
      items: Array<{ term: string; definition: string; acceptedDefinitions?: string[]; hint?: string }>,
    ): Promise<number> => {
      const valid = items
        .map((it) => ({
          term: sanitizeString(it.term, LIMITS.TERM_MAX),
          definition: sanitizeString(it.definition, LIMITS.DEF_MAX),
          acceptedDefinitions: sanitizeStringArray(
            it.acceptedDefinitions,
            LIMITS.ACCEPTED_LIST_MAX,
            LIMITS.ACCEPTED_ITEM_MAX,
          ),
          hint: it.hint ? sanitizeString(it.hint, LIMITS.HINT_MAX) : undefined,
        }))
        .filter((it) => it.term.length > 0 && it.definition.length > 0)
        .slice(0, 400);

      if (valid.length === 0) return 0;

      const nowIso = new Date().toISOString();
      const ownerId = uid ?? 'local';
      const newCards: StudyCard[] = valid.map((it) => ({
        id: createId('card'),
        setId,
        ownerId,
        term: it.term,
        definition: it.definition,
        acceptedDefinitions: it.acceptedDefinitions.length ? it.acceptedDefinitions : undefined,
        hint: it.hint || undefined,
        starred: false,
        createdAt: nowIso,
        updatedAt: nowIso,
      }));

      const nextCards = [...(cardsBySet[setId] ?? []), ...newCards];
      setCardsBySet((prev) => ({ ...prev, [setId]: nextCards }));

      if (uid) {
        try {
          for (let i = 0; i < newCards.length; i += 400) {
            const chunk = newCards.slice(i, i + 400);
            const batch = writeBatch(db);
            for (const c of chunk) {
              batch.set(
                doc(db, 'users', uid, 'sets', setId, 'cards', c.id),
                stripUndefined({
                  id: c.id,
                  setId,
                  ownerId: uid,
                  term: c.term,
                  definition: c.definition,
                  acceptedDefinitions: c.acceptedDefinitions,
                  hint: c.hint,
                  starred: false,
                  createdAt: serverTimestamp(),
                  updatedAt: serverTimestamp(),
                }),
              );
            }
            await batch.commit();
          }
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, `users/${uid}/sets/${setId}/cards`);
        }
      }

      await updateSetCounts(setId, nextCards, progressBySet[setId] ?? {});
      return newCards.length;
    },
    [uid, cardsBySet, progressBySet, updateSetCounts],
  );

  const updateCard = useCallback(
    async (
      setId: string,
      cardId: string,
      patch: Partial<Pick<StudyCard, 'term' | 'definition' | 'acceptedTerms' | 'acceptedDefinitions' | 'hint' | 'starred'>>,
    ) => {
      const nowIso = new Date().toISOString();
      const cleanPatch: Record<string, unknown> = {};
      if (patch.term !== undefined) cleanPatch.term = sanitizeString(patch.term, LIMITS.TERM_MAX);
      if (patch.definition !== undefined) cleanPatch.definition = sanitizeString(patch.definition, LIMITS.DEF_MAX);
      if (patch.acceptedTerms !== undefined) {
        cleanPatch.acceptedTerms = sanitizeStringArray(patch.acceptedTerms, LIMITS.ACCEPTED_LIST_MAX, LIMITS.ACCEPTED_ITEM_MAX);
      }
      if (patch.acceptedDefinitions !== undefined) {
        cleanPatch.acceptedDefinitions = sanitizeStringArray(patch.acceptedDefinitions, LIMITS.ACCEPTED_LIST_MAX, LIMITS.ACCEPTED_ITEM_MAX);
      }
      if (patch.hint !== undefined) cleanPatch.hint = sanitizeString(patch.hint, LIMITS.HINT_MAX);
      if (patch.starred !== undefined) cleanPatch.starred = Boolean(patch.starred);

      setCardsBySet((prev) => ({
        ...prev,
        [setId]: (prev[setId] ?? []).map((c) =>
          c.id === cardId ? { ...c, ...cleanPatch, updatedAt: nowIso } : c,
        ),
      }));

      if (uid) {
        const path = `users/${uid}/sets/${setId}/cards/${cardId}`;
        try {
          await updateDoc(doc(db, path), { ...cleanPatch, updatedAt: serverTimestamp() });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, path);
        }
      }
    },
    [uid],
  );

  const deleteCard = useCallback(
    async (setId: string, cardId: string) => {
      const nextCards = (cardsBySet[setId] ?? []).filter((c) => c.id !== cardId);
      const nextProg = { ...(progressBySet[setId] ?? {}) };
      delete nextProg[cardId];

      setCardsBySet((prev) => ({ ...prev, [setId]: nextCards }));
      setProgressBySet((prev) => ({ ...prev, [setId]: nextProg }));

      if (uid) {
        const cardPath = `users/${uid}/sets/${setId}/cards/${cardId}`;
        try {
          await deleteDoc(doc(db, cardPath));
          await deleteDoc(doc(db, 'users', uid, 'sets', setId, 'progress', cardId)).catch(() => {
            // progress doc may not exist yet
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, cardPath);
        }
      }

      await updateSetCounts(setId, nextCards, nextProg);
    },
    [uid, cardsBySet, progressBySet, updateSetCounts],
  );

  const saveCardProgress = useCallback(
    async (progress: CardProgress) => {
      const boundedSessions = progress.correctSessions.slice(-LIMITS.CORRECT_SESSIONS_MAX);
      const sanitized: CardProgress = {
        ...progress,
        ownerId: uid ?? 'local',
        correctSessions: boundedSessions,
        ease: Math.max(1.1, Math.min(5.0, Number(progress.ease.toFixed(2)))),
        intervalDays: Math.max(0, Math.min(3650, Number(progress.intervalDays.toFixed(2)))),
        updatedAt: new Date().toISOString(),
      };

      const nextSetProg = {
        ...(progressBySet[progress.setId] ?? {}),
        [progress.cardId]: sanitized,
      };
      setProgressBySet((prev) => ({ ...prev, [progress.setId]: nextSetProg }));

      // Keep masteredCount in sync on the set card
      const setCards = cardsBySet[progress.setId] ?? [];
      const masteredCount = setCards.filter((c) => nextSetProg[c.id]?.stage === 'mastered').length;
      const prevSet = sets.find((s) => s.id === progress.setId);
      const masteredChanged = prevSet && prevSet.masteredCount !== masteredCount;

      if (masteredChanged) {
        setSets((prev) =>
          prev.map((s) => (s.id === progress.setId ? { ...s, masteredCount, updatedAt: sanitized.updatedAt } : s)),
        );
      }

      if (uid) {
        const path = `users/${uid}/sets/${progress.setId}/progress/${progress.cardId}`;
        try {
          await setDoc(
            doc(db, path),
            stripUndefined({
              cardId: sanitized.cardId,
              setId: sanitized.setId,
              ownerId: uid,
              stage: sanitized.stage,
              recognitionHits: sanitized.recognitionHits,
              recallHits: sanitized.recallHits,
              correctSessions: sanitized.correctSessions,
              ease: sanitized.ease,
              intervalDays: sanitized.intervalDays,
              reps: sanitized.reps,
              lapses: sanitized.lapses,
              dueAt: sanitizeString(sanitized.dueAt, 40),
              lastReviewedAt: sanitized.lastReviewedAt ? sanitizeString(sanitized.lastReviewedAt, 40) : undefined,
              lastOutcome: sanitized.lastOutcome,
              updatedAt: serverTimestamp(),
            }),
          );
          if (masteredChanged) {
            await updateDoc(doc(db, 'users', uid, 'sets', progress.setId), {
              masteredCount,
              updatedAt: serverTimestamp(),
            });
          }
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, path);
        }
      }
    },
    [uid, progressBySet, cardsBySet, sets],
  );

  const restartSetProgress = useCallback(
    async (setId: string) => {
      const existingProg = progressBySet[setId] ?? {};
      const cards = cardsBySet[setId] ?? [];
      const resetMap: Record<string, CardProgress> = {};
      for (const c of cards) {
        resetMap[c.id] = createInitialProgress(c.id, setId, uid ?? 'local');
      }
      setProgressBySet((prev) => ({ ...prev, [setId]: resetMap }));
      setSets((prev) =>
        prev.map((s) => (s.id === setId ? { ...s, masteredCount: 0, updatedAt: new Date().toISOString() } : s)),
      );

      if (uid) {
        try {
          const ids = Object.keys(existingProg);
          for (let i = 0; i < ids.length; i += 400) {
            const batch = writeBatch(db);
            for (const cid of ids.slice(i, i + 400)) {
              batch.delete(doc(db, 'users', uid, 'sets', setId, 'progress', cid));
            }
            await batch.commit();
          }
          await updateDoc(doc(db, 'users', uid, 'sets', setId), {
            masteredCount: 0,
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, `users/${uid}/sets/${setId}/progress`);
        }
      }
    },
    [uid, progressBySet, cardsBySet],
  );

  const completeSession = useCallback(
    async (log: Omit<StudySessionLog, 'id' | 'ownerId' | 'completedAt' | 'xpEarned'>) => {
      const nowIso = new Date().toISOString();
      const sessionId = createId('sess');
      const xpEarned = Math.max(
        5,
        log.correctCount * 8 + Math.min(40, log.bestStreak * 3) + Math.min(20, Math.floor(log.durationSec / 60) * 4),
      );

      const newLog: StudySessionLog = {
        id: sessionId,
        ownerId: uid ?? 'local',
        setId: log.setId,
        goal: log.goal,
        answeredCount: log.answeredCount,
        correctCount: log.correctCount,
        bestStreak: log.bestStreak,
        xpEarned,
        durationSec: log.durationSec,
        completedAt: nowIso,
      };

      const nextPlant: PlantState = {
        ...plant,
        xp: plant.xp + xpEarned,
        totalWaterings: plant.totalWaterings + 1,
        lastWateredAt: nowIso,
      };

      const nextStats = computeNextStreak(dailyStats, log.answeredCount, log.durationSec / 60);

      setSessions((prev) => [newLog, ...prev].slice(0, 60));
      setPlant(nextPlant);
      setDailyStats(nextStats);
      setSets((prev) =>
        prev.map((s) => (s.id === log.setId ? { ...s, lastStudiedAt: nowIso, updatedAt: nowIso } : s)),
      );

      if (uid) {
        try {
          await setDoc(doc(db, 'users', uid, 'sessions', sessionId), {
            id: sessionId,
            ownerId: uid,
            setId: sanitizeId(log.setId, 'set'),
            goal: log.goal,
            answeredCount: Math.max(0, Math.round(log.answeredCount)),
            correctCount: Math.max(0, Math.round(log.correctCount)),
            bestStreak: Math.max(0, Math.round(log.bestStreak)),
            xpEarned,
            durationSec: Math.max(0, Math.round(log.durationSec)),
            completedAt: serverTimestamp(),
          });
          await updateDoc(doc(db, 'users', uid, 'sets', log.setId), {
            lastStudiedAt: nowIso,
            updatedAt: serverTimestamp(),
          });
          await persistUserPatch({ plant: nextPlant, dailyStats: nextStats });
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, `users/${uid}/sessions/${sessionId}`);
        }
      }

      return { xpEarned, watered: true };
    },
    [uid, plant, dailyStats, persistUserPatch],
  );

  const updatePreferences = useCallback(
    async (patch: Partial<UserPreferences>) => {
      const next = { ...preferences, ...patch };
      setPreferences(next);
      if (uid) {
        await persistUserPatch({ preferences: next });
      }
    },
    [preferences, uid, persistUserPatch],
  );

  const setPlantSpecies = useCallback(
    async (species: PlantSpecies) => {
      const next = { ...plant, species };
      setPlant(next);
      if (uid) {
        await persistUserPatch({ plant: next });
      }
    },
    [plant, uid, persistUserPatch],
  );

  const waterPlantNow = useCallback(async () => {
    const nowIso = new Date().toISOString();
    const next: PlantState = {
      ...plant,
      xp: plant.xp + 2,
      totalWaterings: plant.totalWaterings + 1,
      lastWateredAt: nowIso,
    };
    setPlant(next);
    if (uid) {
      await persistUserPatch({ plant: next });
    }
  }, [plant, uid, persistUserPatch]);

  const loadSampleStarterDecks = useCallback(async () => {
    const ownerId = uid ?? 'local';
    const { sets: sampleSets, cardsBySet: sampleCards } = buildSampleDecks(ownerId);

    setSets((prev) => [...sampleSets, ...prev]);
    setCardsBySet((prev) => ({ ...prev, ...sampleCards }));
    const emptyProgUpdates: Record<string, Record<string, CardProgress>> = {};
    for (const s of sampleSets) {
      emptyProgUpdates[s.id] = {};
      loadedSetsRef.current.add(s.id);
    }
    setProgressBySet((prev) => ({ ...prev, ...emptyProgUpdates }));

    if (uid) {
      try {
        for (const s of sampleSets) {
          const batch = writeBatch(db);
          batch.set(
            doc(db, 'users', uid, 'sets', s.id),
            stripUndefined({
              id: s.id,
              ownerId: uid,
              title: s.title,
              description: s.description,
              examDate: s.examDate,
              cardCount: s.cardCount,
              masteredCount: 0,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            }),
          );
          for (const c of sampleCards[s.id]) {
            batch.set(
              doc(db, 'users', uid, 'sets', s.id, 'cards', c.id),
              stripUndefined({
                id: c.id,
                setId: s.id,
                ownerId: uid,
                term: c.term,
                definition: c.definition,
                acceptedDefinitions: c.acceptedDefinitions,
                hint: c.hint,
                starred: c.starred,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              }),
            );
          }
          await batch.commit();
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `users/${uid}/sets`);
      }
    }
  }, [uid]);

  const migrateLocalSetsToCloud = useCallback(async () => {
    if (!uid) return 0;
    const local = loadLocalSnapshot();
    const guestSets = local.sets.filter((s) => s.ownerId === 'local');
    if (guestSets.length === 0) {
      setLocalPendingMigrationCount(0);
      return 0;
    }

    let imported = 0;
    for (const s of guestSets) {
      const setId = sanitizeId(s.id, 'set');
      const cards = local.cardsBySet[s.id] ?? [];
      const progMap = local.progressBySet[s.id] ?? {};
      const batch = writeBatch(db);
      batch.set(
        doc(db, 'users', uid, 'sets', setId),
        stripUndefined({
          id: setId,
          ownerId: uid,
          title: sanitizeString(s.title, LIMITS.TITLE_MAX) || 'Untitled set',
          description: sanitizeString(s.description, LIMITS.DESC_MAX),
          examDate: s.examDate ? sanitizeString(s.examDate, LIMITS.EXAM_DATE_MAX) : undefined,
          cardCount: cards.length,
          masteredCount: Object.values(progMap).filter((p) => p.stage === 'mastered').length,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }),
      );
      for (const c of cards.slice(0, 200)) {
        const cid = sanitizeId(c.id, 'card');
        batch.set(
          doc(db, 'users', uid, 'sets', setId, 'cards', cid),
          stripUndefined({
            id: cid,
            setId,
            ownerId: uid,
            term: sanitizeString(c.term, LIMITS.TERM_MAX),
            definition: sanitizeString(c.definition, LIMITS.DEF_MAX),
            acceptedTerms: sanitizeStringArray(c.acceptedTerms, LIMITS.ACCEPTED_LIST_MAX, LIMITS.ACCEPTED_ITEM_MAX),
            acceptedDefinitions: sanitizeStringArray(c.acceptedDefinitions, LIMITS.ACCEPTED_LIST_MAX, LIMITS.ACCEPTED_ITEM_MAX),
            hint: c.hint ? sanitizeString(c.hint, LIMITS.HINT_MAX) : undefined,
            starred: Boolean(c.starred),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          }),
        );
      }
      await batch.commit();
      imported += 1;
    }
    setLocalPendingMigrationCount(0);
    return imported;
  }, [uid]);

  const loginWithGoogle = useCallback(async (forceRedirect = false) => {
    setSyncError(null);
    try {
      await signInWithGoogle({ forceRedirect });
    } catch (err) {
      const msg = (err as { message?: string })?.message ?? 'Sign-in could not be completed.';
      setSyncError(msg);
      throw err;
    }
  }, []);

  const logout = useCallback(async () => {
    await signOutUser();
  }, []);

  const getSnapshot = useCallback(() => localCacheRef.current, []);

  const importBackupJson = useCallback(
    async (rawJson: string, mode: 'merge' | 'replace') => {
      const backup = parseBackupFile(rawJson);
      const ownerId = uid ?? 'local';
      const base = mode === 'replace' ? createEmptySnapshot() : localCacheRef.current;

      const nextSetsMap = new Map<string, StudySet>(base.sets.map((s) => [s.id, s]));
      const nextCardsBySet: Record<string, StudyCard[]> = { ...base.cardsBySet };
      const nextProgBySet: Record<string, Record<string, CardProgress>> = { ...base.progressBySet };

      let totalCards = 0;
      const nowIso = new Date().toISOString();

      for (const rawSet of backup.sets) {
        const sid = sanitizeId(rawSet.id, 'set');
        const setCards = backup.cards
          .filter((c) => c.setId === rawSet.id)
          .map((c) => ({
            id: sanitizeId(c.id, 'card'),
            setId: sid,
            ownerId,
            term: sanitizeString(c.term, LIMITS.TERM_MAX),
            definition: sanitizeString(c.definition, LIMITS.DEF_MAX),
            acceptedTerms: sanitizeStringArray(c.acceptedTerms, LIMITS.ACCEPTED_LIST_MAX, LIMITS.ACCEPTED_ITEM_MAX),
            acceptedDefinitions: sanitizeStringArray(c.acceptedDefinitions, LIMITS.ACCEPTED_LIST_MAX, LIMITS.ACCEPTED_ITEM_MAX),
            hint: c.hint ? sanitizeString(c.hint, LIMITS.HINT_MAX) : undefined,
            starred: Boolean(c.starred),
            createdAt: c.createdAt || nowIso,
            updatedAt: nowIso,
          }))
          .filter((c) => c.term && c.definition);

        const setProg: Record<string, CardProgress> = {};
        for (const p of backup.progress.filter((item) => item.setId === rawSet.id)) {
          const cid = sanitizeId(p.cardId, 'card');
          setProg[cid] = {
            ...createInitialProgress(cid, sid, ownerId),
            ...p,
            cardId: cid,
            setId: sid,
            ownerId,
            correctSessions: sanitizeStringArray(p.correctSessions, LIMITS.CORRECT_SESSIONS_MAX, 80),
            updatedAt: nowIso,
          };
        }

        const masteredCount = setCards.filter((c) => setProg[c.id]?.stage === 'mastered').length;
        const cleanSet: StudySet = {
          id: sid,
          ownerId,
          title: sanitizeString(rawSet.title, LIMITS.TITLE_MAX) || 'Imported set',
          description: sanitizeString(rawSet.description, LIMITS.DESC_MAX),
          examDate: rawSet.examDate ? sanitizeString(rawSet.examDate, LIMITS.EXAM_DATE_MAX) : undefined,
          cardCount: setCards.length,
          masteredCount,
          lastStudiedAt: rawSet.lastStudiedAt,
          createdAt: rawSet.createdAt || nowIso,
          updatedAt: nowIso,
        };

        nextSetsMap.set(sid, cleanSet);
        nextCardsBySet[sid] = setCards;
        nextProgBySet[sid] = setProg;
        totalCards += setCards.length;

        if (uid) {
          const batch = writeBatch(db);
          batch.set(
            doc(db, 'users', uid, 'sets', sid),
            stripUndefined({
              id: sid,
              ownerId: uid,
              title: cleanSet.title,
              description: cleanSet.description,
              examDate: cleanSet.examDate,
              cardCount: cleanSet.cardCount,
              masteredCount: cleanSet.masteredCount,
              lastStudiedAt: cleanSet.lastStudiedAt,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            }),
          );
          for (const c of setCards.slice(0, 200)) {
            batch.set(
              doc(db, 'users', uid, 'sets', sid, 'cards', c.id),
              stripUndefined({
                id: c.id,
                setId: sid,
                ownerId: uid,
                term: c.term,
                definition: c.definition,
                acceptedTerms: c.acceptedTerms?.length ? c.acceptedTerms : undefined,
                acceptedDefinitions: c.acceptedDefinitions?.length ? c.acceptedDefinitions : undefined,
                hint: c.hint,
                starred: c.starred,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              }),
            );
          }
          for (const p of Object.values(setProg).slice(0, 200)) {
            batch.set(
              doc(db, 'users', uid, 'sets', sid, 'progress', p.cardId),
              stripUndefined({
                cardId: p.cardId,
                setId: sid,
                ownerId: uid,
                stage: p.stage,
                recognitionHits: p.recognitionHits,
                recallHits: p.recallHits,
                correctSessions: p.correctSessions,
                ease: p.ease,
                intervalDays: p.intervalDays,
                reps: p.reps,
                lapses: p.lapses,
                dueAt: p.dueAt,
                lastReviewedAt: p.lastReviewedAt,
                lastOutcome: p.lastOutcome,
                updatedAt: serverTimestamp(),
              }),
            );
          }
          await batch.commit();
        }
      }

      const nextSets = Array.from(nextSetsMap.values()).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      setSets(nextSets);
      setCardsBySet(nextCardsBySet);
      setProgressBySet(nextProgBySet);

      if (mode === 'replace') {
        setPlant(backup.plant);
        setDailyStats(backup.dailyStats);
        setPreferences(backup.preferences);
        if (uid) {
          await persistUserPatch({
            plant: backup.plant,
            dailyStats: backup.dailyStats,
            preferences: backup.preferences,
          });
        }
      }

      return { sets: backup.sets.length, cards: totalCards };
    },
    [uid, persistUserPatch],
  );

  const value = useMemo<StudyContextValue>(
    () => ({
      user,
      authReady,
      syncing,
      syncError,
      sets,
      cardsBySet,
      progressBySet,
      sessions,
      plant,
      dailyStats,
      preferences,
      localPendingMigrationCount,
      clearSyncError: () => setSyncError(null),
      loginWithGoogle,
      logout,
      migrateLocalSetsToCloud,
      ensureSetLoaded,
      createSet,
      updateSet,
      deleteSet,
      addCard,
      addCardsBulk,
      updateCard,
      deleteCard,
      saveCardProgress,
      restartSetProgress,
      completeSession,
      updatePreferences,
      setPlantSpecies,
      waterPlantNow,
      loadSampleStarterDecks,
      getSnapshot,
      importBackupJson,
    }),
    [
      user,
      authReady,
      syncing,
      syncError,
      sets,
      cardsBySet,
      progressBySet,
      sessions,
      plant,
      dailyStats,
      preferences,
      localPendingMigrationCount,
      loginWithGoogle,
      logout,
      migrateLocalSetsToCloud,
      ensureSetLoaded,
      createSet,
      updateSet,
      deleteSet,
      addCard,
      addCardsBulk,
      updateCard,
      deleteCard,
      saveCardProgress,
      restartSetProgress,
      completeSession,
      updatePreferences,
      setPlantSpecies,
      waterPlantNow,
      loadSampleStarterDecks,
      getSnapshot,
      importBackupJson,
    ],
  );

  return <StudyContext.Provider value={value}>{children}</StudyContext.Provider>;
}

export function useStudyStore() {
  const ctx = useContext(StudyContext);
  if (!ctx) {
    throw new Error('useStudyStore must be used inside StudyProvider');
  }
  return ctx;
}
