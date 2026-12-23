import { z } from 'zod';
import {
  RISK_CATEGORIES,
  type ChatMessage,
  type Citation,
  type DocumentAnalysis,
  type DocumentChunk,
  type DocumentFormat,
  type LegalClause,
  type RiskCategory,
  type RiskSeverity,
} from '../../shared/types';
import { wrapUntrustedDocumentContent } from '../security';
import { verifyCitations } from '../rag/citations';
import {
  FULL_ANALYSIS_SYSTEM_PROMPT,
  PROMPT_VERSIONS,
  QA_SYSTEM_PROMPT,
} from './prompts';
import { generateStructuredJson, parseJsonSafely } from './provider';
import type { RetrievalMatch } from '../rag/vectorStore';

const coerceString = (fallback = '') =>
  z.preprocess((val) => {
    if (val === null || val === undefined) return fallback;
    if (typeof val === 'string') return val;
    if (typeof val === 'number' || typeof val === 'boolean') return String(val);
    return fallback;
  }, z.string());

const coerceNullableString = z.preprocess((val) => {
  if (val === null || val === undefined || val === false) return null;
  if (typeof val === 'boolean') return val ? 'Requires review for potential ambiguity.' : null;
  if (typeof val === 'string') {
    const trimmed = val.trim();
    return trimmed.length > 0 && trimmed.toLowerCase() !== 'none' && trimmed.toLowerCase() !== 'null'
      ? trimmed
      : null;
  }
  if (typeof val === 'number') return String(val);
  return null;
}, z.string().nullable());

const coerceStringArray = z.preprocess((val) => {
  if (Array.isArray(val)) {
    return val
      .map((item) => (typeof item === 'string' ? item.trim() : item == null ? '' : String(item).trim()))
      .filter(Boolean);
  }
  if (typeof val === 'string' && val.trim().length > 0) {
    return [val.trim()];
  }
  return [];
}, z.array(z.string()));

const coerceNullableNumber = z.preprocess((val) => {
  if (val === null || val === undefined || val === '') return null;
  if (typeof val === 'number' && Number.isFinite(val)) return Math.round(val);
  if (typeof val === 'string') {
    const parsed = Number(val.trim());
    return Number.isFinite(parsed) ? Math.round(parsed) : null;
  }
  return null;
}, z.number().nullable());

const coerceBoolean = (fallback = false) =>
  z.preprocess((val) => {
    if (typeof val === 'boolean') return val;
    if (typeof val === 'string') {
      const lc = val.trim().toLowerCase();
      if (lc === 'true' || lc === 'yes') return true;
      if (lc === 'false' || lc === 'no') return false;
    }
    return fallback;
  }, z.boolean());

const coerceObligationCategory = z.preprocess((val) => {
  const allowed = ['Obligation', 'Right', 'Payment', 'Restriction', 'Condition', 'Exception', 'Deadline'] as const;
  if (typeof val !== 'string') return 'Obligation';
  const lc = val.trim().toLowerCase();
  const exact = allowed.find((c) => c.toLowerCase() === lc);
  if (exact) return exact;
  if (lc.includes('pay') || lc.includes('fee') || lc.includes('salary') || lc.includes('deposit')) return 'Payment';
  if (lc.includes('right')) return 'Right';
  if (lc.includes('restrict') || lc.includes('confident') || lc.includes('non-compete') || lc.includes('prohibit')) return 'Restriction';
  if (lc.includes('condit')) return 'Condition';
  if (lc.includes('except') || lc.includes('carve')) return 'Exception';
  if (lc.includes('dead') || lc.includes('notice') || lc.includes('date')) return 'Deadline';
  return 'Obligation';
}, z.enum(['Obligation', 'Right', 'Payment', 'Restriction', 'Condition', 'Exception', 'Deadline']));

const coerceDeadlineType = z.preprocess((val) => {
  if (typeof val !== 'string') return 'relative';
  const lc = val.trim().toLowerCase();
  if (lc === 'explicit' || lc.includes('fixed') || lc.includes('calendar') || lc.includes('specific')) return 'explicit';
  if (lc === 'calculated' || lc.includes('comput') || lc.includes('deriv')) return 'calculated';
  return 'relative';
}, z.enum(['explicit', 'relative', 'calculated']));

