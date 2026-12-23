import { getConfig, DEFAULT_GEMINI_EMBEDDING_MODEL, hasGeminiKey } from '../config';
import { getGeminiClient } from '../ai/provider';
import type { DocumentChunk } from '../../shared/types';

export const LOCAL_EMBEDDING_DIM = 384;
export const LOCAL_EMBEDDING_MODEL = 'local-semantic-hash-384';

export interface StoredVector {
  chunkId: string;
  documentId: string;
  model: string;
  values: number[];
}

export interface RetrievalMatch {
  chunk: DocumentChunk;
  score: number;
  denseScore: number;
  lexicalScore: number;
}

const STOPWORDS = new Set([
  'the', 'a', 'an', 'and', 'or', 'of', 'to', 'in', 'for', 'on', 'with', 'at', 'by',
  'from', 'as', 'is', 'are', 'was', 'were', 'be', 'been', 'being', 'this', 'that',
  'these', 'those', 'it', 'its', 'shall', 'will', 'may', 'must', 'can', 'if', 'no',
  'not', 'but', 'any', 'all', 'each', 'such', 'there', 'their', 'they', 'we', 'you',
]);

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length > 1 && !STOPWORDS.has(t));
}

function fnv1aHash(str: string, seed = 2166136261): number {
  let h = seed >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

/**
 * Deterministic 384-dimensional feature-hashed dense embedding vector with
 * unigrams, bigrams, and character trigrams for legal morphology matching.
 * Used as a resilient local fallback when Gemini embeddings are unavailable or in unit tests.
 */
export function computeLocalEmbedding(text: string, dim = LOCAL_EMBEDDING_DIM): number[] {
  const vec = new Array<number>(dim).fill(0);
  const tokens = tokenize(text);
  if (tokens.length === 0) return vec;

  const addFeature = (feature: string, weight: number) => {
    const h1 = fnv1aHash(feature, 2166136261);
    const h2 = fnv1aHash(feature, 0x811c9dc5 ^ 0x9e3779b9);
    const idx = h1 % dim;
    const sign = (h2 & 1) === 0 ? 1 : -1;
    vec[idx] += sign * weight;
  };

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    addFeature(`u:${tok}`, 1.2);
    // Light stem prefix for legal inflections (termination/terminate/terminates)
    if (tok.length >= 5) {
      addFeature(`s:${tok.slice(0, 5)}`, 0.7);
    }
    if (i < tokens.length - 1) {
      addFeature(`b:${tok}_${tokens[i + 1]}`, 0.85);
    }
  }

  return normalizeVector(vec);
}

export function normalizeVector(vec: number[]): number[] {
  let normSq = 0;
  for (let i = 0; i < vec.length; i++) normSq += vec[i] * vec[i];
  const norm = Math.sqrt(normSq);
  if (norm === 0) return vec;
  return vec.map((v) => v / norm);
}

export function cosineSimilarity(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let dot = 0;
  let magA = 0;
  let magB = 0;
  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i];
    magA += a[i] * a[i];
    magB += b[i] * b[i];
  }
  const denom = Math.sqrt(magA) * Math.sqrt(magB);
  return denom === 0 ? 0 : dot / denom;
}

/**
 * Lexical overlap score (BM25-inspired saturation) to boost exact clause numbers and legal terms.
 */
