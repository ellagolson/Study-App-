import JSZip from 'jszip';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { LIMITS } from '../types';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export type ExtractMode = 'auto' | 'definitions' | 'slides' | 'sentences';

export interface ParsedSection {
  title: string;
  lines: string[];
  notes?: string;
  sourceLabel: string;
}

export interface GeneratedCardDraft {
  id: string;
  term: string;
  definition: string;
  hint?: string;
  source: string;
  kind: 'definition' | 'slide' | 'sentence';
  selected: boolean;
}

export interface ParseDocumentsResult {
  sections: ParsedSection[];
  fileSummaries: Array<{ name: string; sections: number; type: string }>;
  suggestedSetTitle: string;
}

const ACCEPTED_EXTENSIONS = ['.pdf', '.pptx', '.docx', '.txt', '.md', '.csv'];

export function isSupportedDocument(file: File): boolean {
  const lower = file.name.toLowerCase();
  return ACCEPTED_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

function cleanLine(raw: string): string {
  return raw
    .replace(/\u00A0/g, ' ')
    .replace(/^[\u2022\u2023\u25E6\u2043\u2219•▪▸◦‣\-*]\s+/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function isNoiseLine(line: string): boolean {
  if (!line || line.length < 3) return true;
  if (/^\d{1,4}$/.test(line)) return true; // slide / page number
  if (/^(page|slide)\s+\d+(\s+of\s+\d+)?$/i.test(line)) return true;
  if (/^https?:\/\/\S+$/i.test(line)) return true;
  if (/^(©|copyright|all rights reserved)/i.test(line)) return true;
  if (/^(references|bibliography|table of contents|thank you|questions\??)$/i.test(line)) return true;
  return false;
}

function getSlideNumber(path: string): number {
  const match = path.match(/(\d+)\.xml$/i);
  return match ? Number(match[1]) : 9999;
}

function extractXmlTextRuns(xml: string, paragraphTag = 'a:p', textTag = 'a:t'): string[] {
  const parser = new DOMParser();
  const doc = parser.parseFromString(xml, 'application/xml');
  const paragraphs = Array.from(doc.getElementsByTagName(paragraphTag));
  const lines: string[] = [];
  for (const p of paragraphs) {
    const runs = Array.from(p.getElementsByTagName(textTag));
    const joined = runs.map((r) => r.textContent ?? '').join('').replace(/\s+/g, ' ').trim();
    if (joined) lines.push(joined);
  }
  return lines;
}

/** Parse PowerPoint (.pptx) slides + optional speaker notes */
async function parsePptx(file: File): Promise<ParsedSection[]> {
  const buffer = await file.arrayBuffer();
  const zip = await JSZip.loadAsync(buffer);
  const slidePaths = Object.keys(zip.files)
    .filter((p) => /^ppt\/slides\/slide\d+\.xml$/i.test(p))
    .sort((a, b) => getSlideNumber(a) - getSlideNumber(b));

  const sections: ParsedSection[] = [];
  for (const path of slidePaths) {
    const slideNum = getSlideNumber(path);
    const xml = await zip.files[path].async('string');
    const rawLines = extractXmlTextRuns(xml, 'a:p', 'a:t')
      .map(cleanLine)
      .filter((l) => !isNoiseLine(l));

    if (rawLines.length === 0) continue;

    let notes: string | undefined;
    const notePath = `ppt/notesSlides/notesSlide${slideNum}.xml`;
    if (zip.files[notePath]) {
      const noteXml = await zip.files[notePath].async('string');
      const noteLines = extractXmlTextRuns(noteXml, 'a:p', 'a:t')
        .map(cleanLine)
        .filter((l) => !isNoiseLine(l));
      if (noteLines.length > 0) {
        notes = noteLines.join(' ').slice(0, LIMITS.HINT_MAX);
      }
    }

    const title = rawLines[0].replace(/^#+\s*/, '');
    const body = rawLines.slice(1);
    sections.push({
      title,
      lines: body,
      notes,
      sourceLabel: `Slide ${slideNum}`,
    });
  }
  return sections;
}

/** Parse Word (.docx) document paragraphs grouped by heading */
async function parseDocx(file: File): Promise<ParsedSection[]> {
  const buffer = await file.arrayBuffer();
  const zip = await JSZip.loadAsync(buffer);
  const docFile = zip.files['word/document.xml'];
  if (!docFile) {
    throw new Error('Could not read text from this Word document.');
  }
  const xml = await docFile.async('string');
  const parser = new DOMParser();
  const doc = parser.parseFromString(xml, 'application/xml');
  const paragraphs = Array.from(doc.getElementsByTagName('w:p'));

  const sections: ParsedSection[] = [];
  let current: ParsedSection = {
    title: file.name.replace(/\.docx$/i, ''),
    lines: [],
    sourceLabel: file.name,
  };

  for (const p of paragraphs) {
    const pStyle = p.getElementsByTagName('w:pStyle')[0];
    const styleVal = pStyle?.getAttribute('w:val') ?? pStyle?.getAttribute('val') ?? '';
    const isHeading = /^(Heading|Title|Subtitle)/i.test(styleVal);

    const texts = Array.from(p.getElementsByTagName('w:t'));
    const raw = texts.map((t) => t.textContent ?? '').join('').trim();
    const cleaned = cleanLine(raw);
    if (!cleaned || isNoiseLine(cleaned)) continue;

    if (isHeading && cleaned.length <= 120) {
      if (current.lines.length > 0) sections.push(current);
      current = { title: cleaned, lines: [], sourceLabel: file.name };
    } else {
      current.lines.push(cleaned);
    }
  }
  if (current.lines.length > 0 || sections.length === 0) {
    sections.push(current);
  }
  return sections;
}

/** Parse PDF (.pdf) page by page using PDF.js with Y-position line grouping */
async function parsePdf(file: File): Promise<ParsedSection[]> {
  const buffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(buffer) });
  const pdf = await loadingTask.promise;

  const sections: ParsedSection[] = [];
  const maxPages = Math.min(pdf.numPages, 120);

  for (let p = 1; p <= maxPages; p++) {
    const page = await pdf.getPage(p);
    const content = await page.getTextContent();
    const lineBuckets: Array<{ y: number; text: string }> = [];

    for (const item of content.items) {
      if (!('str' in item) || !item.str.trim()) continue;
      const y = Array.isArray(item.transform) ? Math.round(item.transform[5] / 4) * 4 : 0;
      const prev = lineBuckets.find((b) => Math.abs(b.y - y) <= 4);
      if (prev) {
        prev.text += ` ${item.str}`;
      } else {
        lineBuckets.push({ y, text: item.str });
      }
    }

    // Sort top-to-bottom on page
    lineBuckets.sort((a, b) => b.y - a.y);
    const lines = lineBuckets.map((b) => cleanLine(b.text)).filter((l) => !isNoiseLine(l));
    if (lines.length === 0) continue;

    sections.push({
      title: lines[0].length <= 110 ? lines[0] : `Page ${p}`,
      lines: lines[0].length <= 110 ? lines.slice(1) : lines,
      sourceLabel: `Page ${p}`,
    });
  }
  return sections;
}

/** Parse plain text, Markdown, or CSV/TSV study notes */
async function parseTextFile(file: File): Promise<ParsedSection[]> {
  const raw = await file.text();
  const isCsv = /\.csv$/i.test(file.name);
  const rawLines = raw.split(/\r?\n/);

  if (isCsv) {
    return [
      {
        title: file.name.replace(/\.csv$/i, ''),
        lines: rawLines.map((l) => l.trim()).filter(Boolean),
        sourceLabel: file.name,
      },
    ];
  }

  const sections: ParsedSection[] = [];
  let current: ParsedSection = {
    title: file.name.replace(/\.(txt|md)$/i, ''),
    lines: [],
    sourceLabel: file.name,
  };

  for (const rawLine of rawLines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;
    const headingMatch = trimmed.match(/^#{1,4}\s+(.+)/);
    if (headingMatch) {
      if (current.lines.length > 0) sections.push(current);
      current = {
        title: cleanLine(headingMatch[1]),
        lines: [],
        sourceLabel: file.name,
      };
      continue;
    }
    const cleaned = cleanLine(trimmed);
    if (!isNoiseLine(cleaned)) {
      current.lines.push(cleaned);
    }
  }
  if (current.lines.length > 0) sections.push(current);
  return sections;
}

export async function parseStudyFiles(files: File[]): Promise<ParseDocumentsResult> {
  const sections: ParsedSection[] = [];
  const fileSummaries: Array<{ name: string; sections: number; type: string }> = [];

  for (const file of files) {
    const lower = file.name.toLowerCase();
    let parsed: ParsedSection[] = [];
    let type = 'Notes';

    if (lower.endsWith('.pptx')) {
      parsed = await parsePptx(file);
      type = 'Slides';
    } else if (lower.endsWith('.docx')) {
      parsed = await parseDocx(file);
      type = 'Word doc';
    } else if (lower.endsWith('.pdf')) {
      parsed = await parsePdf(file);
      type = 'PDF';
    } else if (lower.endsWith('.csv')) {
      parsed = await parseTextFile(file);
      type = 'CSV';
    } else {
      parsed = await parseTextFile(file);
      type = 'Notes';
    }

    sections.push(...parsed);
    fileSummaries.push({ name: file.name, sections: parsed.length, type });
  }

  const firstBase = files[0]?.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim() ?? 'Uploaded Study Notes';
  return {
    sections,
    fileSummaries,
    suggestedSetTitle: firstBase.slice(0, LIMITS.TITLE_MAX),
  };
}

function tryParseDefinitionLine(line: string): { term: string; definition: string } | null {
  // Markdown bold term: **Term**: Definition or **Term** - Definition
  const boldMatch = line.match(/^\*\*(.+?)\*\*\s*[:\-–—=]\s*(.{4,})$/);
  if (boldMatch) {
    return { term: boldMatch[1].trim(), definition: boldMatch[2].trim() };
  }

  // Tab-separated
  const tabIdx = line.indexOf('\t');
  if (tabIdx > 0 && tabIdx < 120) {
    const t = line.slice(0, tabIdx).trim();
    const d = line.slice(tabIdx + 1).trim();
    if (t.length >= 2 && d.length >= 2) return { term: t, definition: d };
  }

  // Colon, em-dash, en-dash, hyphen, equals
  const match = line.match(/^([^:–—=\n]{2,72}?)\s*(?::|–|—|\s-\s|\s=\s)\s*(.{6,})$/);
  if (match) {
    const term = match[1].replace(/^\*+|\*+$/g, '').trim();
    const def = match[2].trim();
    if (
      term.length >= 2 &&
      term.split(/\s+/).length <= 8 &&
      !/^(note|example|tip|warning|figure|table|step\s*\d+|slide\s*\d+|chapter\s*\d+|http)/i.test(term) &&
      def.length >= 6
    ) {
      return { term, definition: def };
    }
  }

  // Simple CSV row (exactly one comma outside quotes, short left side)
  if (line.includes(',') && !line.includes(';')) {
    const parts = line.split(',');
    if (parts.length === 2) {
      const t = parts[0].replace(/^"|"$/g, '').trim();
      const d = parts[1].replace(/^"|"$/g, '').trim();
      if (t.length >= 2 && t.length <= 70 && d.length >= 3 && t.split(/\s+/).length <= 7) {
        return { term: t, definition: d };
      }
    }
  }

  return null;
}

const DEFINITIONAL_PATTERNS = [
  /^([A-Z][A-Za-z0-9\s\-()\/]{1,55}?)\s+(is defined as|refers to|is the process of|is a type of|is responsible for|means|consists of|is when|causes|occurs when|are characterized by)\s+(.{8,240})/i,
];

function tryParseDefinitionalSentence(line: string): { term: string; definition: string } | null {
  const sentences = line.split(/(?<=[.!?])\s+/);
  for (const s of sentences) {
    const clean = s.trim();
    if (clean.length < 18 || clean.length > 280) continue;
    for (const pat of DEFINITIONAL_PATTERNS) {
      const m = clean.match(pat);
      if (m) {
        const term = m[1].trim();
        const phrase = m[2].trim();
        const rest = m[3].replace(/[.!?]+$/, '').trim();
        if (
          term.split(/\s+/).length <= 6 &&
          !/^(it|this|that|they|these|those|he|she|we|you|there|here|which|what|who|some|many)$/i.test(term)
        ) {
          return {
            term,
            definition: `${phrase.charAt(0).toUpperCase()}${phrase.slice(1)} ${rest}`,
          };
        }
      }
    }
  }
  return null;
}

function makeDraftId(idx: number): string {
  return `draft_${Date.now().toString(36)}_${idx}`;
}

export function generateFlashcardsFromSections(
  sections: ParsedSection[],
  options: {
    mode: ExtractMode;
    maxCards: number;
    includeNotesAsHints: boolean;
  },
): GeneratedCardDraft[] {
  const drafts: GeneratedCardDraft[] = [];
  const seenTerms = new Set<string>();
  let idx = 0;

  const pushCard = (
    termRaw: string,
    defRaw: string,
    source: string,
    kind: GeneratedCardDraft['kind'],
    notes?: string,
  ) => {
    const term = termRaw.replace(/^\*+|\*+$/g, '').trim().slice(0, LIMITS.TERM_MAX);
    const definition = defRaw.trim().slice(0, LIMITS.DEF_MAX);
    if (term.length < 2 || definition.length < 3) return;
    const key = term.toLowerCase();
    if (seenTerms.has(key)) return;
    if (term.toLowerCase() === definition.toLowerCase()) return;
    seenTerms.add(key);
    drafts.push({
      id: makeDraftId(idx++),
      term,
      definition,
      hint: options.includeNotesAsHints && notes ? notes.slice(0, LIMITS.HINT_MAX) : undefined,
      source,
      kind,
      selected: true,
    });
  };

  // Pass 1: explicit term/definition pairs
  if (options.mode === 'auto' || options.mode === 'definitions') {
    for (const sec of sections) {
      for (const line of sec.lines) {
        const hit = tryParseDefinitionLine(line);
        if (hit) {
          pushCard(hit.term, hit.definition, sec.sourceLabel, 'definition', sec.notes);
        }
      }
    }
  }

  // Pass 2: definitional sentences ("X refers to Y", "X is defined as Y")
  if (options.mode === 'auto' || options.mode === 'sentences') {
    for (const sec of sections) {
      for (const line of sec.lines) {
        const hit = tryParseDefinitionalSentence(line);
        if (hit) {
          pushCard(hit.term, hit.definition, sec.sourceLabel, 'sentence', sec.notes);
        }
      }
    }
  }

  // Pass 3: Slide / heading summary cards
  if (options.mode === 'auto' || options.mode === 'slides') {
    for (const sec of sections) {
      const meaningful = sec.lines.filter((l) => l.length >= 6);
      if (meaningful.length === 0) continue;

      const isGenericTitle = /^(page|slide)\s+\d+$/i.test(sec.title);
      if (isGenericTitle) continue;

      // In auto mode, skip creating a slide summary if this slide already yielded 2+ definition cards
      if (options.mode === 'auto') {
        const existingFromSlide = drafts.filter((d) => d.source === sec.sourceLabel).length;
        if (existingFromSlide >= 2) continue;
      }

      const summary = meaningful.slice(0, 4).join(' • ').slice(0, 420);
      const questionTerm =
        sec.title.endsWith('?') || sec.title.length > 65
          ? sec.title
          : `Key points: ${sec.title}`;
      pushCard(questionTerm, summary, sec.sourceLabel, 'slide', sec.notes);
    }
  }

  return drafts.slice(0, Math.max(1, Math.min(200, options.maxCards)));
}