const coerceSeverity = z.preprocess((val) => {
  if (typeof val !== 'string') return 'Medium';
  const lc = val.trim().toLowerCase();
  if (lc === 'high' || lc === 'critical' || lc === 'severe') return 'High';
  if (lc === 'medium' || lc === 'moderate') return 'Medium';
  if (lc === 'low' || lc === 'minor') return 'Low';
  if (lc.includes('info') || lc === 'none') return 'Informational';
  return 'Medium';
}, z.enum(['High', 'Medium', 'Low', 'Informational']));

const coercePriority = z.preprocess((val) => {
  if (typeof val !== 'string') return 'Medium';
  const lc = val.trim().toLowerCase();
  if (lc === 'high' || lc === 'critical' || lc === 'urgent') return 'High';
  if (lc === 'low' || lc === 'minor') return 'Low';
  return 'Medium';
}, z.enum(['High', 'Medium', 'Low']));

const coerceArray = <T extends z.ZodTypeAny>(itemSchema: T) =>
  z.preprocess((val) => (Array.isArray(val) ? val : []), z.array(itemSchema));

const QaResponseSchema = z.object({
  answer: coerceString('I could not generate an answer from the retrieved document passages.'),
  insufficientEvidence: coerceBoolean(false),
  conflictingClausesNote: coerceNullableString.optional(),
  citations: coerceArray(
    z.object({
      chunkId: coerceString(''),
      clauseRef: coerceString('').optional(),
      pageNumber: coerceNullableNumber.optional(),
      quotedText: coerceString(''),
    })
  ),
});

export const FullAnalysisSchema = z.object({
  summary: z.preprocess(
    (val) => (val && typeof val === 'object' && !Array.isArray(val) ? val : {}),
    z.object({
      documentType: coerceString('Legal Document'),
      parties: coerceStringArray,
      purpose: coerceString(''),
      governingLaw: coerceString('Not explicitly specified in the document'),
      importantTerms: coerceStringArray,
      paymentConditions: coerceStringArray,
      keyObligations: coerceStringArray,
      terminationSummary: coerceString(''),
      keyDatesSummary: coerceStringArray,
      majorClauses: coerceStringArray,
      concerns: coerceStringArray,
      jurisdictionNotice: coerceString(
        'Jurisdiction-specific enforceability requires review by a licensed attorney.'
      ),
    })
  ),
  clauseExplanations: coerceArray(
    z.object({
      clauseId: coerceString(''),
      plainExplanation: coerceString(''),
      practicalMeaning: coerceString(''),
      whoIsAffected: coerceString(''),
      actionOrResponsibility: coerceString(''),
      conditionsAndExceptions: coerceString('None explicitly stated'),
      implications: coerceString(''),
      uncertaintyFlag: coerceNullableString.optional(),
    })
  ),
  glossary: coerceArray(
    z.object({
      term: coerceString(''),
      plainDefinition: coerceString(''),
      documentMeaning: coerceString(''),
      clauseRef: coerceString(''),
    })
  ),
  obligations: coerceArray(
    z.object({
      party: coerceString('Not specified'),
      category: coerceObligationCategory,
      title: coerceString(''),
      description: coerceString(''),
      deadlineRef: coerceNullableString.optional(),
      clauseRef: coerceString(''),
    })
  ),
  deadlines: coerceArray(
    z.object({
      event: coerceString(''),
      dateOrDuration: coerceString(''),
      isoDate: coerceNullableString.optional(),
      deadlineType: coerceDeadlineType,
      responsibleParty: coerceString('Not specified'),
      clauseRef: coerceString(''),
    })
  ),
  risks: coerceArray(
    z.object({
      title: coerceString(''),
      category: coerceString('Broad, ambiguous or missing terms and obligations'),
      severity: coerceSeverity,
      originalClause: coerceString(''),
      plainExplanation: coerceString(''),
      whyItMatters: coerceString(''),
      practicalImplications: coerceString(''),
      clauseRef: coerceString(''),
    })
  ),
  counselQuestions: coerceArray(
    z.object({
      question: coerceString(''),
      relatedClauseRef: coerceString(''),
      rationale: coerceString(''),
      priority: coercePriority,
    })
  ),
});

