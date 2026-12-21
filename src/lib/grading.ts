import { GradingStrictness } from '../types';

export interface DiffToken {
  text: string;
  kind: 'match' | 'extra' | 'missing';
}

export interface GradeResult {
  correct: boolean;
  matchedAnswer: string;
  exactMatch: boolean;
  distance: number;
  note?: string;
  diffTokens: DiffToken[];
}

function stripDiacritics(input: string): string {
  return input.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function normalizeForStrictness(raw: string, strictness: GradingStrictness): string {
  let text = raw.trim().replace(/\s+/g, ' ');
  // Normalize smart quotes and curly apostrophes to straight quotes
  text = text.replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"');

  if (strictness === 'strict') {
    return text;
  }

  text = text.toLowerCase();
  // Strip common surrounding/inline punctuation in moderate & relaxed modes
  text = text.replace(/[.,!?;:"'()\[\]{}\u2026\u2013\u2014\-/\\]/g, ' ');
  text = text.replace(/\s+/g, ' ').trim();

  if (strictness === 'relaxed') {
    text = stripDiacritics(text);
    // Ignore leading English articles when longer than article itself
    text = text.replace(/^(the|a|an)\s+/i, '').trim();
  }

  return text;
}

/** Damerau-Levenshtein distance (handles substitutions, insertions, deletions, adjacent swaps) */
export function editDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;

  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + cost,
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        dp[i][j] = Math.min(dp[i][j], dp[i - 2][j - 2] + 1);
      }
    }
  }
  return dp[m][n];
}

function getAllowedTypos(targetLen: number, strictness: GradingStrictness): number {
  if (strictness === 'strict') return 0;
  if (strictness === 'moderate') {
    if (targetLen <= 4) return 0;
    if (targetLen <= 9) return 1;
    return Math.min(2, Math.floor(targetLen * 0.14));
  }
  // Relaxed
  if (targetLen <= 3) return 0;
  if (targetLen <= 6) return 1;
  return Math.min(4, Math.max(1, Math.floor(targetLen * 0.25)));
}

/** Build word-level or char-level visual diff between user input and expected answer */
export function buildDiff(input: string, target: string): DiffToken[] {
  const a = input.trim();
  const b = target.trim();
  if (!a) return b ? [{ text: b, kind: 'missing' }] : [];
  if (a === b) return [{ text: a, kind: 'match' }];

  const useChars = b.length <= 42;
  const arrA = useChars ? Array.from(a) : a.split(/\s+/);
  const arrB = useChars ? Array.from(b) : b.split(/\s+/);

  const m = arrA.length;
  const n = arrB.length;
  const lcs: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));

  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      if (arrA[i].toLowerCase() === arrB[j].toLowerCase()) {
        lcs[i][j] = 1 + lcs[i + 1][j + 1];
      } else {
        lcs[i][j] = Math.max(lcs[i + 1][j], lcs[i][j + 1]);
      }
    }
  }

  const tokens: DiffToken[] = [];
  const push = (text: string, kind: DiffToken['kind']) => {
    const val = useChars ? text : `${text} `;
    if (tokens.length > 0 && tokens[tokens.length - 1].kind === kind) {
      tokens[tokens.length - 1].text += val;
    } else {
      tokens.push({ text: val, kind });
    }
  };

  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (arrA[i].toLowerCase() === arrB[j].toLowerCase()) {
      push(arrA[i], 'match');
      i++;
      j++;
    } else if (lcs[i + 1][j] >= lcs[i][j + 1]) {
      push(arrA[i], 'extra');
      i++;
    } else {
      push(arrB[j], 'missing');
      j++;
    }
  }
  while (i < m) {
    push(arrA[i], 'extra');
    i++;
  }
  while (j < n) {
    push(arrB[j], 'missing');
    j++;
  }

  return tokens.map((t, idx) =>
    !useChars && idx === tokens.length - 1 ? { ...t, text: t.text.trimEnd() } : t,
  );
}

/**
 * Expand all accepted answers for a card side:
 * - primary value
 * - explicit accepted array
 * - semicolon-separated alternatives when present (e.g. "happy; joyful")
 */
export function expandAcceptedAnswers(primary: string, extras?: string[]): string[] {
  const candidates = new Set<string>();
  const add = (raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed) return;
    candidates.add(trimmed);
  };
  add(primary);
  if (primary.includes(';')) {
    primary.split(';').forEach(add);
  }
  (extras ?? []).forEach((item) => {
    add(item);
    if (item.includes(';')) item.split(';').forEach(add);
  });
  return Array.from(candidates);
}

export function gradeAnswer(
  userInput: string,
  primaryAnswer: string,
  acceptedExtras: string[] | undefined,
  strictness: GradingStrictness,
): GradeResult {
  const candidates = expandAcceptedAnswers(primaryAnswer, acceptedExtras);
  const trimmedInput = userInput.trim();

  if (!trimmedInput) {
    return {
      correct: false,
      matchedAnswer: primaryAnswer,
      exactMatch: false,
      distance: primaryAnswer.length,
      diffTokens: buildDiff('', primaryAnswer),
    };
  }

  let bestAnswer = primaryAnswer;
  let bestDist = Infinity;

  for (const cand of candidates) {
    // Check raw exact match first
    if (trimmedInput === cand.trim()) {
      return {
        correct: true,
        matchedAnswer: cand,
        exactMatch: true,
        distance: 0,
        diffTokens: [{ text: trimmedInput, kind: 'match' }],
      };
    }

    const normIn = normalizeForStrictness(trimmedInput, strictness);
    const normCand = normalizeForStrictness(cand, strictness);

    if (normIn === normCand) {
      return {
        correct: true,
        matchedAnswer: cand,
        exactMatch: false,
        distance: 0,
        note: strictness === 'relaxed' ? 'Accepted (relaxed grading)' : 'Accepted (minor punctuation or case ignored)',
        diffTokens: buildDiff(trimmedInput, cand),
      };
    }

    const dist = editDistance(normIn, normCand);
    if (dist < bestDist) {
      bestDist = dist;
      bestAnswer = cand;
    }

    const allowed = getAllowedTypos(normCand.length, strictness);
    if (dist <= allowed) {
      return {
        correct: true,
        matchedAnswer: cand,
        exactMatch: false,
        distance: dist,
        note: dist === 1 ? 'Accepted with 1 small typo' : `Accepted with ${dist} minor typos`,
        diffTokens: buildDiff(trimmedInput, cand),
      };
    }
  }

  return {
    correct: false,
    matchedAnswer: bestAnswer,
    exactMatch: false,
    distance: bestDist,
    diffTokens: buildDiff(trimmedInput, bestAnswer),
  };
}

export function getStrictnessSummary(strictness: GradingStrictness): string {
  switch (strictness) {
    case 'relaxed':
      return 'Forgives minor typos, accents, articles, capitals, and punctuation.';
    case 'moderate':
      return 'Allows 1 small typo on longer words; ignores capitals and punctuation.';
    case 'strict':
      return 'Requires exact spelling, capitalization, accents, and punctuation.';
  }
}
