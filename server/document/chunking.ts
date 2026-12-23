import type { DocumentChunk, DocumentFormat, DocumentPage, LegalClause } from '../../shared/types';

export interface ChunkingOptions {
  maxChunkChars?: number;
  overlapChars?: number;
}

const DEFAULT_MAX_CHUNK_CHARS = 1200;
const DEFAULT_OVERLAP_CHARS = 160;

/**
 * Clean extracted text while preserving paragraph and clause boundaries.
 */
export function preprocessText(raw: string): string {
  return raw
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/[\t\f\v]+/g, ' ')
    .replace(/\u00a0/g, ' ')
    .replace(/[ ]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/^[ \t]+|[ \t]+$/gm, '')
    .trim();
}

const CLAUSE_HEADING_PATTERNS: RegExp[] = [
  // Article I / ARTICLE 1 / Article 2: Title
  /^(ARTICLE\s+(?:[IVXLCDM]+|\d+)[.:]?\s*.*)$/i,
  // Section 4.1 / SECTION 4 - Title
  /^(SECTION\s+\d+(?:\.\d+)*[.:)\-–]?\s*.*)$/i,
  // Clause 5 / Clause 5.2
  /^(CLAUSE\s+\d+(?:\.\d+)*[.:)\-–]?\s*.*)$/i,
  // Schedule A / Appendix 1 / Exhibit B
  /^((?:SCHEDULE|APPENDIX|EXHIBIT|ANNEX)\s+[A-Z0-9]+[.:)\-–]?\s*.*)$/i,
  // Numbered legal headings: "1. Definitions", "4.1 Rent Payment", "12. Termination"
  /^(\d+(?:\.\d+){0,3}\.\s+[A-Z][^\n]{2,110})$/,
  // Standalone short ALL-CAPS legal section titles
  /^([A-Z][A-Z0-9\s&,/\-()]{3,70})$/,
];

interface DetectedHeader {
  clauseNumber: string;
  heading: string;
}

export function detectClauseHeader(line: string): DetectedHeader | null {
  const trimmed = line.trim();
  if (!trimmed || trimmed.length > 140) return null;
  // Avoid treating plain dollar amounts or full prose sentences ending with multiple clauses as headers
  if (trimmed.split(/\s+/).length > 18) return null;

  for (let i = 0; i < CLAUSE_HEADING_PATTERNS.length; i++) {
    const match = trimmed.match(CLAUSE_HEADING_PATTERNS[i]);
    if (!match) continue;
    const text = match[1].trim();

    if (i === 0) {
      const m = text.match(/^(ARTICLE\s+(?:[IVXLCDM]+|\d+))[.:)\-–]?\s*(.*)$/i);
      return {
        clauseNumber: m?.[1]?.replace(/\s+/g, ' ').trim() || text,
        heading: m?.[2]?.trim() || text,
      };
    }
    if (i === 1) {
      const m = text.match(/^(SECTION\s+\d+(?:\.\d+)*)[.:)\-–]?\s*(.*)$/i);
      return {
        clauseNumber: m?.[1]?.trim() || text,
        heading: m?.[2]?.trim() || text,
      };
    }
    if (i === 2) {
      const m = text.match(/^(CLAUSE\s+\d+(?:\.\d+)*)[.:)\-–]?\s*(.*)$/i);
      return {
        clauseNumber: m?.[1]?.trim() || text,
        heading: m?.[2]?.trim() || text,
      };
    }
    if (i === 3) {
      const m = text.match(/^((?:SCHEDULE|APPENDIX|EXHIBIT|ANNEX)\s+[A-Z0-9]+)[.:)\-–]?\s*(.*)$/i);
      return {
        clauseNumber: m?.[1]?.trim() || text,
        heading: m?.[2]?.trim() || text,
      };
    }
    if (i === 4) {
      const m = text.match(/^(\d+(?:\.\d+){0,3})\.\s+(.*)$/);
      if (m) {
        return { clauseNumber: `Clause ${m[1]}`, heading: m[2].trim() };
      }
    }
    if (i === 5) {
      // Require at least 2 letters and avoid acronyms like "LLC"
      const alphaCount = (text.match(/[A-Z]/g) || []).length;
      if (alphaCount >= 5 && !/^(LLC|INC|LTD|USA|USD|EUR|GBP|PAGE\s+\d+)$/i.test(text)) {
        return { clauseNumber: '', heading: toTitleCase(text) };
      }
    }
  }
  return null;
}

