import type { Citation, DocumentChunk, DocumentFormat } from '../../shared/types';

export interface CandidateCitation {
  chunkId?: string;
  clauseRef?: string;
  pageNumber?: number | null;
  quotedText?: string;
}

function normalizeForMatch(text: string): string {
  return text
    .toLowerCase()
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Verify in code that every cited chunk, page number, and quoted snippet actually exists
 * in the stored document chunks. Strictly flags unverified or invented citations and
 * strips page numbers from DOCX/TXT documents.
 */
export function verifyCitations(
  candidates: CandidateCitation[],
  chunks: DocumentChunk[],
  format: DocumentFormat
): Citation[] {
  const chunkMap = new Map(chunks.map((c) => [c.id, c]));
  const results: Citation[] = [];

  for (const cand of candidates) {
    let chunk = cand.chunkId ? chunkMap.get(cand.chunkId) : undefined;

    // Fallback: match by clause reference if model returned a slightly altered chunkId
    if (!chunk && cand.clauseRef) {
      const targetRef = normalizeForMatch(cand.clauseRef);
      if (targetRef) {
        chunk = chunks.find(
          (c) =>
            normalizeForMatch(c.clauseNumber) === targetRef ||
            normalizeForMatch(c.sourceLabel).includes(targetRef)
        );
      }
    }

    // Fallback: match by quoted text substring across document chunks
    const normQuote = normalizeForMatch(cand.quotedText || '');
    if (!chunk && normQuote.length >= 20) {
      chunk = chunks.find((c) => normalizeForMatch(c.text).includes(normQuote.slice(0, 60)));
    }

    if (!chunk) {
      results.push({
        chunkId: cand.chunkId || 'unknown',
        clauseRef: cand.clauseRef || 'Unmatched reference',
        sectionHeading: 'Unverified source',
        pageNumber: format === 'pdf' ? (cand.pageNumber ?? null) : null,
        sourceLabel: cand.clauseRef || 'Unverified citation',
        quotedText: (cand.quotedText || '').slice(0, 320),
        verified: false,
        verificationNote: 'Cited chunk could not be located in the indexed document source.',
      });
      continue;
    }

    // Enforce strict page citation rule: DOCX/TXT never show invented page numbers
    const realPageNumber = format === 'pdf' ? chunk.pageNumber : null;
    let pageMismatchNote: string | undefined;
    if (
      format === 'pdf' &&
      typeof cand.pageNumber === 'number' &&
      chunk.pageNumber !== null &&
      cand.pageNumber !== chunk.pageNumber
    ) {
      pageMismatchNote = `Corrected page reference from ${cand.pageNumber} to source Page ${chunk.pageNumber}.`;
    } else if (format !== 'pdf' && typeof cand.pageNumber === 'number') {
      pageMismatchNote = 'Page citation omitted because DOCX/TXT formats have no fixed pages.';
    }

    // Verify quoted text against actual chunk text
    const normChunk = normalizeForMatch(chunk.text);
    let quoteVerified = true;
    if (normQuote.length >= 12) {
      const exactMatch = normChunk.includes(normQuote);
      if (!exactMatch) {
        // Token overlap check (>= 70% of non-trivial quote words present in chunk)
        const words = normQuote.split(' ').filter((w) => w.length > 3);
        if (words.length > 0) {
          const hits = words.filter((w) => normChunk.includes(w)).length;
          quoteVerified = hits / words.length >= 0.7;
        }
      }
    }

    results.push({
      chunkId: chunk.id,
      clauseRef: chunk.clauseNumber,
      sectionHeading: chunk.sectionHeading,
      pageNumber: realPageNumber,
      sourceLabel: chunk.sourceLabel,
      quotedText: (cand.quotedText || chunk.text.slice(0, 220)).trim().slice(0, 420),
      verified: quoteVerified,
      verificationNote: !quoteVerified
        ? 'Quoted text did not closely match the indexed source text — review original clause.'
        : pageMismatchNote,
    });
  }

  return results;
}

/**
 * Verify whether a single quoted excerpt exists inside a document's text corpus.
 */
export function verifyQuoteExists(quote: string, sourceText: string): boolean {
  const normQ = normalizeForMatch(quote);
  if (!normQ) return true;
  const normS = normalizeForMatch(sourceText);
  if (normS.includes(normQ)) return true;
  const words = normQ.split(' ').filter((w) => w.length > 3);
  if (words.length === 0) return false;
  const hits = words.filter((w) => normS.includes(w)).length;
  return hits / words.length >= 0.72;
}
