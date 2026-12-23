import path from 'node:path';
import crypto from 'node:crypto';
import type { DocumentFormat } from '../shared/types';
import { ALLOWED_EXTENSIONS, MAX_UPLOAD_BYTES } from './config';

export interface FileValidationResult {
  valid: boolean;
  format?: DocumentFormat;
  error?: string;
  sha256?: string;
}

/**
 * Strip path traversal components and non-safe characters from filenames.
 */
export function sanitizeFilename(rawName: string): string {
  const base = path.basename(rawName || 'document.txt').replace(/[\u0000-\u001f<>:"/\\|?*]+/g, '_');
  const trimmed = base.replace(/^\.+/, '').trim();
  return trimmed.slice(0, 180) || 'document.txt';
}

/**
 * Strict containment check ensuring resolved paths remain strictly inside baseDir.
 */
export function resolveSafePath(baseDir: string, relativeName: string): string {
  if (!relativeName || relativeName.includes('..') || relativeName.includes('\0') || path.isAbsolute(relativeName)) {
    throw new Error('Invalid file path detected.');
  }
  const safeBase = path.resolve(baseDir);
  const candidate = path.resolve(safeBase, relativeName);
  if (!candidate.startsWith(safeBase + path.sep)) {
    throw new Error('Invalid file path detected.');
  }
  return candidate;
}

/**
 * Inspect magic bytes / content structure to verify the real format matches the extension.
 */
export function validateUploadedFile(
  originalName: string,
  buffer: Buffer,
  maxBytes = MAX_UPLOAD_BYTES
): FileValidationResult {
  if (!originalName || typeof originalName !== 'string') {
    return { valid: false, error: 'Missing filename.' };
  }
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    return { valid: false, error: 'The uploaded file is empty (0 bytes).' };
  }
  if (buffer.length > maxBytes) {
    return {
      valid: false,
      error: `File exceeds the ${(maxBytes / (1024 * 1024)).toFixed(0)} MB maximum upload size.`,
    };
  }

  const ext = path.extname(originalName).toLowerCase();
  if (!ALLOWED_EXTENSIONS.has(ext)) {
    return {
      valid: false,
      error: `Unsupported file format "${ext || 'unknown'}". Upload a PDF, DOCX, or TXT file.`,
    };
  }

  const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');

  if (ext === '.pdf') {
    const header = buffer.subarray(0, 1024).toString('latin1');
    if (!header.includes('%PDF-')) {
      const trimmedHead = header.trimStart().toLowerCase();
      if (trimmedHead.startsWith('<!doctype') || trimmedHead.startsWith('<html')) {
        return {
          valid: false,
          error:
            'This .pdf file contains HTML webpage data instead of a real PDF (it may have been corrupted during browser download). Please re-download using the button below or click "Load" to ingest the sample directly.',
        };
      }
      if (buffer.length >= 2 && buffer[0] === 0x50 && buffer[1] === 0x4b) {
        return {
          valid: false,
          error:
            'This file appears to be a DOCX/ZIP archive saved with a .pdf extension. Rename it to .docx or export it as a real PDF.',
        };
      }
      return {
        valid: false,
        error: 'Invalid PDF signature. This file does not appear to be a valid PDF document.',
      };
    }
    return { valid: true, format: 'pdf', sha256 };
  }

  if (ext === '.docx') {
    // DOCX files are ZIP archives starting with PK\x03\x04
    const isZip =
      buffer.length >= 4 &&
      buffer[0] === 0x50 &&
      buffer[1] === 0x4b &&
      (buffer[2] === 0x03 || buffer[2] === 0x05 || buffer[2] === 0x07) &&
      (buffer[3] === 0x04 || buffer[3] === 0x06 || buffer[3] === 0x08);
    if (!isZip) {
      const trimmedHead = buffer.subarray(0, 512).toString('latin1').trimStart().toLowerCase();
      if (trimmedHead.startsWith('<!doctype') || trimmedHead.startsWith('<html')) {
        return {
          valid: false,
          error:
            'This .docx file contains HTML webpage data instead of a real Word document. Please re-download using the button below or click "Load" to ingest the sample directly.',
        };
      }
      return {
        valid: false,
        error: 'Invalid DOCX file signature. Upload a standard Microsoft Word (.docx) document.',
      };
    }
    return { valid: true, format: 'docx', sha256 };
  }

  // .txt — reject obvious binary executables/images disguised as TXT
  const sample = buffer.subarray(0, Math.min(4096, buffer.length));
  let nullBytes = 0;
  for (let i = 0; i < sample.length; i++) {
    if (sample[i] === 0x00) nullBytes++;
  }
  if (nullBytes > 2) {
    return {
      valid: false,
      error: 'The TXT file contains binary data and cannot be processed as plain text.',
    };
  }
  const textCheck = sample.toString('utf8').trim();
  if (!textCheck && buffer.toString('utf8').trim().length === 0) {
    return { valid: false, error: 'The TXT file contains no readable text.' };
  }
  return { valid: true, format: 'txt', sha256 };
}

/**
 * Delimit untrusted document text so LLM instructions cannot be hijacked via prompt injection.
 */
export function wrapUntrustedDocumentContent(text: string, label: string): string {
  const sanitizedLabel = label.replace(/[<>]/g, '');
  const escaped = text
    .replace(/<\/document_data>/gi, '[escaped_end_tag]')
    .replace(/<document_data>/gi, '[escaped_start_tag]');
  return `<document_data source="${sanitizedLabel}">\n${escaped}\n</document_data>`;
}

/**
 * Produce a safe client-facing error message without leaking API keys or stack traces.
 */
export function toSafeErrorMessage(err: unknown): string {
  if (
    err &&
    typeof err === 'object' &&
    'name' in err &&
    (err as { name?: string }).name === 'ZodError'
  ) {
    return 'The AI response did not match the expected structure. Please try running analysis again.';
  }
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.trimStart().startsWith('[{') && raw.includes('"expected"') && raw.includes('"path"')) {
    return 'The AI response did not match the expected structure. Please try running analysis again.';
  }
  return raw
    .replace(/AIza[0-9A-Za-z_-]{20,}/g, '[REDACTED_KEY]')
    .replace(/sk-[0-9A-Za-z_-]{16,}/g, '[REDACTED_KEY]')
    .replace(/Bearer\s+[0-9A-Za-z._-]+/gi, 'Bearer [REDACTED]')
    .slice(0, 400);
}

/**
 * Derive a clean session identifier from request header to isolate documents per workspace.
 */
export function resolveSessionId(rawHeader: unknown): string {
  if (typeof rawHeader !== 'string') return 'default-workspace';
  const cleaned = rawHeader.trim().replace(/[^a-zA-Z0-9_-]/g, '');
  return cleaned.length >= 4 && cleaned.length <= 64 ? cleaned : 'default-workspace';
}
