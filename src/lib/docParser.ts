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

