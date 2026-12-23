import path from 'node:path';
import fs from 'node:fs';
import dotenv from 'dotenv';

dotenv.config();

export const DATA_DIR = path.resolve(process.cwd(), 'data');
export const UPLOADS_DIR = path.join(DATA_DIR, 'documents');
export const REPORTS_DIR = path.join(DATA_DIR, 'reports');
export const DB_PATH = path.join(DATA_DIR, 'legalease.sqlite');

export const MAX_UPLOAD_BYTES = 15 * 1024 * 1024; // 15 MB
export const ALLOWED_EXTENSIONS = new Set(['.pdf', '.docx', '.txt']);

export const DEFAULT_GEMINI_MODEL = 'gemini-helium';
export const DEFAULT_GEMINI_EMBEDDING_MODEL = 'gemini-embedding-2';
export const DEFAULT_OPENAI_MODEL = 'gpt-4o-mini';

export interface AppConfig {
  aiProvider: 'gemini' | 'openai';
  geminiApiKey: string;
  geminiModel: string;
  googleCloudProject: string;
  googleCloudLocation: string;
  openaiApiKey: string;
  openaiModel: string;
  port: number;
}

const UNSUPPORTED_TEXT_MODELS = new Set([
  'gemini-3.8-flash',
  'gemini-1.5-flash',
  'gemini-1.5-pro',
  'gemini-2.0-flash',
  'gemini-2.0-pro',
  'gemini-pro',
]);

export function getConfig(): AppConfig {
  const providerRaw = (process.env.AI_PROVIDER || 'gemini').trim().toLowerCase();
  const aiProvider: 'gemini' | 'openai' = providerRaw === 'openai' ? 'openai' : 'gemini';
  const rawGeminiModel = (process.env.GEMINI_MODEL || '').trim();
  const geminiModel =
    !rawGeminiModel ||
    rawGeminiModel.startsWith('MY_') ||
    UNSUPPORTED_TEXT_MODELS.has(rawGeminiModel.toLowerCase())
      ? DEFAULT_GEMINI_MODEL
      : rawGeminiModel;

  return {
    aiProvider,
    geminiApiKey: (process.env.GEMINI_API_KEY || '').trim(),
    geminiModel,
    googleCloudProject: (process.env.GOOGLE_CLOUD_PROJECT || '').trim(),
    googleCloudLocation: (process.env.GOOGLE_CLOUD_LOCATION || 'us-central1').trim(),
    openaiApiKey: (process.env.OPENAI_API_KEY || '').trim(),
    openaiModel: (process.env.OPENAI_MODEL || DEFAULT_OPENAI_MODEL).trim(),
    port: Number(process.env.PORT || 3000),
  };
}

export function ensureDataDirs(): void {
  for (const dir of [DATA_DIR, UPLOADS_DIR, REPORTS_DIR]) {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }
}

export function hasActiveAiKey(cfg = getConfig()): boolean {
  if (cfg.aiProvider === 'openai') {
    return cfg.openaiApiKey.length > 0 && !cfg.openaiApiKey.startsWith('MY_');
  }
  return cfg.geminiApiKey.length > 0 && !cfg.geminiApiKey.startsWith('MY_');
}

export function hasGeminiKey(cfg = getConfig()): boolean {
  return cfg.geminiApiKey.length > 0 && !cfg.geminiApiKey.startsWith('MY_');
}

export function hasOpenAiKey(cfg = getConfig()): boolean {
  return cfg.openaiApiKey.length > 0 && !cfg.openaiApiKey.startsWith('MY_');
}