function normalizeRiskCategory(raw: string): RiskCategory {
  const exact = RISK_CATEGORIES.find((c) => c.toLowerCase() === raw.trim().toLowerCase());
  if (exact) return exact;
  const lc = raw.toLowerCase();
  if (lc.includes('payment') || lc.includes('penalt') || lc.includes('deposit')) {
    return 'Payment, penalties and deposits';
  }
  if (lc.includes('terminat') || lc.includes('renew')) {
    return 'Termination and renewal';
  }
  if (lc.includes('liab') || lc.includes('indemn')) {
    return 'Liability and indemnity';
  }
  if (lc.includes('restrict') || lc.includes('confident') || lc.includes('non-compete')) {
    return 'Restrictions (including confidentiality and non-compete)';
  }
  if (lc.includes('one-sided') || lc.includes('waiver')) {
    return 'One-sided terms and rights waivers';
  }
  if (lc.includes('dispute') || lc.includes('govern') || lc.includes('arbitrat')) {
    return 'Dispute resolution and governing law';
  }
  return 'Broad, ambiguous or missing terms and obligations';
}

export async function runGroundedQa(params: {
  question: string;
  documentName: string;
  format: DocumentFormat;
  retrieved: RetrievalMatch[];
  allChunks: DocumentChunk[];
  history: ChatMessage[];
}): Promise<{
  answer: string;
  citations: Citation[];
  insufficientEvidence: boolean;
  conflictingClausesNote: string | null;
  modelUsed: string;
}> {
  if (params.retrieved.length === 0) {
    return {
      answer:
        'I could not find relevant passages in this document to answer that question. Please rephrase using terms from the agreement or review the Document Analysis view.',
      citations: [],
      insufficientEvidence: true,
      conflictingClausesNote: null,
      modelUsed: 'retrieval-threshold-gate',
    };
  }

  const contextBlocks = params.retrieved
    .map(({ chunk, score }) => {
      const pageLine = params.format === 'pdf' && chunk.pageNumber !== null
        ? `pageNumber: ${chunk.pageNumber}`
        : `pageNumber: null (${params.format.toUpperCase()} has no fixed pages)`;
      const meta = `chunkId: ${chunk.id} | sourceLabel: ${chunk.sourceLabel} | clause: ${chunk.clauseNumber} | heading: ${chunk.sectionHeading} | ${pageLine} | relevance: ${score.toFixed(2)}`;
      return `${meta}\n${wrapUntrustedDocumentContent(chunk.text, chunk.sourceLabel)}`;
    })
    .join('\n\n---\n\n');

  const recentTurns = params.history
    .slice(-6)
    .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content.slice(0, 400)}`)
    .join('\n');

  const userPrompt = [
    `Document: ${params.documentName} (${params.format.toUpperCase()})`,
    recentTurns ? `Recent Conversation Context:\n${recentTurns}` : '',
    `Retrieved Evidence Chunks:\n${contextBlocks}`,
    `User Question: ${params.question}`,
    `Return JSON with keys: answer (string), insufficientEvidence (boolean), conflictingClausesNote (string or null), citations (array of {chunkId, clauseRef, pageNumber, quotedText}).`,
  ]
    .filter(Boolean)
    .join('\n\n');

  const { rawText, modelUsed } = await generateStructuredJson({
    systemInstruction: QA_SYSTEM_PROMPT,
    userPrompt,
    thinkingLevel: 'low',
    jsonSchema: {
      type: 'object',
      properties: {
        answer: { type: 'string' },
        insufficientEvidence: { type: 'boolean' },
        conflictingClausesNote: { type: 'string', nullable: true },
        citations: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              chunkId: { type: 'string' },
              clauseRef: { type: 'string' },
              pageNumber: { type: 'integer', nullable: true },
              quotedText: { type: 'string' },
            },
            required: ['chunkId', 'quotedText'],
          },
        },
      },
      required: ['answer', 'insufficientEvidence', 'citations'],
    },
  });

  const parsed = QaResponseSchema.parse(parseJsonSafely<unknown>(rawText));
  const verifiedCitations = verifyCitations(parsed.citations, params.allChunks, params.format);

  return {
    answer: parsed.answer.trim(),
    citations: verifiedCitations,
    insufficientEvidence: parsed.insufficientEvidence,
    conflictingClausesNote: parsed.conflictingClausesNote ?? null,
    modelUsed,
  };
}

export async function runFullDocumentAnalysis(params: {
  documentId: string;
  documentName: string;
  format: DocumentFormat;
  clauses: LegalClause[];
  chunks: DocumentChunk[];
}): Promise<DocumentAnalysis> {
  // Select up to 40 clauses within safe token bounds (~30k chars)
  const limitedClauses = params.clauses.slice(0, 40);
  const clauseText = limitedClauses
    .map((c) => {
      const pageMeta = params.format === 'pdf' && c.pageNumber !== null ? `pageNumber: ${c.pageNumber}` : 'pageNumber: null';
      const header = `[clauseId: ${c.id} | ref: ${c.clauseNumber} | heading: ${c.sectionHeading} | sourceLabel: ${c.sourceLabel} | ${pageMeta}]`;
      return `${header}\n${wrapUntrustedDocumentContent(c.originalText.slice(0, 1400), c.sourceLabel)}`;
    })
    .join('\n\n');

  const userPrompt = `Analyze this ${params.format.toUpperCase()} document named "${params.documentName}" and return the complete structured JSON analysis.