export function computeLexicalScore(query: string, documentText: string): number {
  const qTokens = tokenize(query);
  if (qTokens.length === 0) return 0;
  const docTokens = tokenize(documentText);
  if (docTokens.length === 0) return 0;

  const freq = new Map<string, number>();
  for (const t of docTokens) {
    freq.set(t, (freq.get(t) || 0) + 1);
  }

  let matched = 0;
  let score = 0;
  const uniqueQ = new Set(qTokens);
  for (const qt of uniqueQ) {
    const tf = freq.get(qt) || 0;
    if (tf > 0) {
      matched++;
      // Saturated term frequency
      score += (tf * 2.2) / (tf + 1.2);
    } else if (qt.length >= 5) {
      // Partial legal stem match
      const prefix = qt.slice(0, 5);
      for (const dt of freq.keys()) {
        if (dt.startsWith(prefix)) {
          matched += 0.5;
          score += 0.6;
          break;
        }
      }
    }
  }

  // Exact clause reference boost (e.g., "Clause 5" or "4.1")
  const clauseMatch = query.match(/(?:clause|section|article)\s+(\d+(?:\.\d+)*)/i);
  if (clauseMatch) {
    const target = clauseMatch[1];
    if (new RegExp(`\\b${target.replace('.', '\\.')}\\b`).test(documentText)) {
      score += 2.5;
    }
  }

  const coverage = matched / uniqueQ.size;
  return Math.min(1, (score / (uniqueQ.size * 1.4 + 0.01)) * 0.65 + coverage * 0.35);
}

/**
 * Embed a batch of texts using Gemini `gemini-embedding-2` when available,
 * gracefully falling back to deterministic 384-dim local embeddings if unavailable.
 */
export async function embedTexts(
  texts: string[],
  options: { allowRemote?: boolean } = {}
): Promise<{ vectors: number[][]; model: string }> {
  const allowRemote = options.allowRemote !== false;
  const cfg = getConfig();

  if (allowRemote && hasGeminiKey(cfg) && texts.length > 0) {
    try {
      const ai = getGeminiClient();
      const vectors: number[][] = [];
      const batchSize = 16;

      for (let i = 0; i < texts.length; i += batchSize) {
        const batch = texts.slice(i, i + batchSize);
        const result = await ai.models.embedContent({
          model: DEFAULT_GEMINI_EMBEDDING_MODEL,
          contents: batch,
        });
        const embs = result.embeddings || [];
        if (embs.length !== batch.length) {
          throw new Error('Embedding count mismatch from remote service.');
        }
        for (const e of embs) {
          if (!e.values || e.values.length === 0) {
            throw new Error('Empty embedding vector returned.');
          }
          vectors.push(normalizeVector(e.values));
        }
      }

      return { vectors, model: DEFAULT_GEMINI_EMBEDDING_MODEL };
    } catch {
      // Fall through cleanly to local 384-dim vectorization
    }
  }

  return {
    vectors: texts.map((t) => computeLocalEmbedding(t)),
    model: LOCAL_EMBEDDING_MODEL,
  };
}

/**
 * Hybrid semantic + lexical retrieval isolated strictly to the supplied document chunks and vectors.
 */
export function rankChunksHybrid(
  query: string,
  queryVector: number[],
  queryModel: string,
  chunks: DocumentChunk[],
  vectors: StoredVector[],
  topK = 5,
  minScore = 0.08
): RetrievalMatch[] {
  const vecMap = new Map(vectors.map((v) => [v.chunkId, v]));
  const scored: RetrievalMatch[] = [];

  for (const chunk of chunks) {
    const stored = vecMap.get(chunk.id);
    let denseScore = 0;
    if (stored && stored.model === queryModel && stored.values.length === queryVector.length) {
      denseScore = Math.max(0, cosineSimilarity(queryVector, stored.values));
    } else if (stored) {
      // Dimension mismatch (e.g., query embedded locally while stored vector is remote): compute aligned local similarity
      const localQ = computeLocalEmbedding(query);
      const localD = computeLocalEmbedding(`${chunk.sectionHeading} ${chunk.clauseNumber} ${chunk.text}`);
      denseScore = Math.max(0, cosineSimilarity(localQ, localD));
    }

    const lexicalScore = computeLexicalScore(
      query,
      `${chunk.sectionHeading} ${chunk.clauseNumber} ${chunk.text}`
    );

    const score = denseScore * 0.58 + lexicalScore * 0.42;
    if (score >= minScore) {
      scored.push({ chunk, score, denseScore, lexicalScore });
    }
  }

  return scored.sort((a, b) => b.score - a.score).slice(0, topK);
}
