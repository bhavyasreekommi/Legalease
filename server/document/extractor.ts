import mammoth from 'mammoth';
import { extractText } from 'unpdf';
import type { DocumentFormat, DocumentPage } from '../../shared/types';
import { preprocessText } from './chunking';
import { extractPdfWithGeminiOcr } from './ocr';

export interface ExtractionResult {
  pages: DocumentPage[];
  pageCount: number | null; // real page count for PDF only; null for DOCX/TXT
  ocrUsed: boolean;
  ocrPagesCount: number;
  ocrWarning?: string;
}

const MIN_CHARS_FOR_DIGITAL_PDF_PAGE = 40;

/**
 * Extract structured page-level text from PDF, DOCX, or TXT buffers.
 * Automatically triggers Gemini OCR only when PDF pages look scanned/image-only.
 */
export async function extractDocumentContent(
  documentId: string,
  format: DocumentFormat,
  buffer: Buffer
): Promise<ExtractionResult> {
  if (format === 'txt') {
    let raw = buffer.toString('utf8');
    // Handle replacement characters indicative of Latin-1/Windows-1252 encoding
    if (raw.includes('\uFFFD')) {
      raw = buffer.toString('latin1');
    }
    const cleaned = preprocessText(raw);
    if (!cleaned) {
      throw new Error('The TXT file contains no extractable text.');
    }
    return {
      pages: [
        {
          id: `${documentId}-pg-1`,
          documentId,
          pageNumber: 1,
          text: cleaned,
          ocrUsed: false,
          charCount: cleaned.length,
        },
      ],
      pageCount: null,
      ocrUsed: false,
      ocrPagesCount: 0,
    };
  }

  if (format === 'docx') {
    let result: { value: string };
    try {
      result = await mammoth.extractRawText({ buffer });
    } catch {
      throw new Error('Could not parse DOCX file. The file may be corrupted or password-protected.');
    }
    const cleaned = preprocessText(result.value || '');
    if (!cleaned) {
      throw new Error('The DOCX document contains no readable text.');
    }
    return {
      pages: [
        {
          id: `${documentId}-pg-1`,
          documentId,
          pageNumber: 1,
          text: cleaned,
          ocrUsed: false,
          charCount: cleaned.length,
        },
      ],
      pageCount: null,
      ocrUsed: false,
      ocrPagesCount: 0,
    };
  }

  // PDF: page-by-page extraction via unpdf
  let pdfPagesText: string[] = [];
  let totalPages = 0;
  try {
    const uint8 = new Uint8Array(buffer);
    const extracted = await extractText(uint8, { mergePages: false });
    totalPages = extracted.totalPages || 0;
    pdfPagesText = Array.isArray(extracted.text)
      ? extracted.text
      : [String(extracted.text || '')];
  } catch {
    throw new Error('Could not open PDF file. The document may be corrupted, malformed, or encrypted.');
  }

  const pages: DocumentPage[] = [];
  let lowTextPages = 0;

  for (let i = 0; i < pdfPagesText.length; i++) {
    const cleaned = preprocessText(pdfPagesText[i] || '');
    if (cleaned.length < MIN_CHARS_FOR_DIGITAL_PDF_PAGE) {
      lowTextPages++;
    }
    pages.push({
      id: `${documentId}-pg-${i + 1}`,
      documentId,
      pageNumber: i + 1,
      text: cleaned,
      ocrUsed: false,
      charCount: cleaned.length,
    });
  }

  const totalChars = pages.reduce((sum, p) => sum + p.charCount, 0);
  let ocrUsed = false;
  let ocrPagesCount = 0;
  let ocrWarning: string | undefined;

  // Send to OCR only when the PDF appears scanned or contains significant image-only pages
  if (totalChars < MIN_CHARS_FOR_DIGITAL_PDF_PAGE * Math.max(1, pages.length) || lowTextPages > 0) {
    const ocrResult = await extractPdfWithGeminiOcr(buffer);
    if (ocrResult.warning) {
      ocrWarning = ocrResult.warning;
    }
    if (ocrResult.usedOcr && ocrResult.text) {
      ocrUsed = true;
      // Parse page markers "--- PAGE X ---" if Gemini emitted them
      const markerSplit = ocrResult.text.split(/---\s*PAGE\s+(\d+)\s*---/i);
      if (markerSplit.length > 2) {
        const ocrPageMap = new Map<number, string>();
        for (let i = 1; i < markerSplit.length; i += 2) {
          const pNum = parseInt(markerSplit[i], 10);
          const pText = preprocessText(markerSplit[i + 1] || '');
          if (!Number.isNaN(pNum) && pText) {
            ocrPageMap.set(pNum, pText);
          }
        }
        for (const p of pages) {
          if (p.charCount < MIN_CHARS_FOR_DIGITAL_PDF_PAGE && ocrPageMap.has(p.pageNumber)) {
            const replacement = ocrPageMap.get(p.pageNumber)!;
            p.text = replacement;
            p.charCount = replacement.length;
            p.ocrUsed = true;
            ocrPagesCount++;
          }
        }
        // Append any extra pages detected by OCR beyond extracted array
        if (ocrPagesCount === 0 && totalChars < MIN_CHARS_FOR_DIGITAL_PDF_PAGE) {
          pages.length = 0;
          for (const [pNum, pText] of Array.from(ocrPageMap.entries()).sort((a, b) => a[0] - b[0])) {
            pages.push({
              id: `${documentId}-pg-${pNum}`,
              documentId,
              pageNumber: pNum,
              text: pText,
              ocrUsed: true,
              charCount: pText.length,
            });
            ocrPagesCount++;
          }
        }
      } else if (totalChars < MIN_CHARS_FOR_DIGITAL_PDF_PAGE) {
        pages.length = 0;
        pages.push({
          id: `${documentId}-pg-1`,
          documentId,
          pageNumber: 1,
          text: preprocessText(ocrResult.text),
          ocrUsed: true,
          charCount: ocrResult.text.length,
        });
        ocrPagesCount = 1;
      }
    }
  }

  const finalTotalChars = pages.reduce((sum, p) => sum + p.charCount, 0);
  if (finalTotalChars === 0) {
    throw new Error(
      ocrWarning ||
        'No extractable text was found in this PDF. It may be an image-only scan or blank document.'
    );
  }

  return {
    pages,
    pageCount: totalPages || pages.length,
    ocrUsed,
    ocrPagesCount,
    ocrWarning,
  };
}