Clauses extracted from the document:
${clauseText}

Required JSON top-level keys:
- summary: { documentType, parties[], purpose, governingLaw, importantTerms[], paymentConditions[], keyObligations[], terminationSummary, keyDatesSummary[], majorClauses[], concerns[], jurisdictionNotice }
- clauseExplanations: one item per key clause (use exact clauseId from above): { clauseId, plainExplanation, practicalMeaning, whoIsAffected, actionOrResponsibility, conditionsAndExceptions, implications, uncertaintyFlag (brief string note if ambiguous, otherwise null — NEVER a boolean) }
- glossary: [{ term, plainDefinition, documentMeaning, clauseRef }]
- obligations: [{ party, category ("Obligation"|"Right"|"Payment"|"Restriction"|"Condition"|"Exception"|"Deadline"), title, description, deadlineRef (string or null), clauseRef }]
- deadlines: [{ event, dateOrDuration, isoDate (YYYY-MM-DD or null), deadlineType ("explicit"|"relative"|"calculated"), responsibleParty, clauseRef }]
- risks: [{ title, category (exact 1 of 7 categories), severity ("High"|"Medium"|"Low"|"Informational"), originalClause, plainExplanation, whyItMatters, practicalImplications, clauseRef }]
- counselQuestions: [{ question, relatedClauseRef, rationale, priority ("High"|"Medium"|"Low") }]

