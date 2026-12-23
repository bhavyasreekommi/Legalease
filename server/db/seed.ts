import crypto from 'node:crypto';
import type {
  DocumentAnalysis,
  DocumentPage,
  DocumentRecord,
  PipelineStage,
} from '../../shared/types';
import { PIPELINE_STAGES_TEMPLATE } from '../../shared/types';
import { buildChunksFromClauses, segmentClauses } from '../document/chunking';
import { computeLocalEmbedding, LOCAL_EMBEDDING_MODEL } from '../rag/vectorStore';
import { PROMPT_VERSIONS } from '../ai/prompts';
import {
  listDocuments,
  logActivity,
  saveAnalysis,
  savePagesClausesChunksVectors,
  upsertDocument,
} from './database';

const SAMPLE_PAGES: Array<{ pageNumber: number; text: string }> = [
  {
    pageNumber: 1,
    text: `COMMERCIAL OFFICE LEASE AGREEMENT

This Commercial Office Lease Agreement ("Agreement") is entered into as of January 15, 2027, by and between Harborview Properties LLC ("Landlord"), a Delaware limited liability company, and Northstar Analytics Inc. ("Tenant"), a Massachusetts corporation.

1. Leased Premises and Term
Landlord leases to Tenant Suite 420, comprising approximately 3,400 rentable square feet at 210 Congress Street, Boston, Massachusetts ("Premises"). The Initial Term commences on March 1, 2027 ("Commencement Date") and expires on February 28, 2030 ("Expiration Date"), unless earlier terminated in accordance with this Agreement.

2. Base Rent and Late Payment Penalties
Tenant shall pay Base Rent of $11,900.00 per calendar month, due in advance on the first (1st) business day of each month. If any payment is not received within five (5) calendar days after the due date, Tenant shall pay a late charge equal to five percent (5%) of the overdue amount, plus default interest accruing at twelve percent (12%) per annum until paid in full.`,
  },
  {
    pageNumber: 2,
    text: `3. Security Deposit and Operating Expenses
Upon execution of this Agreement, Tenant shall deliver a security deposit of $35,700.00 (three months' Base Rent). Landlord may apply any portion of the deposit to cure Tenant defaults, and Tenant must replenish the applied amount within ten (10) business days of written demand. Unapplied deposit funds shall be returned within forty-five (45) days following surrender of the Premises. Tenant also pays its pro-rata share (14.2%) of increases in real estate taxes and common building operating expenses over the 2027 base year.

4. Maintenance, Repairs, and Alterations
Landlord shall maintain the structural components, roof, exterior walls, and base building HVAC risers. Tenant is solely responsible for all interior non-structural repairs, lighting, IT cabling, and dedicated supplemental cooling units inside Suite 420. Tenant shall not make any structural or non-structural alterations exceeding $5,000 without Landlord's prior written consent, which may be withheld in Landlord's reasonable discretion.

5. Automatic Renewal and Early Termination
This Agreement shall automatically renew for one (1) additional twelve (12) month term at a Base Rent equal to 108% of the final year's Base Rent unless either party delivers written notice of non-renewal at least ninety (90) days prior to the Expiration Date. Tenant may terminate early solely after Month 18 upon ninety (90) days' prior written notice and payment of an Early Termination Fee equal to four (4) months of Base Rent ($47,600.00) plus unamortized brokerage commissions.`,
  },
  {
    pageNumber: 3,
    text: `6. Indemnification and Limitation of Liability
Tenant shall indemnify, defend, and hold harmless Landlord, its affiliates, and property managers from all claims, damages, liabilities, and attorneys' fees arising out of Tenant's use of the Premises or breach of this Agreement, except to the extent caused by Landlord's gross negligence or willful misconduct. Landlord's aggregate liability to Tenant under this Agreement shall not exceed the amount of Landlord's equity interest in the building, and Landlord shall not be liable for any consequential damages or business interruption losses.

7. Use Restrictions, Assignment, and Confidentiality
The Premises shall be used solely for general software engineering and administrative offices. Tenant shall not assign this Agreement or sublet any portion of the Premises without Landlord's prior written consent. Landlord may recapture the Premises upon receiving any sublease request. Both parties shall keep the financial terms of this Agreement strictly confidential for two (2) years following expiration, except as required by law or disclosures to attorneys, accountants, and prospective investors.`,
  },
  {
    pageNumber: 4,
    text: `8. Default Remedies, Governing Law, and Dispute Resolution
Upon any monetary default remaining uncured for five (5) business days after written notice, or non-monetary default uncured for thirty (30) days, Landlord may terminate this Agreement, accelerate remaining Base Rent discounted at 4%, and waive Tenant's right to claim statutory set-off or counterclaim in summary eviction proceedings. This Agreement is governed by the laws of the Commonwealth of Massachusetts. Any dispute not resolved through good-faith executive negotiation within fifteen (15) days shall be submitted to binding arbitration administered in Boston, Massachusetts, and each party waives its right to a trial by jury.

IN WITNESS WHEREOF, the parties have executed this Agreement on the date first written above.`,
  },
];

