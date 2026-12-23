import { getConfig, hasGeminiKey } from '../config';
import { getGeminiClient, runWithRetry } from '../ai/provider';
import { OCR_PROMPT } from '../ai/prompts';

export interface OcrResult {
  text: string;
  usedOcr: boolean;
  engine: string;
  warning?: string;
}

/**
 * Run OCR on a scanned PDF buffer using Gemini multimodal document understanding.
 * Never fabricates text when OCR is unavailable or fails.
 */
export async function extractPdfWithGeminiOcr(pdfBuffer: Buffer): Promise<OcrResult> {
  const cfg = getConfig();
  if (!hasGeminiKey(cfg)) {
    return {
      text: '',
      usedOcr: false,
      engine: 'none',
      warning:
        'This PDF appears to contain scanned images with minimal embedded text. Configure GEMINI_API_KEY in Settings > Secrets to enable multimodal OCR extraction.',
    };
  }

  // Keep payload within reasonable inline document bounds (10 MB)
  if (pdfBuffer.length > 10 * 1024 * 1024) {
    return {
      text: '',
      usedOcr: false,
      engine: 'gemini-multimodal-ocr',
      warning: 'Scanned PDF exceeds 10 MB inline OCR limit. Please upload a smaller scan or searchable PDF.',
    };
  }

  const ai = getGeminiClient();
  const base64Pdf = pdfBuffer.toString('base64');

  const responseText = await runWithRetry(async () => {
    const interaction = await ai.interactions.create({
      model: cfg.geminiModel,
      input: [
        {
          type: 'document',
          mime_type: 'application/pdf',
          data: base64Pdf,
        },
        {
          type: 'text',
          text: OCR_PROMPT,
        },
      ],
      generation_config: {
        thinking_level: 'low',
      },
      store: false,
    });
    return (interaction.output_text || '').trim();
  });

  if (!responseText) {
    return {
      text: '',
      usedOcr: true,
      engine: `gemini-ocr (${cfg.geminiModel})`,
      warning: 'OCR completed but no readable text could be extracted from the scanned pages.',
    };
  }

  return {
    text: responseText,
    usedOcr: true,
    engine: `gemini-ocr (${cfg.geminiModel})`,
  };
}
