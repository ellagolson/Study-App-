/**
 * Free Cloudflare Worker proxy for Study → Gemini flashcard generation.
 *
 * Keeps GEMINI_API_KEY strictly on the server while your Study PWA stays
 * hosted statically on GitHub Pages.
 *
 * Required Worker Secret:
 *   GEMINI_API_KEY        — your Google AI Studio Gemini API key
 *
 * Optional Worker Variables (plain text):
 *   ALLOWED_ORIGINS       — comma-separated origins (default: https://ellagolson.github.io)
 *   FIREBASE_PROJECT_ID   — Firebase project ID for verifying signed-in users (default: ancient-shade-2c70r)
 *   ALLOWED_EMAIL         — optional single email lock (e.g., EllaGOlson29@gmail.com)
 *   GEMINI_MODEL          — optional model override (default: gemini-helium)
 */

const DEFAULT_ALLOWED_ORIGINS = ['https://ellagolson.github.io'];
const DEFAULT_FIREBASE_PROJECT_ID = 'ancient-shade-2c70r';
const DEFAULT_MODEL = 'gemini-helium';
const GEMINI_ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/interactions';
const GOOGLE_JWK_URL =
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';

const MAX_BODY_BYTES = 10 * 1024 * 1024; // 10 MB (covers ~7 MB PDF in base64)
const MAX_TEXT_CHARS = 120_000;
const MAX_PDF_BASE64_CHARS = 9_500_000;

let cachedJwks = null;
let cachedJwksExpiresAt = 0;

function getAllowedOrigins(env) {
  const raw = env.ALLOWED_ORIGINS;
  if (!raw || typeof raw !== 'string') return DEFAULT_ALLOWED_ORIGINS;
  const list = raw
    .split(',')
    .map((s) => s.trim().replace(/\/+$/, ''))
    .filter(Boolean);
  return list.length > 0 ? list : DEFAULT_ALLOWED_ORIGINS;
}

function buildCorsHeaders(origin, allowedOrigins) {
  const headers = {
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
  if (origin && allowedOrigins.includes(origin)) {
    headers['Access-Control-Allow-Origin'] = origin;
  }
  return headers;
}

function jsonResponse(payload, status, corsHeaders) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...corsHeaders,
    },
  });
}

function base64UrlToUint8Array(str) {
  const base64 = str.replace(/-/g, '+').replace(/_/g, '/');
  const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function decodeBase64UrlJson(str) {
  const bytes = base64UrlToUint8Array(str);
  return JSON.parse(new TextDecoder().decode(bytes));
}

async function getGoogleJwks() {
  const now = Date.now();
  if (cachedJwks && now < cachedJwksExpiresAt) {
    return cachedJwks;
  }
  const res = await fetch(GOOGLE_JWK_URL);
  if (!res.ok) {
    throw new Error('Could not fetch Google signing keys to verify user token.');
  }
  const data = await res.json();
  cachedJwks = data.keys || [];
  // Respect cache-control max-age if present, default 1 hour
  const cacheControl = res.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeMs = maxAgeMatch ? Math.min(Number(maxAgeMatch[1]), 6 * 3600) * 1000 : 3600 * 1000;
  cachedJwksExpiresAt = now + maxAgeMs;
  return cachedJwks;
}

async function verifyFirebaseIdToken(token, projectId) {
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed sign-in token.');
  }

  const header = decodeBase64UrlJson(parts[0]);
  const payload = decodeBase64UrlJson(parts[1]);

  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Unsupported sign-in token format.');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    throw new Error('Your sign-in session expired. Please sign in again.');
  }
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) {
    throw new Error('Invalid token issued-at timestamp.');
  }
  if (payload.aud !== projectId) {
    throw new Error('Sign-in token is for a different Firebase project.');
  }
  if (payload.iss !== `https://securetoken.google.com/${projectId}`) {
    throw new Error('Sign-in token issuer mismatch.');
  }
  if (!payload.sub || typeof payload.sub !== 'string') {
    throw new Error('Sign-in token missing user ID.');
  }

  const jwks = await getGoogleJwks();
  const jwk = jwks.find((k) => k.kid === header.kid);
  if (!jwk) {
    throw new Error('Could not match sign-in token signing key.');
  }

  const cryptoKey = await crypto.subtle.importKey(
    'jwk',
    jwk,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['verify'],
  );

  const signedData = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
  const signature = base64UrlToUint8Array(parts[2]);
  const valid = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', cryptoKey, signature, signedData);
  if (!valid) {
    throw new Error('Invalid sign-in token signature.');
  }

  return payload;
}

function buildFlashcardSchema() {
  return {
    type: 'object',
    properties: {
      cards: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            term: {
              type: 'string',
              description: 'Concise concept, vocabulary word, or short question (max 140 chars).',
            },
            definition: {
              type: 'string',
              description: 'Clear, accurate, testable answer or definition (max 500 chars).',
            },
            hint: {
              type: 'string',
              description: 'Optional brief memory cue or speaker note context (max 200 chars).',
            },
            source: {
              type: 'string',
              description: 'Slide number, page number, or section label where the concept came from.',
            },
          },
          required: ['term', 'definition'],
        },
      },
    },
    required: ['cards'],
  };
}