/**
 * Seed a single realistic sample commercial lease once per workspace when empty.
 * Every clause, risk, obligation, deadline, and citation points to real stored chunks.
 */
export function ensureSampleDocument(sessionId: string): void {
  const existing = listDocuments(sessionId);
  if (existing.length > 0) return;

  const sessionHash = crypto.createHash('sha256').update(sessionId).digest('hex').slice(0, 12);
  const docId = `sample-lease-${sessionHash}`;
  const now = new Date().toISOString();
  const fullText = SAMPLE_PAGES.map((p) => p.text).join('\n\n');
  const sha256 = crypto.createHash('sha256').update(fullText).digest('hex');

  const pages: DocumentPage[] = SAMPLE_PAGES.map((p) => ({
    id: `${docId}-pg-${p.pageNumber}`,
    documentId: docId,
    pageNumber: p.pageNumber,
    text: p.text,
    ocrUsed: false,
    charCount: p.text.length,
  }));

  const clauses = segmentClauses(docId, 'pdf', pages);
  const chunks = buildChunksFromClauses(docId, 'pdf', clauses);
  const vectors = chunks.map((ch) => ({
    chunkId: ch.id,
    documentId: docId,
    model: LOCAL_EMBEDDING_MODEL,
    values: computeLocalEmbedding(`${ch.sectionHeading} ${ch.clauseNumber} ${ch.text}`),
  }));

  const stages: PipelineStage[] = PIPELINE_STAGES_TEMPLATE.map((s) => ({
    key: s.key,
    label: s.label,
    status: s.key === 'ocr_if_needed' ? 'skipped' : 'completed',
    detail:
      s.key === 'ocr_if_needed'
        ? 'Digital PDF text detected on all 4 pages; OCR not needed.'
        : s.key === 'clause_segmentation'
          ? `Identified ${clauses.length} structured clauses.`
          : s.key === 'vector_indexing'
            ? `Indexed ${chunks.length} vector chunks locally.`
            : undefined,
  }));

  const docRecord: DocumentRecord = {
    id: docId,
    sessionId,
    filename: 'Harborview_Commercial_Lease_2027.pdf',
    displayName: 'Harborview Commercial Lease (Sample)',
    format: 'pdf',
    sizeBytes: Buffer.byteLength(fullText, 'utf8'),
    sha256,
    pageCount: 4,
    clauseCount: clauses.length,
    chunkCount: chunks.length,
    ocrPagesCount: 0,
    ocrUsed: false,
    embeddingModel: LOCAL_EMBEDDING_MODEL,
    status: 'ready',
    errorMessage: null,
    documentType: 'Commercial Office Lease Agreement',
    isSample: true,
    processingMs: 142,
    stages,
    createdAt: now,
    updatedAt: now,
  };

  upsertDocument(docRecord, null);
  savePagesClausesChunksVectors(docId, pages, clauses, chunks, vectors);

  const findClause = (prefix: string) =>
    clauses.find((c) => c.clauseNumber.includes(prefix) || c.sectionHeading.toLowerCase().includes(prefix.toLowerCase())) ||
    clauses[0];

  const c1 = findClause('Clause 1');
  const c2 = findClause('Clause 2');
  const c3 = findClause('Clause 3');
  const c4 = findClause('Clause 4');
  const c5 = findClause('Clause 5');
  const c6 = findClause('Clause 6');
  const c7 = findClause('Clause 7');
  const c8 = findClause('Clause 8');

  const analysis: DocumentAnalysis = {
    documentId: docId,
    generatedAt: now,
    providerUsed: 'local-seed',
    modelUsed: 'pre-indexed-sample',
    limitationsNote:
      'Sample commercial lease pre-loaded for immediate exploration. Informational analysis only, not legal advice. Upload your own PDF, DOCX, or TXT to run live AI analysis.',
    summary: {
      documentType: 'Commercial Office Lease Agreement',
      parties: ['Harborview Properties LLC (Landlord)', 'Northstar Analytics Inc. (Tenant)'],
      purpose:
        'Sets the terms for leasing Suite 420 (3,400 rentable sq. ft.) at 210 Congress Street, Boston, MA for general software engineering and administrative offices.',
      governingLaw: 'Commonwealth of Massachusetts',
      importantTerms: [
        '3-year initial term (March 1, 2027 – February 28, 2030)',
        'Automatic 12-month renewal with 8% rent escalation unless 90-day notice is given',
        'Security deposit of $35,700 (3 months Base Rent) with 10-business-day replenishment',
        'Binding arbitration in Boston and mutual jury-trial waiver',
      ],
      paymentConditions: [
        'Base Rent: $11,900/month due on the 1st business day of each month',
        'Late fee: 5% after a 5-calendar-day grace period, plus 12% annual default interest',
        'Operating expenses: 14.2% pro-rata share of tax/operating increases over 2027 base year',
        'Early termination fee: $47,600 (4 months Base Rent) plus unamortized brokerage commissions',
      ],
      keyObligations: [
        'Landlord maintains structure, roof, exterior walls, and base HVAC risers',
        'Tenant handles interior non-structural repairs, lighting, cabling, and supplemental cooling',
        'Tenant must obtain written consent for alterations above $5,000 and any sublease/assignment',
      ],
      terminationSummary:
        'Tenant may only exit early after Month 18 with 90 days written notice and payment of $47,600 plus unamortized commissions. Failure to give non-renewal notice 90 days before February 28, 2030 triggers an automatic 12-month renewal at 108% rent.',
      keyDatesSummary: [
        'Execution date: January 15, 2027',
        'Lease commencement: March 1, 2027',
        'Initial expiration: February 28, 2030',
        'Non-renewal notice window: at least 90 days before expiration',
      ],
      majorClauses: clauses.map((c) => `${c.sourceLabel}: ${c.sectionHeading}`),
      concerns: [
        'Automatic 12-month renewal with 8% rent increase can catch the tenant off guard if the 90-day deadline is missed',
        'Broad tenant indemnity paired with an equity-capped landlord liability shield',
        'Accelerated rent remedy and waiver of tenant set-off/counterclaim in eviction proceedings',
      ],
      jurisdictionNotice:
        'Governing law is stated as Massachusetts. Enforceability of rent acceleration, jury waivers, and commercial eviction clauses depends on Massachusetts statutory and case law — consult local counsel.',
      aiGeneratedAt: now,
      promptVersion: PROMPT_VERSIONS.legal_analysis,
      modelUsed: 'pre-indexed-sample',
    },
    clauseExplanations: [
      {
        clauseId: c1.id,
        clauseNumber: c1.clauseNumber,
        sectionHeading: c1.sectionHeading,
        pageNumber: c1.pageNumber,
        sourceLabel: c1.sourceLabel,
        originalText: c1.originalText,
        plainExplanation:
          'You are renting Suite 420 (3,400 sq. ft.) at 210 Congress Street for 3 years starting March 1, 2027 and ending February 28, 2030.',
        practicalMeaning:
          'This locks in the physical space and the baseline 36-month commitment.',
        whoIsAffected: 'Both Landlord and Tenant',
        actionOrResponsibility: 'Landlord delivers the suite; Tenant occupies through the Expiration Date unless terminated earlier.',
        conditionsAndExceptions: 'Subject to early termination rules in Clause 5 or default remedies in Clause 8.',
        implications: 'Confirm whether "rentable square feet" reflects usable interior space before budgeting office layout.',
        uncertaintyFlag: null,
        verified: true,
      },
      {
        clauseId: c2.id,
        clauseNumber: c2.clauseNumber,
        sectionHeading: c2.sectionHeading,
        pageNumber: c2.pageNumber,
        sourceLabel: c2.sourceLabel,
        originalText: c2.originalText,
        plainExplanation:
          'Rent is $11,900 each month, paid in advance on the first business day. Paying more than 5 calendar days late triggers a 5% fee ($595) plus 12% yearly interest.',
        practicalMeaning:
          'Note that the grace period counts calendar days, including weekends and holidays.',
        whoIsAffected: 'Tenant (payment); Landlord (collection)',
        actionOrResponsibility: 'Tenant pays Base Rent monthly and covers late charges if overdue.',
        conditionsAndExceptions: '5-calendar-day grace period applies before penalties attach.',
        implications: 'Late payment can quickly compound because both a flat 5% charge and 12% annual interest apply.',
        uncertaintyFlag: null,
        verified: true,
      },
      {
        clauseId: c3.id,
        clauseNumber: c3.clauseNumber,
        sectionHeading: c3.sectionHeading,
        pageNumber: c3.pageNumber,
        sourceLabel: c3.sourceLabel,
        originalText: c3.originalText,
        plainExplanation:
          'You must put down $35,700 upfront as a security deposit. If the landlord spends any of it to fix a breach, you have 10 business days to refill it. You also pay 14.2% of building tax and operating cost increases above 2027 levels.',
        practicalMeaning:
          'The monthly rent of $11,900 is not the full fixed cost—operating expense pass-throughs can rise each year without an explicit cap.',
        whoIsAffected: 'Tenant and Landlord',
        actionOrResponsibility: 'Tenant funds deposit and base-year escalations; Landlord returns unused deposit within 45 days after move-out.',
        conditionsAndExceptions: 'Operating expenses apply only to increases over the 2027 base year.',
        implications: 'Clarify what costs are excluded from "operating expenses" (such as capital improvements).',
        uncertaintyFlag: 'The clause does not specify a cap on annual operating expense increases or audit rights.',
        verified: true,
      },
      {
        clauseId: c4.id,
        clauseNumber: c4.clauseNumber,
        sectionHeading: c4.sectionHeading,
        pageNumber: c4.pageNumber,
        sourceLabel: c4.sourceLabel,
        originalText: c4.originalText,
        plainExplanation:
          'Landlord fixes the building structure, roof, outside walls, and main HVAC lines. Tenant fixes everything non-structural inside Suite 420, including lights, network cabling, and dedicated cooling units.',
        practicalMeaning:
          'Tenant absorbs unexpected repair bills for dedicated interior cooling units.',
        whoIsAffected: 'Landlord (structural); Tenant (interior)',
        actionOrResponsibility: 'Tenant must request written approval before alterations over $5,000.',
        conditionsAndExceptions: 'Landlord consent cannot be withheld unreasonably, though no approval deadline is given.',
        implications: 'Inspect existing supplemental HVAC equipment prior to lease start to verify its remaining life.',
        uncertaintyFlag: null,
        verified: true,
      },
      {
        clauseId: c5.id,
        clauseNumber: c5.clauseNumber,
        sectionHeading: c5.sectionHeading,
        pageNumber: c5.pageNumber,
        sourceLabel: c5.sourceLabel,
        originalText: c5.originalText,
        plainExplanation:
          'The lease renews itself automatically for 1 year with an 8% rent increase unless someone sends written notice at least 90 days before February 28, 2030. Exiting early is only allowed after Month 18 and costs $47,600 plus unamortized broker fees.',
        practicalMeaning:
          'Missing the 90-day notice window commits you to roughly $154,224 for an extra year.',
        whoIsAffected: 'Both parties (renewal); Tenant (early termination fee)',
        actionOrResponsibility: 'Deliver formal written non-renewal notice at least 90 days before expiration.',
        conditionsAndExceptions: 'Early termination option is unavailable during the first 18 months.',
        implications: 'The unamortized brokerage commission amount is not stated in the clause, creating an unknown exit cost.',
        uncertaintyFlag: 'Exact dollar figure for unamortized brokerage commissions is omitted from the lease text.',
        verified: true,
      },
      {
        clauseId: c6.id,
        clauseNumber: c6.clauseNumber,
        sectionHeading: c6.sectionHeading,
        pageNumber: c6.pageNumber,
        sourceLabel: c6.sourceLabel,
        originalText: c6.originalText,
        plainExplanation:
          'Tenant must cover legal claims and fees tied to its use of the suite, unless caused by Landlord’s gross negligence or willful misconduct. Meanwhile, Landlord’s maximum financial liability is capped at its equity stake in the building, with zero liability for business interruption.',
        practicalMeaning:
          'Risk exposure is asymmetric: Tenant indemnity is broad while Landlord liability is heavily limited.',
        whoIsAffected: 'Tenant (broad indemnity); Landlord (liability cap)',
        actionOrResponsibility: 'Maintain adequate commercial general liability insurance covering indemnity exposure.',
        conditionsAndExceptions: 'Excludes Landlord gross negligence and willful misconduct.',
        implications: 'Ordinary negligence by Landlord is not carved out from Tenant indemnity.',
        uncertaintyFlag: null,
        verified: true,
      },
      {
        clauseId: c7.id,
        clauseNumber: c7.clauseNumber,
        sectionHeading: c7.sectionHeading,
        pageNumber: c7.pageNumber,
        sourceLabel: c7.sourceLabel,
        originalText: c7.originalText,
        plainExplanation:
          'Suite 420 can only be used for software engineering and office administration. Subleasing requires Landlord consent, and Landlord can take back the suite ("recapture") if you ask to sublease. Financial terms stay confidential for 2 years after the lease ends.',
        practicalMeaning:
          'Downsizing or sharing extra office space later is difficult without giving Landlord control to cancel the space.',
        whoIsAffected: 'Tenant (use & sublease); Both parties (confidentiality)',
        actionOrResponsibility: 'Obtain consent before subletting; keep rent terms confidential.',
        conditionsAndExceptions: 'Disclosures permitted to attorneys, accountants, prospective investors, or as required by law.',
        implications: 'Standard "Permitted Transfer" carve-outs for M&A or corporate affiliates are missing.',
        uncertaintyFlag: null,
        verified: true,
      },
      {
        clauseId: c8.id,
        clauseNumber: c8.clauseNumber,
        sectionHeading: c8.sectionHeading,
        pageNumber: c8.pageNumber,
        sourceLabel: c8.sourceLabel,
        originalText: c8.originalText,
        plainExplanation:
          'If rent stays unpaid 5 business days after written notice (or other issues remain unfixed after 30 days), Landlord can end the lease and demand all remaining rent at once (discounted 4%). Tenant waives counterclaims in eviction court, and both parties waive jury trials in favor of Boston arbitration.',
        practicalMeaning:
          'Disputes cannot be heard by a jury, and Tenant cannot offset disputed Landlord repair debts against rent during eviction proceedings.',
        whoIsAffected: 'Both parties (arbitration & jury waiver); Tenant (rent acceleration & set-off waiver)',
        actionOrResponsibility: 'Cure any written default notice promptly within 5 business days (monetary) or 30 days (non-monetary).',
        conditionsAndExceptions: 'Executive negotiation required for 15 days before initiating arbitration.',
        implications: 'Review whether arbitration rules (e.g., AAA vs. JAMS) should be named to avoid deadlock over arbitrator selection.',
        uncertaintyFlag: 'Arbitration institution and fee-allocation rules are not specified.',
        verified: true,
      },
    ],
    glossary: [
      {
        id: `${docId}-gl-1`,
        term: 'Base Rent',
        plainDefinition: 'The fixed core monthly rent excluding extra building charges.',
        documentMeaning: '$11,900.00 per calendar month due on the first business day, separate from operating expense escalations.',
        clauseRef: c2.clauseNumber,
        sourceLabel: c2.sourceLabel,
        verified: true,
      },
      {
        id: `${docId}-gl-2`,
        term: 'Pro-Rata Share',
        plainDefinition: 'A tenant’s proportional slice of shared building expenses.',
        documentMeaning: '14.2% of increases in real estate taxes and common building operating costs above the 2027 base year.',
        clauseRef: c3.clauseNumber,
        sourceLabel: c3.sourceLabel,
        verified: true,
      },
      {
        id: `${docId}-gl-3`,
        term: 'Recapture Right',
        plainDefinition: 'A landlord’s right to take back leased space instead of approving a sublease.',
        documentMeaning: 'Allows Harborview Properties LLC to reclaim Suite 420 whenever Northstar Analytics submits a sublease request.',
        clauseRef: c7.clauseNumber,
        sourceLabel: c7.sourceLabel,
        verified: true,
      },
      {
        id: `${docId}-gl-4`,
        term: 'Rent Acceleration',
        plainDefinition: 'A remedy requiring all future remaining rent under a lease to be paid immediately upon default.',
        documentMeaning: 'Upon uncured default, Landlord may demand all remaining Base Rent discounted at 4%.',
        clauseRef: c8.clauseNumber,
        sourceLabel: c8.sourceLabel,
        verified: true,
      },
      {
        id: `${docId}-gl-5`,
        term: 'Set-Off Waiver',
        plainDefinition: 'Giving up the right to deduct money the other party owes you from your own rent payments.',
        documentMeaning: 'Tenant waives statutory set-off or counterclaim defenses inside summary eviction proceedings.',
        clauseRef: c8.clauseNumber,
        sourceLabel: c8.sourceLabel,
        verified: true,
      },
    ],
    obligations: [
      {
        id: `${docId}-ob-1`,
        documentId: docId,
        party: 'Tenant (Northstar Analytics Inc.)',
        category: 'Payment',
        title: 'Monthly Base Rent',
        description: 'Pay $11,900.00 in advance on the 1st business day of each calendar month.',
        deadlineRef: '1st business day monthly',
        clauseRef: c2.clauseNumber,
        sourceLabel: c2.sourceLabel,
        verified: true,
      },
      {
        id: `${docId}-ob-2`,
        documentId: docId,
        party: 'Tenant (Northstar Analytics Inc.)',
        category: 'Payment',
        title: 'Security Deposit & Replenishment',
        description: 'Deliver $35,700 upon execution; replenish any applied funds within 10 business days of written demand.',
        deadlineRef: 'Upon execution / 10 business days',
        clauseRef: c3.clauseNumber,
        sourceLabel: c3.sourceLabel,
        verified: true,
      },
      {
        id: `${docId}-ob-3`,
        documentId: docId,
        party: 'Tenant (Northstar Analytics Inc.)',
        category: 'Obligation',
        title: 'Interior Maintenance & Cooling',
        description: 'Maintain all non-structural interior elements, lighting, IT cabling, and dedicated supplemental HVAC units.',
        deadlineRef: 'Ongoing during term',
        clauseRef: c4.clauseNumber,
        sourceLabel: c4.sourceLabel,
        verified: true,
      },
      {
        id: `${docId}-ob-4`,
        documentId: docId,
        party: 'Tenant (Northstar Analytics Inc.)',
        category: 'Restriction',
        title: 'Alterations Approval Threshold',
        description: 'No structural or non-structural alterations exceeding $5,000 without prior written consent.',
        deadlineRef: 'Prior to work',
        clauseRef: c4.clauseNumber,
        sourceLabel: c4.sourceLabel,
        verified: true,
      },
      {
        id: `${docId}-ob-5`,
        documentId: docId,
        party: 'Tenant (Northstar Analytics Inc.)',
        category: 'Right',
        title: 'Early Termination Option',
        description: 'May terminate after Month 18 with 90 days written notice and $47,600 fee plus unamortized brokerage commissions.',
        deadlineRef: 'After Month 18',
        clauseRef: c5.clauseNumber,
        sourceLabel: c5.sourceLabel,
        verified: true,
      },
      {
        id: `${docId}-ob-6`,
        documentId: docId,
        party: 'Landlord (Harborview Properties LLC)',
        category: 'Obligation',
        title: 'Structural & Base Building Maintenance',
        description: 'Maintain structural components, roof, exterior walls, and base building HVAC risers.',
        deadlineRef: 'Ongoing during term',
        clauseRef: c4.clauseNumber,
        sourceLabel: c4.sourceLabel,
        verified: true,
      },
      {
        id: `${docId}-ob-7`,
        documentId: docId,
        party: 'Landlord (Harborview Properties LLC)',
        category: 'Payment',
        title: 'Return Unused Security Deposit',
        description: 'Refund any unapplied deposit balance within 45 days after surrender of the Premises.',
        deadlineRef: '45 days post-surrender',
        clauseRef: c3.clauseNumber,
        sourceLabel: c3.sourceLabel,
        verified: true,
      },
      {
        id: `${docId}-ob-8`,
        documentId: docId,
        party: 'Landlord (Harborview Properties LLC)',
        category: 'Right',
        title: 'Sublease Recapture Right',
        description: 'May recapture Suite 420 upon receiving any Tenant sublease request.',
        deadlineRef: 'Upon sublease request',
        clauseRef: c7.clauseNumber,
        sourceLabel: c7.sourceLabel,
        verified: true,
      },
    ],
    deadlines: [
      {
        id: `${docId}-dl-1`,
        documentId: docId,
        event: 'Agreement Execution Date',
        dateOrDuration: 'January 15, 2027',
        isoDate: '2027-01-15',
        deadlineType: 'explicit',
        responsibleParty: 'Both Parties',
        clauseRef: 'Preamble',
        sourceLabel: clauses[0].sourceLabel,
        verified: true,
      },
      {
        id: `${docId}-dl-2`,
        documentId: docId,
        event: 'Lease Commencement Date',
        dateOrDuration: 'March 1, 2027',
        isoDate: '2027-03-01',
        deadlineType: 'explicit',
        responsibleParty: 'Both Parties',
        clauseRef: c1.clauseNumber,
        sourceLabel: c1.sourceLabel,
        verified: true,
      },
      {
        id: `${docId}-dl-3`,
        documentId: docId,
        event: 'Earliest Early Termination Eligibility (Month 18)',
        dateOrDuration: 'September 1, 2028 (18 months after March 1, 2027)',
        isoDate: '2028-09-01',
        deadlineType: 'calculated',
        responsibleParty: 'Tenant',
        clauseRef: c5.clauseNumber,
        sourceLabel: c5.sourceLabel,
        verified: true,
      },
      {
        id: `${docId}-dl-4`,
        documentId: docId,
        event: 'Non-Renewal Notice Deadline',
        dateOrDuration: 'November 30, 2029 (90 days prior to February 28, 2030)',
        isoDate: '2029-11-30',
        deadlineType: 'calculated',
        responsibleParty: 'Either Party',
        clauseRef: c5.clauseNumber,
        sourceLabel: c5.sourceLabel,
        verified: true,
      },
      {
        id: `${docId}-dl-5`,
        documentId: docId,
        event: 'Initial Lease Expiration Date',
        dateOrDuration: 'February 28, 2030',
        isoDate: '2030-02-28',
        deadlineType: 'explicit',
        responsibleParty: 'Both Parties',
        clauseRef: c1.clauseNumber,
        sourceLabel: c1.sourceLabel,
        verified: true,
      },
      {
        id: `${docId}-dl-6`,
        documentId: docId,
        event: 'Rent Late Fee Grace Period',
        dateOrDuration: '5 calendar days after 1st business day due date',
        isoDate: null,
        deadlineType: 'relative',
        responsibleParty: 'Tenant',
        clauseRef: c2.clauseNumber,
        sourceLabel: c2.sourceLabel,
        verified: true,
      },
      {
        id: `${docId}-dl-7`,
        documentId: docId,
        event: 'Security Deposit Replenishment',
        dateOrDuration: '10 business days after written demand',
        isoDate: null,
        deadlineType: 'relative',
        responsibleParty: 'Tenant',
        clauseRef: c3.clauseNumber,
        sourceLabel: c3.sourceLabel,
        verified: true,
      },
      {
        id: `${docId}-dl-8`,
        documentId: docId,
        event: 'Security Deposit Refund Window',
        dateOrDuration: '45 days after surrender of Premises',
        isoDate: null,
        deadlineType: 'relative',
        responsibleParty: 'Landlord',
        clauseRef: c3.clauseNumber,
        sourceLabel: c3.sourceLabel,
        verified: true,
      },
      {
        id: `${docId}-dl-9`,
        documentId: docId,
        event: 'Monetary Default Cure Period',
        dateOrDuration: '5 business days after written notice',
        isoDate: null,
        deadlineType: 'relative',
        responsibleParty: 'Tenant',
        clauseRef: c8.clauseNumber,
        sourceLabel: c8.sourceLabel,
        verified: true,
      },
    ],
    risks: [
      {
        id: `${docId}-rk-1`,
        documentId: docId,
        title: 'Auto-renewal with 8% rent escalation & unpriced exit fee',
        category: 'Termination and renewal',
        severity: 'High',
        originalClause: c5.originalText,
        plainExplanation:
          'Missing the 90-day non-renewal notice window automatically locks Tenant into another year at 108% rent. Early exit after Month 18 adds $47,600 plus unspecified unamortized brokerage commissions.',
        whyItMatters:
          'The full early-exit cost cannot be calculated from this document alone because brokerage commission amortization is omitted.',
        practicalImplications:
          'Calendar the 90-day notice window with multiple reminders and ask Landlord to disclose the exact commission schedule in an exhibit.',
        clauseRef: c5.clauseNumber,
        pageNumber: c5.pageNumber,
        sourceLabel: c5.sourceLabel,
        verified: true,
      },
      {
        id: `${docId}-rk-2`,
        documentId: docId,
        title: 'Asymmetric indemnity and landlord equity liability cap',
        category: 'Liability and indemnity',
        severity: 'High',
        originalClause: c6.originalText,
        plainExplanation:
          'Tenant indemnifies Landlord for broad claims (excluding only gross negligence/willful misconduct), while Landlord caps liability at building equity and excludes consequential losses.',
        whyItMatters:
          'Tenant could still absorb claims arising from Landlord’s ordinary negligence or building issues outside Tenant’s control.',
        practicalImplications:
          'Request mutual indemnification tied to fault and confirm commercial insurance coverage matches these indemnity terms.',
        clauseRef: c6.clauseNumber,
        pageNumber: c6.pageNumber,
        sourceLabel: c6.sourceLabel,
        verified: true,
      },
      {
        id: `${docId}-rk-3`,
        documentId: docId,
        title: 'Compounding late payment penalties (5% + 12% APR)',
        category: 'Payment, penalties and deposits',
        severity: 'Medium',
        originalClause: c2.originalText,
        plainExplanation:
          'Any rent unpaid after 5 calendar days incurs both a 5% late fee ($595) and 12% annual interest. The 45-day deposit return window is also longer than standard 30-day cycles.',
        whyItMatters:
          'A single bank holiday delay can cause immediate fees because the grace period uses calendar days rather than business days.',
        practicalImplications:
          'Negotiate a one-time annual written notice courtesy before late charges trigger and shift the grace period to business days.',
        clauseRef: c2.clauseNumber,
        pageNumber: c2.pageNumber,
        sourceLabel: c2.sourceLabel,
        verified: true,
      },
      {
        id: `${docId}-rk-4`,
        documentId: docId,
        title: 'Waiver of set-off/counterclaim and rent acceleration',
        category: 'One-sided terms and rights waivers',
        severity: 'High',
        originalClause: c8.originalText,
        plainExplanation:
          'Tenant gives up the right to assert counterclaims or rent set-offs in summary eviction court, and Landlord may accelerate all remaining lease payments discounted at 4%.',
        whyItMatters:
          'Even if Landlord fails to perform structural repairs, Tenant cannot withhold rent or raise that issue directly inside summary eviction.',
        practicalImplications:
          'Ask counsel about narrowing rent acceleration to require Landlord mitigation (duty to re-let the suite).',
        clauseRef: c8.clauseNumber,
        pageNumber: c8.pageNumber,
        sourceLabel: c8.sourceLabel,
        verified: true,
      },
      {
        id: `${docId}-rk-5`,
        documentId: docId,
        title: 'Sublease recapture right and missing M&A carve-out',
        category: 'Restrictions (including confidentiality and non-compete)',
        severity: 'Medium',
        originalClause: c7.originalText,
        plainExplanation:
          'Requesting to sublease gives Landlord the right to take back the space entirely. There is no Permitted Transfer exception for acquisitions or affiliates.',
        whyItMatters:
          'Future corporate restructuring or downsizing could inadvertently trigger a consent hurdle or lease termination.',
        practicalImplications:
          'Add standard carve-outs allowing transfers to corporate affiliates or acquirers without consent or recapture.',
        clauseRef: c7.clauseNumber,
        pageNumber: c7.pageNumber,
        sourceLabel: c7.sourceLabel,
        verified: true,
      },
      {
        id: `${docId}-rk-6`,
        documentId: docId,
        title: 'Missing operating-expense cap and arbitration rules',
        category: 'Broad, ambiguous or missing terms and obligations',
        severity: 'Medium',
        originalClause: c3.originalText,
        plainExplanation:
          'Operating expenses lack an annual escalation cap or tenant audit right, and Clause 8 mandates arbitration without naming the arbitral body (e.g., AAA or JAMS) or fee split.',
        whyItMatters:
          'Open-ended expense pass-throughs reduce budget predictability, and unspecified arbitration rules can delay dispute resolution.',
        practicalImplications:
          'Define controllable operating expense caps (e.g., 4%–5% annually), add audit rights, and specify the arbitration provider.',
        clauseRef: c3.clauseNumber,
        pageNumber: c3.pageNumber,
        sourceLabel: c3.sourceLabel,
        verified: true,
      },
      {
        id: `${docId}-rk-7`,
        documentId: docId,
        title: 'Mandatory Boston arbitration and jury trial waiver',
        category: 'Dispute resolution and governing law',
        severity: 'Low',
        originalClause: c8.originalText,
        plainExplanation:
          'Disputes after 15 days of negotiation must go to binding arbitration in Boston, Massachusetts, and both sides waive trial by jury.',
        whyItMatters:
          'Arbitration is private and typically final with limited appeal rights, which affects litigation strategy for both parties.',
        practicalImplications:
          'Confirm arbitration aligns with company dispute policy and specify whether the prevailing party recovers attorneys’ fees.',
        clauseRef: c8.clauseNumber,
        pageNumber: c8.pageNumber,
        sourceLabel: c8.sourceLabel,
        verified: true,
      },
    ],
    counselQuestions: [
      {
        id: `${docId}-cq-1`,
        question: 'What is the exact dollar value and amortization schedule for the unamortized brokerage commissions referenced in the early termination clause?',
        relatedClauseRef: c5.clauseNumber,
        rationale: 'Without this schedule attached as an exhibit, the real cost to exercise the Month 18 exit option is uncertain.',
        priority: 'High',
        sourceLabel: c5.sourceLabel,
      },
      {
        id: `${docId}-cq-2`,
        question: 'Is rent acceleration without an explicit duty to mitigate damages enforceable under Massachusetts commercial lease law?',
        relatedClauseRef: c8.clauseNumber,
        rationale: 'A Massachusetts attorney should verify statutory limits and case law around accelerated rent recovery.',
        priority: 'High',
        sourceLabel: c8.sourceLabel,
      },
      {
        id: `${docId}-cq-3`,
        question: 'Can we cap controllable operating expense increases and insert a 60-day tenant invoice audit right?',
        relatedClauseRef: c3.clauseNumber,
        rationale: 'Protects annual budgeting against unexpected building pass-through spikes.',
        priority: 'Medium',
        sourceLabel: c3.sourceLabel,
      },
      {
        id: `${docId}-cq-4`,
        question: 'Can Clause 7 include a Permitted Transfer exception for corporate affiliates or mergers without triggering Landlord recapture?',
        relatedClauseRef: c7.clauseNumber,
        rationale: 'Prevents routine corporate changes from triggering lease consent or loss of office space.',
        priority: 'Medium',
        sourceLabel: c7.sourceLabel,
      },
      {
        id: `${docId}-cq-5`,
        question: 'Which arbitration organization and fee-allocation rules should govern disputes under Clause 8?',
        relatedClauseRef: c8.clauseNumber,
        rationale: 'Specifying AAA or JAMS avoids procedural deadlock if a dispute arises.',
        priority: 'Low',
        sourceLabel: c8.sourceLabel,
      },
    ],
  };

  saveAnalysis(analysis);
  logActivity(
    sessionId,
    docId,
    'Sample workspace initialized',
    `Pre-loaded "${docRecord.displayName}" (${clauses.length} clauses, 7 risk categories verified) so you can inspect analysis features right away.`
  );
}
