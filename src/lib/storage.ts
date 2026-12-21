import {
  CardProgress,
  createId,
  DailyStats,
  getDefaultDailyStats,
  getDefaultPlant,
  getDefaultPreferences,
  getTodayKey,
  LIMITS,
  PlantState,
  StudyBackupFile,
  StudyCard,
  StudySessionLog,
  StudySet,
  UserPreferences,
} from '../types';

const LOCAL_STORAGE_KEY = 'study_app_local_state_v1';

export interface LocalStudySnapshot {
  sets: StudySet[];
  cardsBySet: Record<string, StudyCard[]>;
  progressBySet: Record<string, Record<string, CardProgress>>;
  sessions: StudySessionLog[];
  plant: PlantState;
  dailyStats: DailyStats;
  preferences: UserPreferences;
}

export function createEmptySnapshot(): LocalStudySnapshot {
  return {
    sets: [],
    cardsBySet: {},
    progressBySet: {},
    sessions: [],
    plant: getDefaultPlant(),
    dailyStats: getDefaultDailyStats(),
    preferences: getDefaultPreferences(),
  };
}

export function sanitizeString(raw: string | undefined | null, maxLen: number): string {
  if (!raw) return '';
  return String(raw).trim().slice(0, maxLen);
}

export function sanitizeStringArray(arr: string[] | undefined, maxItems: number, maxLen: number): string[] {
  if (!Array.isArray(arr)) return [];
  return arr
    .map((s) => sanitizeString(s, maxLen))
    .filter((s) => s.length > 0)
    .slice(0, maxItems);
}

export function sanitizeId(raw: string | undefined, prefix = 'id'): string {
  if (raw && LIMITS.ID_REGEX.test(raw) && raw.length <= LIMITS.ID_MAX) {
    return raw;
  }
  return createId(prefix);
}

export function loadLocalSnapshot(): LocalStudySnapshot {
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (!raw) return createEmptySnapshot();
    const parsed = JSON.parse(raw) as Partial<LocalStudySnapshot>;
    const today = getTodayKey();
    const baseStats = parsed.dailyStats ?? getDefaultDailyStats();
    return {
      sets: Array.isArray(parsed.sets) ? parsed.sets : [],
      cardsBySet: parsed.cardsBySet && typeof parsed.cardsBySet === 'object' ? parsed.cardsBySet : {},
      progressBySet: parsed.progressBySet && typeof parsed.progressBySet === 'object' ? parsed.progressBySet : {},
      sessions: Array.isArray(parsed.sessions) ? parsed.sessions : [],
      plant: { ...getDefaultPlant(), ...(parsed.plant ?? {}) },
      dailyStats:
        baseStats.todayDate === today
          ? { ...getDefaultDailyStats(), ...baseStats }
          : { ...getDefaultDailyStats(), ...baseStats, todayDate: today, todayCount: 0, todayMinutes: 0 },
      preferences: { ...getDefaultPreferences(), ...(parsed.preferences ?? {}) },
    };
  } catch {
    return createEmptySnapshot();
  }
}

export function saveLocalSnapshot(snapshot: LocalStudySnapshot): void {
  try {
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(snapshot));
  } catch {
    // ignore storage quota errors
  }
}

export function exportBackupJson(snapshot: LocalStudySnapshot): string {
  const cards: StudyCard[] = [];
  const progress: CardProgress[] = [];
  for (const s of snapshot.sets) {
    const setCards = snapshot.cardsBySet[s.id] ?? [];
    cards.push(...setCards);
    const setProg = snapshot.progressBySet[s.id] ?? {};
    progress.push(...Object.values(setProg));
  }
  const backup: StudyBackupFile = {
    version: 1,
    exportedAt: new Date().toISOString(),
    sets: snapshot.sets,
    cards,
    progress,
    sessions: snapshot.sessions.slice(0, 200),
    plant: snapshot.plant,
    dailyStats: snapshot.dailyStats,
    preferences: snapshot.preferences,
  };
  return JSON.stringify(backup, null, 2);
}