Return strict JSON only.`;

  const { rawText, providerUsed, modelUsed } = await generateStructuredJson({
    systemInstruction: FULL_ANALYSIS_SYSTEM_PROMPT,
    userPrompt,
    thinkingLevel: 'low',
  });

  const parsed = FullAnalysisSchema.parse(parseJsonSafely<unknown>(rawText));
  const clauseById = new Map(params.clauses.map((c) => [c.id, c]));
  const clauseByRef = new Map(params.clauses.map((c) => [c.clauseNumber.toLowerCase(), c]));

  const matchClause = (clauseRef: string): LegalClause | undefined => {
    const key = clauseRef.toLowerCase().trim();
    if (!key) return undefined;
    if (clauseByRef.has(key)) return clauseByRef.get(key);
    return params.clauses.find(
      (c) =>
        c.clauseNumber.toLowerCase().includes(key) ||
        c.sourceLabel.toLowerCase().includes(key) ||
        key.includes(c.clauseNumber.toLowerCase())
    );
  };

  const now = new Date().toISOString();

  const clauseExplanations = parsed.clauseExplanations
    .filter((item) => clauseById.has(item.clauseId))
    .map((item) => {
      const src = clauseById.get(item.clauseId)!;
      return {
        clauseId: src.id,
        clauseNumber: src.clauseNumber,
        sectionHeading: src.sectionHeading,
        pageNumber: params.format === 'pdf' ? src.pageNumber : null,
        sourceLabel: src.sourceLabel,
        originalText: src.originalText,
        plainExplanation: item.plainExplanation,
        practicalMeaning: item.practicalMeaning,
        whoIsAffected: item.whoIsAffected,
        actionOrResponsibility: item.actionOrResponsibility,
        conditionsAndExceptions: item.conditionsAndExceptions,
        implications: item.implications,
        uncertaintyFlag: item.uncertaintyFlag ?? null,
        verified: true,
      };
    });

  const glossary = parsed.glossary.map((g, idx) => {
    const src = matchClause(g.clauseRef);
    return {
      id: `${params.documentId}-gl-${idx + 1}`,
      term: g.term,
      plainDefinition: g.plainDefinition,
      documentMeaning: g.documentMeaning,
      clauseRef: src?.clauseNumber || g.clauseRef || 'General',
      sourceLabel: src?.sourceLabel || g.clauseRef || 'Document context',
      verified: Boolean(src),
    };
  });

  const obligations = parsed.obligations.map((o, idx) => {
    const src = matchClause(o.clauseRef);
    return {
      id: `${params.documentId}-ob-${idx + 1}`,
      documentId: params.documentId,
      party: o.party,
      category: o.category,
      title: o.title,
      description: o.description,
      deadlineRef: o.deadlineRef ?? null,
      clauseRef: src?.clauseNumber || o.clauseRef || 'General',
      sourceLabel: src?.sourceLabel || o.clauseRef || 'Document context',
      verified: Boolean(src),
    };
  });

  const deadlines = parsed.deadlines.map((d, idx) => {
    const src = matchClause(d.clauseRef);
    return {
      id: `${params.documentId}-dl-${idx + 1}`,
      documentId: params.documentId,
      event: d.event,
      dateOrDuration: d.dateOrDuration,
      isoDate: d.deadlineType === 'relative' ? null : (d.isoDate ?? null),
      deadlineType: d.deadlineType,
      responsibleParty: d.responsibleParty,
      clauseRef: src?.clauseNumber || d.clauseRef || 'General',
      sourceLabel: src?.sourceLabel || d.clauseRef || 'Document context',
      verified: Boolean(src),
    };
  });

  const risks = parsed.risks.map((r, idx) => {
    const src = matchClause(r.clauseRef);
    return {
      id: `${params.documentId}-rk-${idx + 1}`,
      documentId: params.documentId,
      title: r.title,
      category: normalizeRiskCategory(r.category),
      severity: r.severity as RiskSeverity,
      originalClause: src?.originalText || r.originalClause,
      plainExplanation: r.plainExplanation,
      whyItMatters: r.whyItMatters,
      practicalImplications: r.practicalImplications,
      clauseRef: src?.clauseNumber || r.clauseRef || 'General',
      pageNumber: params.format === 'pdf' ? (src?.pageNumber ?? null) : null,
      sourceLabel: src?.sourceLabel || r.clauseRef || 'Document context',
      verified: Boolean(src),
    };
  });

  const counselQuestions = parsed.counselQuestions.map((q, idx) => {
    const src = matchClause(q.relatedClauseRef);
    return {
      id: `${params.documentId}-cq-${idx + 1}`,
      question: q.question,
      relatedClauseRef: src?.clauseNumber || q.relatedClauseRef || 'General',
      rationale: q.rationale,
      priority: q.priority,
      sourceLabel: src?.sourceLabel || q.relatedClauseRef || 'Document context',
    };
  });

  return {
    documentId: params.documentId,
    summary: {
      ...parsed.summary,
      aiGeneratedAt: now,
      promptVersion: PROMPT_VERSIONS.legal_analysis,
      modelUsed,
    },
    clauseExplanations,
    glossary,
    obligations,
    deadlines,
    risks,
    counselQuestions,
    generatedAt: now,
    providerUsed,
    modelUsed,
    limitationsNote:
      'Informational analysis generated by AI from extracted document text. Not legal advice. Severity ratings indicate review priority, not legal determinations. Consult a qualified attorney in the applicable jurisdiction before signing or acting on any agreement.',
  };
}