function toTitleCase(str: string): string {
  return str
    .toLowerCase()
    .replace(/\b([a-z])/g, (c) => c.toUpperCase())
    .trim();
}

export function buildSourceLabel(
  format: DocumentFormat,
  pageNumber: number | null,
  clauseNumber: string,
  sectionHeading: string
): string {
  const refPart = clauseNumber || sectionHeading || 'General Provision';
  if (format === 'pdf' && pageNumber !== null && pageNumber > 0) {
    return `Page ${pageNumber} · ${refPart}`;
  }
  // DOCX/TXT never invent page numbers
  const sectionLabel = sectionHeading && sectionHeading !== refPart ? `${sectionHeading} · ` : '';
  return `${sectionLabel}${refPart}`;
}

/**
 * Segment extracted pages into clause-aware LegalClause records.
 * PDF preserves real page numbers; DOCX/TXT always set pageNumber = null.
 */
export function segmentClauses(
  documentId: string,
  format: DocumentFormat,
  pages: DocumentPage[]
): LegalClause[] {
  const clauses: LegalClause[] = [];
  let activeClause: {
    clauseNumber: string;
    sectionHeading: string;
    pageNumber: number | null;
    lines: string[];
  } | null = null;

  let sectionCounter = 0;

  const flush = () => {
    if (!activeClause) return;
    const text = preprocessText(activeClause.lines.join('\n'));
    if (!text) {
      activeClause = null;
      return;
    }
    sectionCounter++;
    const clauseNum =
      activeClause.clauseNumber || (sectionCounter === 1 ? 'Preamble' : `Section ${sectionCounter}`);
    const heading = activeClause.sectionHeading || clauseNum;
    const pageNum = format === 'pdf' ? activeClause.pageNumber : null;

    clauses.push({
      id: `${documentId}-cl-${sectionCounter}`,
      documentId,
      clauseIndex: sectionCounter,
      clauseNumber: clauseNum,
      sectionHeading: heading,
      pageNumber: pageNum,
      originalText: text,
      sourceLabel: buildSourceLabel(format, pageNum, clauseNum, heading),
    });
    activeClause = null;
  };

  for (const page of pages) {
    const cleanedPageText = preprocessText(page.text);
    if (!cleanedPageText) continue;

    const lines = cleanedPageText.split('\n');
    const pageNum = format === 'pdf' ? page.pageNumber : null;

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) {
        if (activeClause) activeClause.lines.push('');
        continue;
      }

      const header = detectClauseHeader(line);
      if (header) {
        // Avoid flushing if current clause is only a tiny preamble title with <25 chars
        const currentBodyLen = activeClause
          ? activeClause.lines.join(' ').trim().length
          : 0;
        if (activeClause && currentBodyLen >= 25) {
          flush();
        }
        if (!activeClause) {
          activeClause = {
            clauseNumber: header.clauseNumber,
            sectionHeading: header.heading || header.clauseNumber,
            pageNumber: pageNum,
            lines: [line],
          };
        } else {
          activeClause.clauseNumber = activeClause.clauseNumber || header.clauseNumber;
          activeClause.sectionHeading = activeClause.sectionHeading || header.heading;
          activeClause.lines.push(line);
        }
      } else {
        if (!activeClause) {
          activeClause = {
            clauseNumber: sectionCounter === 0 ? 'Preamble' : `Section ${sectionCounter + 1}`,
            sectionHeading: sectionCounter === 0 ? 'Document Preamble' : 'Continued Provision',
            pageNumber: pageNum,
            lines: [line],
          };
        } else {
          activeClause.lines.push(line);
        }
      }
    }
  }
  flush();

  // Fallback paragraph chunking if ambiguous structure produced only 1 giant block
  if (clauses.length === 1 && clauses[0].originalText.length > 2200) {
    const big = clauses[0];
    const paragraphs = big.originalText
      .split(/\n{2,}/)
      .map((p) => p.trim())
      .filter((p) => p.length > 0);
    if (paragraphs.length > 1) {
      return paragraphs.map((p, idx) => {
        const clauseNum = `Paragraph ${idx + 1}`;
        const pageNum = format === 'pdf' ? big.pageNumber : null;
        return {
          id: `${documentId}-cl-${idx + 1}`,
          documentId,
          clauseIndex: idx + 1,
          clauseNumber: clauseNum,
          sectionHeading: idx === 0 ? 'Opening Text' : `Section ${idx + 1}`,
          pageNumber: pageNum,
          originalText: p,
          sourceLabel: buildSourceLabel(format, pageNum, clauseNum, `Section ${idx + 1}`),
        };
      });
    }
  }

  return clauses;
}