function getModeInstructions(mode) {
  switch (mode) {
    case 'definitions':
      return 'Prioritize explicit terms, vocabulary words, formulas, and definitions.';
    case 'slides':
      return 'Create one high-yield recall question or summary card per key slide or section heading.';
    case 'sentences':
      return 'Focus on cause-and-effect relationships, mechanisms, and key factual claims.';
    case 'auto':
    default:
      return 'Create a balanced mix of definitions, core concepts, cause-and-effect rules, and key exam facts.';
  }
}

function extractTextFromInteractionResponse(data) {
  if (!data || typeof data !== 'object') return '';
  if (typeof data.output_text === 'string' && data.output_text.trim()) {
    return data.output_text.trim();
  }
  const steps = Array.isArray(data.steps) ? data.steps : [];
  const trailing = [];
  for (let i = steps.length - 1; i >= 0; i--) {
    const step = steps[i];
    if (step && step.type === 'model_output') {
      const content = Array.isArray(step.content) ? step.content : [];
      const text = content
        .filter((part) => part && part.type === 'text' && typeof part.text === 'string')
        .map((part) => part.text)
        .join('');
      if (text) trailing.unshift(text);
    } else if (trailing.length > 0) {
      break;
    }
  }
  return trailing.join('').trim();
}

function sanitizeCards(rawCards, maxCards, includeNotes) {
  if (!Array.isArray(rawCards)) return [];
  const seen = new Set();
  const cleaned = [];
  for (const item of rawCards) {
    if (!item || typeof item !== 'object') continue;
    const term = String(item.term || '').trim().slice(0, 1000);
    const definition = String(item.definition || '').trim().slice(0, 2000);
    if (term.length < 2 || definition.length < 2) continue;
    const key = term.toLowerCase();
    if (seen.has(key) || key === definition.toLowerCase()) continue;
    seen.add(key);

    const hint = includeNotes && item.hint ? String(item.hint).trim().slice(0, 300) : '';
    const source = item.source ? String(item.source).trim().slice(0, 80) : 'Gemini';

    cleaned.push({
      term,
      definition,
      ...(hint ? { hint } : {}),
      source,
    });
    if (cleaned.length >= maxCards) break;
  }
  return cleaned;
}