export function downloadBackupFile(snapshot: LocalStudySnapshot): void {
  const json = exportBackupJson(snapshot);
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `study-backup-${getTodayKey()}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function parseBackupFile(rawJson: string): StudyBackupFile {
  const parsed = JSON.parse(rawJson) as Partial<StudyBackupFile>;
  if (!parsed || !Array.isArray(parsed.sets) || !Array.isArray(parsed.cards)) {
    throw new Error('This file does not look like a valid Study backup.');
  }
  return {
    version: 1,
    exportedAt: typeof parsed.exportedAt === 'string' ? parsed.exportedAt : new Date().toISOString(),
    sets: parsed.sets,
    cards: parsed.cards,
    progress: Array.isArray(parsed.progress) ? parsed.progress : [],
    sessions: Array.isArray(parsed.sessions) ? parsed.sessions : [],
    plant: { ...getDefaultPlant(), ...(parsed.plant ?? {}) },
    dailyStats: { ...getDefaultDailyStats(), ...(parsed.dailyStats ?? {}) },
    preferences: { ...getDefaultPreferences(), ...(parsed.preferences ?? {}) },
  };
}

/** Sample starter decks loaded ONLY when the user explicitly clicks "Load sample sets" */
export function buildSampleDecks(ownerId: string): {
  sets: StudySet[];
  cardsBySet: Record<string, StudyCard[]>;
} {
  const now = new Date();
  const iso = now.toISOString();
  const inDays = (n: number) => {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + n);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };

  const bioSetId = createId('set');
  const bioCardsData: Array<{ term: string; def: string; altDef?: string[]; hint?: string; starred?: boolean }> = [
    { term: 'Mitochondria', def: 'Organelle that generates most of the cell’s ATP via cellular respiration', altDef: ['powerhouse of the cell', 'atp generator'], hint: 'Site of the citric acid cycle', starred: true },
    { term: 'Homeostasis', def: 'Maintenance of a stable internal environment despite external changes', altDef: ['internal equilibrium'] },
    { term: 'Osmosis', def: 'Diffusion of water molecules across a selectively permeable membrane', starred: true },
    { term: 'Ribosome', def: 'Cellular structure responsible for synthesizing proteins from mRNA', altDef: ['protein synthesis site'] },
    { term: 'Meiosis', def: 'Cell division producing four genetically distinct haploid gametes' },
    { term: 'Chloroplast', def: 'Plant organelle that converts light energy into chemical energy' },
    { term: 'Allosteric inhibition', def: 'Enzyme regulation where a molecule binds away from the active site', hint: 'Changes enzyme shape', starred: true },
    { term: 'Transcription', def: 'Process of copying a gene’s DNA sequence into messenger RNA' },
  ];

  const langSetId = createId('set');
  const langCardsData: Array<{ term: string; def: string; altDef?: string[]; starred?: boolean }> = [
    { term: 'La biblioteca', def: 'The library', altDef: ['library'], starred: true },
    { term: 'Aprovechar', def: 'To make the most of; to take advantage of', altDef: ['to take advantage of', 'to make the most of'] },
    { term: 'Sin embargo', def: 'However; nevertheless', altDef: ['however', 'nevertheless'], starred: true },
    { term: 'El amanecer', def: 'Sunrise; dawn', altDef: ['dawn', 'sunrise'] },
    { term: 'Recordar', def: 'To remember; to remind', altDef: ['to remember', 'to remind'] },
    { term: 'La paciencia', def: 'Patience', altDef: ['the patience'] },
  ];

  const bioSet: StudySet = {
    id: bioSetId,
    ownerId,
    title: 'Cell Biology Midterm',
    description: 'Core organelles, membrane transport, and gene expression concepts.',
    examDate: inDays(12),
    cardCount: bioCardsData.length,
    masteredCount: 0,
    createdAt: iso,
    updatedAt: iso,
  };

  const langSet: StudySet = {
    id: langSetId,
    ownerId,
    title: 'Everyday Spanish Phrases',
    description: 'High-frequency vocabulary and connector expressions for speaking practice.',
    examDate: inDays(21),
    cardCount: langCardsData.length,
    masteredCount: 0,
    createdAt: iso,
    updatedAt: iso,
  };

  const bioCards: StudyCard[] = bioCardsData.map((c) => ({
    id: createId('card'),
    setId: bioSetId,
    ownerId,
    term: c.term,
    definition: c.def,
    acceptedDefinitions: c.altDef,
    hint: c.hint,
    starred: Boolean(c.starred),
    createdAt: iso,
    updatedAt: iso,
  }));

  const langCards: StudyCard[] = langCardsData.map((c) => ({
    id: createId('card'),
    setId: langSetId,
    ownerId,
    term: c.term,
    definition: c.def,
    acceptedDefinitions: c.altDef,
    starred: Boolean(c.starred),
    createdAt: iso,
    updatedAt: iso,
  }));

  return {
    sets: [bioSet, langSet],
    cardsBySet: {
      [bioSetId]: bioCards,
      [langSetId]: langCards,
    },
  };
}