/**
 * Split clauses into embedding-safe DocumentChunks without merging unrelated clauses
 * or splitting short clauses. Preserves pageNumber=null strictly for DOCX/TXT.
 */
export function buildChunksFromClauses(
  documentId: string,
  format: DocumentFormat,
  clauses: LegalClause[],
  options: ChunkingOptions = {}
): DocumentChunk[] {
  const maxChars = options.maxChunkChars ?? DEFAULT_MAX_CHUNK_CHARS;
  const overlapChars = options.overlapChars ?? DEFAULT_OVERLAP_CHARS;
  const chunks: DocumentChunk[] = [];
  let chunkIndex = 0;

  for (const clause of clauses) {
    const pageNum = format === 'pdf' ? clause.pageNumber : null;

    if (clause.originalText.length <= maxChars) {
      chunkIndex++;
      chunks.push({
        id: `${documentId}-ch-${chunkIndex}`,
        documentId,
        clauseId: clause.id,
        chunkIndex,
        clauseNumber: clause.clauseNumber,
        sectionHeading: clause.sectionHeading,
        pageNumber: pageNum,
        sourceLabel: buildSourceLabel(format, pageNum, clause.clauseNumber, clause.sectionHeading),
        text: clause.originalText,
      });
      continue;
    }

    // Split oversized clause cleanly at sentence/word boundaries with overlap
    let start = 0;
    let part = 0;
    while (start < clause.originalText.length) {
      let end = Math.min(start + maxChars, clause.originalText.length);
      if (end < clause.originalText.length) {
        const sentenceBreak = clause.originalText.lastIndexOf('. ', end);
        const newlineBreak = clause.originalText.lastIndexOf('\n', end);
        const spaceBreak = clause.originalText.lastIndexOf(' ', end);
        const best = Math.max(sentenceBreak, newlineBreak);
        if (best > start + maxChars * 0.5) {
          end = best + 1;
        } else if (spaceBreak > start + maxChars * 0.5) {
          end = spaceBreak;
        }
      }

      const slice = clause.originalText.slice(start, end).trim();
      if (slice.length > 0) {
        chunkIndex++;
        part++;
        const partLabel = `${clause.clauseNumber} (Part ${part})`;
        chunks.push({
          id: `${documentId}-ch-${chunkIndex}`,
          documentId,
          clauseId: clause.id,
          chunkIndex,
          clauseNumber: clause.clauseNumber,
          sectionHeading: clause.sectionHeading,
          pageNumber: pageNum,
          sourceLabel: buildSourceLabel(format, pageNum, partLabel, clause.sectionHeading),
          text: slice,
        });
      }

      if (end >= clause.originalText.length) break;
      start = Math.max(end - overlapChars, start + 1);
    }
  }

  return chunks;
}
