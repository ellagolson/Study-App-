import { ExtractMode, GeneratedCardDraft, ParsedSection } from './docParser';
import { auth } from './firebase';
import { LIMITS } from '../types';

const MAX_TEXT_CHARS = 120_000;
const MAX_PDF_BYTES = 7 * 1024 * 1024; // ~7 MB raw PDF -> ~9.3 MB base64

export function getGeminiProxyUrl(): string {
  const raw = (import.meta.env.VITE_GEMINI_PROXY_URL ?? '').trim();
  if (!raw) return '';
  try {
    const parsed = new URL(raw);
    const isLocalhost = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
    if (parsed.protocol === 'https:' || (parsed.protocol === 'http:' && isLocalhost)) {
      return parsed.toString().replace(/\/+$/, '');
    }
    return '';
  } catch {
    return '';
  }
}

export function isGeminiProxyConfigured(): boolean {
  return getGeminiProxyUrl().length > 0;
}

export function formatSectionsForGemini(sections: ParsedSection[]): string {
  const blocks: string[] = [];
  for (const sec of sections) {
    const parts: string[] = [`[${sec.sourceLabel}] ${sec.title}`];
    if (sec.lines.length > 0) {
      parts.push(sec.lines.join('\n'));
    }
    if (sec.notes) {
      parts.push(`Speaker notes: ${sec.notes}`);
    }
    blocks.push(parts.join('\n'));
  }
  return blocks.join('\n\n').slice(0, MAX_TEXT_CHARS);
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Could not read PDF file for Gemini upload.'));
    reader.readAsDataURL(file);
  });
}

interface GenerateWithGeminiParams {
  sections?: ParsedSection[];
  pdfFile?: File | null;
  mode: ExtractMode;
  maxCards: number;
  includeNotes: boolean;
}

interface WorkerResponseCard {
  term?: unknown;
  definition?: unknown;
  hint?: unknown;
  source?: unknown;
}

export async function generateFlashcardsWithGemini({
  sections = [],
  pdfFile,
  mode,
  maxCards,
  includeNotes,
}: GenerateWithGeminiParams): Promise<GeneratedCardDraft[]> {
  const proxyUrl = getGeminiProxyUrl();
  if (!proxyUrl) {
    throw new Error(
      'Gemini proxy URL is not configured yet. Follow cloudflare-worker/SETUP.md to connect your free Cloudflare Worker.',
    );
  }

  if (!navigator.onLine) {
    throw new Error('You are offline. Reconnect to the internet to generate flashcards with Gemini.');
  }

  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('Sign in with Google in Settings to generate flashcards with Gemini.');
  }

  const idToken = await currentUser.getIdToken();

  const payload: Record<string, unknown> = {
    mode,
    maxCards: Math.max(5, Math.min(100, Math.round(maxCards))),
    includeNotes,
  };

  if (pdfFile) {
    if (pdfFile.size > MAX_PDF_BYTES) {
      throw new Error('This PDF is over 7 MB. Please split it into smaller parts for direct Gemini reading.');
    }
    payload.pdfBase64 = await readFileAsBase64(pdfFile);
    payload.fileName = pdfFile.name;
  } else {
    const text = formatSectionsForGemini(sections);
    if (text.trim().length < 20) {
      throw new Error('Not enough readable text was found to send to Gemini.');
    }
    payload.text = text;
  }

  let response: Response;
  try {
    response = await fetch(proxyUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(payload),
    });
  } catch {
    throw new Error('Could not reach your Cloudflare Worker proxy. Check its URL and CORS settings.');
  }

  let data: { cards?: WorkerResponseCard[]; error?: string } = {};
  try {
    data = (await response.json()) as { cards?: WorkerResponseCard[]; error?: string };
  } catch {
    throw new Error(`Unexpected response from proxy (${response.status}).`);
  }

  if (!response.ok) {
    throw new Error(data.error || `Gemini generation failed (${response.status}).`);
  }

  const rawCards = Array.isArray(data.cards) ? data.cards : [];
  if (rawCards.length === 0) {
    throw new Error('Gemini did not return any flashcards for this document.');
  }

  const ts = Date.now().toString(36);
  return rawCards
    .map((item, idx): GeneratedCardDraft | null => {
      const term = String(item.term ?? '').trim().slice(0, LIMITS.TERM_MAX);
      const definition = String(item.definition ?? '').trim().slice(0, LIMITS.DEF_MAX);
      if (term.length < 2 || definition.length < 2) return null;
      const hint = includeNotes && item.hint ? String(item.hint).trim().slice(0, LIMITS.HINT_MAX) : undefined;
      const source = item.source ? String(item.source).trim().slice(0, 80) : 'Gemini AI';
      return {
        id: `ai_${ts}_${idx}`,
        term,
        definition,
        hint,
        source,
        kind: mode === 'definitions' ? 'definition' : mode === 'slides' ? 'slide' : 'sentence',
        selected: true,
      };
    })
    .filter((card): card is GeneratedCardDraft => card !== null);
}