export default {
  async fetch(request, env) {
    const origin = (request.headers.get('Origin') || '').replace(/\/+$/, '');
    const allowedOrigins = getAllowedOrigins(env);
    const corsHeaders = buildCorsHeaders(origin, allowedOrigins);

    if (request.method === 'OPTIONS') {
      if (origin && !allowedOrigins.includes(origin)) {
        return new Response('Origin not allowed', { status: 403 });
      }
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    if (request.method !== 'POST') {
      return jsonResponse({ error: 'Use POST to generate flashcards.' }, 405, corsHeaders);
    }

    if (origin && !allowedOrigins.includes(origin)) {
      return jsonResponse({ error: `Origin ${origin} is not allowed.` }, 403, corsHeaders);
    }

    if (!env.GEMINI_API_KEY) {
      return jsonResponse(
        { error: 'GEMINI_API_KEY is not configured in Cloudflare Worker secrets yet.' },
        500,
        corsHeaders,
      );
    }

    // Verify signed-in Firebase user so your free Gemini quota cannot be abused
    const authHeader = request.headers.get('Authorization') || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!token) {
      return jsonResponse(
        { error: 'Please sign in with Google in Study before generating with Gemini.' },
        401,
        corsHeaders,
      );
    }

    const projectId = env.FIREBASE_PROJECT_ID || DEFAULT_FIREBASE_PROJECT_ID;
    let claims;
    try {
      claims = await verifyFirebaseIdToken(token, projectId);
    } catch (err) {
      return jsonResponse(
        { error: err instanceof Error ? err.message : 'Invalid sign-in token.' },
        401,
        corsHeaders,
      );
    }

    if (claims.email_verified !== true) {
      return jsonResponse({ error: 'Your Google email must be verified.' }, 403, corsHeaders);
    }

    if (env.ALLOWED_EMAIL) {
      const expected = String(env.ALLOWED_EMAIL).trim().toLowerCase();
      const actual = String(claims.email || '').trim().toLowerCase();
      if (expected && actual !== expected) {
        return jsonResponse(
          { error: 'This proxy is restricted to its owner account.' },
          403,
          corsHeaders,
        );
      }
    }

    // Enforce body size limit before parsing JSON
    const contentLength = Number(request.headers.get('Content-Length') || 0);
    if (contentLength > MAX_BODY_BYTES) {
      return jsonResponse(
        { error: 'Upload is too large. Please keep files under ~7 MB.' },
        413,
        corsHeaders,
      );
    }

    let bodyText;
    try {
      bodyText = await request.text();
    } catch {
      return jsonResponse({ error: 'Could not read request body.' }, 400, corsHeaders);
    }
    if (bodyText.length > MAX_BODY_BYTES) {
      return jsonResponse(
        { error: 'Upload is too large. Please keep files under ~7 MB.' },
        413,
        corsHeaders,
      );
    }

    let body;
    try {
      body = JSON.parse(bodyText);
    } catch {
      return jsonResponse({ error: 'Request body must be valid JSON.' }, 400, corsHeaders);
    }

    const mode = ['auto', 'definitions', 'slides', 'sentences'].includes(body.mode)
      ? body.mode
      : 'auto';
    const maxCards = Math.max(5, Math.min(100, Math.round(Number(body.maxCards) || 30)));
    const includeNotes = body.includeNotes !== false;

    const systemInstruction = [
      'You are an expert study coach turning lecture slides and study documents into accurate, high-yield flashcards.',
      `Return up to ${maxCards} unique flashcards in strict JSON matching the provided schema.`,
      getModeInstructions(mode),
      'Keep each "term" concise and unambiguous so it works cleanly for multiple-choice, written, and spelling recall.',
      'Keep each "definition" direct, factually faithful to the provided material, and free of filler.',
      'Skip title slides, tables of contents, copyright lines, reference lists, and page numbers.',
      includeNotes
        ? 'When speaker notes or subtle clues help recall, place a brief cue in "hint" without giving away the entire answer.'
        : 'Leave "hint" empty.',
      'Use "source" for the slide/page label (e.g., "Slide 4" or "Page 2").',
    ].join(' ');

    let inputContent;
    if (typeof body.pdfBase64 === 'string' && body.pdfBase64.trim().length > 0) {
      if (body.pdfBase64.length > MAX_PDF_BASE64_CHARS) {
        return jsonResponse(
          { error: 'PDF is too large for direct Gemini upload. Try splitting it under ~7 MB.' },
          413,
          corsHeaders,
        );
      }
      inputContent = [
        {
          type: 'document',
          mime_type: 'application/pdf',
          data: body.pdfBase64.trim(),
        },
        {
          type: 'text',
          text: `Read this PDF (${String(body.fileName || 'study document').slice(0, 120)}) and create up to ${maxCards} high-yield flashcards.`,
        },
      ];
    } else if (typeof body.text === 'string' && body.text.trim().length >= 20) {
      const trimmed = body.text.trim().slice(0, MAX_TEXT_CHARS);
      inputContent = `Create up to ${maxCards} high-yield flashcards from the following extracted slides/notes:\n\n${trimmed}`;
    } else {
      return jsonResponse(
        { error: 'Provide either extracted study text or a PDF document.' },
        400,
        corsHeaders,
      );
    }

    const geminiPayload = {
      model: env.GEMINI_MODEL || DEFAULT_MODEL,
      system_instruction: systemInstruction,
      input: inputContent,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: buildFlashcardSchema(),
      },
    };

    try {
      let geminiRes;
      for (let attempt = 0; attempt < 2; attempt++) {
        geminiRes = await fetch(GEMINI_ENDPOINT, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': env.GEMINI_API_KEY,
          },
          body: JSON.stringify(geminiPayload),
        });
        if (geminiRes.status !== 503 || attempt === 1) break;
        await new Promise((r) => setTimeout(r, 600));
      }

      const rawText = await geminiRes.text();
      if (!geminiRes.ok) {
        let message = `Gemini API error (${geminiRes.status}).`;
        try {
          const errJson = JSON.parse(rawText);
          if (errJson?.error?.message) message = errJson.error.message;
        } catch {
          // keep generic message
        }
        if (geminiRes.status === 429) {
          message = 'Gemini free-tier rate limit reached. Wait a minute and try again.';
        }
        return jsonResponse({ error: message }, geminiRes.status, corsHeaders);
      }

      const interaction = JSON.parse(rawText);
      const outputText = extractTextFromInteractionResponse(interaction);
      if (!outputText) {
        return jsonResponse(
          { error: 'Gemini returned an empty response. Try uploading a shorter section.' },
          502,
          corsHeaders,
        );
      }

      const parsedOutput = JSON.parse(outputText);
      const cards = sanitizeCards(parsedOutput.cards, maxCards, includeNotes);
      if (cards.length === 0) {
        return jsonResponse(
          { error: 'Gemini did not find any flashcards in that content.' },
          422,
          corsHeaders,
        );
      }

      return jsonResponse({ cards, model: geminiPayload.model }, 200, corsHeaders);
    } catch (err) {
      return jsonResponse(
        {
          error:
            err instanceof Error
              ? `Could not parse Gemini response: ${err.message}`
              : 'Unexpected error calling Gemini.',
        },
        502,
        corsHeaders,
      );
    }
  },
};
