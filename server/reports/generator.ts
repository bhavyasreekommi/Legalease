import PDFDocument from 'pdfkit';
import {
  Document as DocxDocument,
  HeadingLevel,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
  BorderStyle,
} from 'docx';
import type {
  DocumentAnalysis,
  DocumentRecord,
  LegalClause,
  ReportSectionId,
} from '../../shared/types';
import { REPORT_SECTIONS } from '../../shared/types';

export interface ReportPayload {
  document: DocumentRecord;
  clauses: LegalClause[];
  analysis: DocumentAnalysis;
  selectedSections: ReportSectionId[];
}

export function buildReportFilename(doc: DocumentRecord, format: 'pdf' | 'docx' | 'txt'): string {
  const base = doc.displayName
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 60) || 'LegalEase_Report';
  return `${base}_LegalEase_Report.${format}`;
}

export function generateTxtReport(payload: ReportPayload): string {
  const { document: doc, clauses, analysis, selectedSections } = payload;
  const has = (id: ReportSectionId) => selectedSections.includes(id);
  const lines: string[] = [];

  lines.push('='.repeat(72));
  lines.push('LEGALEASE AI — PLAIN-LANGUAGE LEGAL ANALYSIS REPORT');
  lines.push('='.repeat(72));
  lines.push(`Document: ${doc.displayName}`);
  lines.push(`Generated: ${new Date().toISOString().slice(0, 19).replace('T', ' ')} UTC`);
  lines.push(`Model / Provider: ${analysis.modelUsed} (${analysis.providerUsed})`);
  lines.push(`Included Sections: ${selectedSections.length} of ${REPORT_SECTIONS.length}`);
  lines.push('Notice: Informational summary only — not legal advice.');
  lines.push('');

  if (has('doc_info')) {
    lines.push('1. DOCUMENT INFORMATION');
    lines.push('-'.repeat(40));
    lines.push(`File Name: ${doc.filename}`);
    lines.push(`Format: ${doc.format.toUpperCase()}`);
    lines.push(`Pages: ${doc.pageCount !== null ? doc.pageCount : 'N/A (no fixed pages in DOCX/TXT)'}`);
    lines.push(`Size: ${(doc.sizeBytes / 1024).toFixed(1)} KB`);
    lines.push(`OCR Used: ${doc.ocrUsed ? `Yes (${doc.ocrPagesCount} page(s))` : 'No'}`);
    lines.push(`Extracted Clauses: ${doc.clauseCount}`);
    lines.push(`Indexed Chunks: ${doc.chunkCount}`);
    lines.push(`Embedding Model: ${doc.embeddingModel}`);
    lines.push('');
  }

  if (has('exec_summary')) {
    lines.push('2. EXECUTIVE SUMMARY');
    lines.push('-'.repeat(40));
    lines.push(`Document Type: ${analysis.summary.documentType}`);
    lines.push(`Purpose: ${analysis.summary.purpose}`);
    lines.push(`Governing Law: ${analysis.summary.governingLaw}`);
    lines.push(`Termination Summary: ${analysis.summary.terminationSummary}`);
    if (analysis.summary.concerns.length > 0) {
      lines.push('Primary Concerns:');
      analysis.summary.concerns.forEach((c) => lines.push(`  - ${c}`));
    }
    lines.push('');
  }

  if (has('doc_overview')) {
    lines.push('3. DOCUMENT OVERVIEW');
    lines.push('-'.repeat(40));
    lines.push('Important Terms:');
    analysis.summary.importantTerms.forEach((t) => lines.push(`  - ${t}`));
    lines.push('Payment Conditions:');
    analysis.summary.paymentConditions.forEach((t) => lines.push(`  - ${t}`));
    lines.push('Key Dates Summary:');
    analysis.summary.keyDatesSummary.forEach((t) => lines.push(`  - ${t}`));
    lines.push('');
  }

  if (has('parties')) {
    lines.push('4. PARTIES INVOLVED');
    lines.push('-'.repeat(40));
    if (analysis.summary.parties.length === 0) {
      lines.push('No explicit parties identified.');
    } else {
      analysis.summary.parties.forEach((p) => lines.push(`  - ${p}`));
    }
    lines.push('');
  }

  if (has('clauses')) {
    lines.push('5. IMPORTANT CLAUSES WITH PLAIN-LANGUAGE EXPLANATIONS');
    lines.push('-'.repeat(40));
    for (const ce of analysis.clauseExplanations) {
      lines.push(`[${ce.sourceLabel}] ${ce.sectionHeading}`);
      lines.push(`  Plain Explanation: ${ce.plainExplanation}`);
      lines.push(`  Practical Meaning: ${ce.practicalMeaning}`);
      lines.push(`  Who is Affected: ${ce.whoIsAffected}`);
      lines.push(`  Action / Responsibility: ${ce.actionOrResponsibility}`);
      lines.push(`  Conditions / Exceptions: ${ce.conditionsAndExceptions}`);
      if (ce.uncertaintyFlag) lines.push(`  Uncertainty Note: ${ce.uncertaintyFlag}`);
      lines.push('');
    }
  }

  if (has('obligations')) {
    lines.push('6. PARTY-WISE OBLIGATIONS');
    lines.push('-'.repeat(40));
    for (const ob of analysis.obligations) {
      lines.push(`- [${ob.party} | ${ob.category}] ${ob.title}`);
      lines.push(`  ${ob.description}`);
      lines.push(`  Source: ${ob.sourceLabel}${ob.deadlineRef ? ` | Timing: ${ob.deadlineRef}` : ''}`);
    }
    lines.push('');
  }

  if (has('deadlines')) {
    lines.push('7. IMPORTANT DEADLINES');
    lines.push('-'.repeat(40));
    for (const dl of analysis.deadlines) {
      lines.push(`- [${dl.deadlineType.toUpperCase()}] ${dl.event}: ${dl.dateOrDuration}`);
      lines.push(`  Responsible: ${dl.responsibleParty} | Source: ${dl.sourceLabel}`);
    }
    lines.push('');
  }

  if (has('risks')) {
    lines.push('8. POTENTIAL RISK ANALYSIS (7 CATEGORIES)');
    lines.push('-'.repeat(40));
    if (analysis.risks.length === 0) {
      lines.push('No material legal risks identified in the extracted text.');
    } else {
      for (const rk of analysis.risks) {
        lines.push(`- [${rk.severity.toUpperCase()}] ${rk.title}`);
        lines.push(`  Category: ${rk.category} | Source: ${rk.sourceLabel}`);
        lines.push(`  Explanation: ${rk.plainExplanation}`);
        lines.push(`  Why It Matters: ${rk.whyItMatters}`);
        lines.push(`  Implications: ${rk.practicalImplications}`);
        lines.push('');
      }
    }
  }

  if (has('counsel_questions')) {
    lines.push('9. COUNSEL CLARIFICATION QUESTIONS');
    lines.push('-'.repeat(40));
    for (const q of analysis.counselQuestions) {
      lines.push(`- [${q.priority}] ${q.question}`);
      lines.push(`  Rationale: ${q.rationale} (Ref: ${q.sourceLabel})`);
    }
    lines.push('');
  }

  if (has('terminology')) {
    lines.push('10. LEGAL TERMINOLOGY & CONTEXTUAL GLOSSARY');
    lines.push('-'.repeat(40));
    for (const g of analysis.glossary) {
      lines.push(`- ${g.term} (${g.sourceLabel})`);
      lines.push(`  Plain Definition: ${g.plainDefinition}`);
      lines.push(`  Meaning in This Document: ${g.documentMeaning}`);
    }
    lines.push('');
  }

  if (has('sources')) {
    lines.push('11. SOURCE REFERENCES');
    lines.push('-'.repeat(40));
    for (const c of clauses) {
      lines.push(`- ${c.sourceLabel}: ${c.sectionHeading}`);
    }
    lines.push('');
  }

  if (has('disclaimer')) {
    lines.push('12. ANALYSIS LIMITATIONS AND LEGAL DISCLAIMER');
    lines.push('-'.repeat(40));
    lines.push(analysis.limitationsNote);
    lines.push(analysis.summary.jurisdictionNotice);
    lines.push(
      'Privacy & External AI Notice: When live AI analysis or OCR runs, document excerpts are sent to the configured external AI provider (Google Gemini or OpenAI). LegalEase AI provides informational analysis only and is not a substitute for qualified legal counsel.'
    );
    lines.push('');
  }

  return lines.join('\n');
}

export function generatePdfReport(payload: ReportPayload): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const { document: doc, clauses, analysis, selectedSections } = payload;
    const has = (id: ReportSectionId) => selectedSections.includes(id);

    const pdf = new PDFDocument({
      size: 'LETTER',
      margins: { top: 54, bottom: 54, left: 54, right: 54 },
      bufferPages: true,
      info: {
        Title: `LegalEase AI Report - ${doc.displayName}`,
        Author: 'LegalEase AI',
        Subject: 'Plain-language legal document analysis',
      },
    });

    const buffers: Buffer[] = [];
    pdf.on('data', (chunk: Buffer) => buffers.push(chunk));
    pdf.on('end', () => resolve(Buffer.concat(buffers)));
    pdf.on('error', reject);

    const navy = '#0f172a';
    const slate = '#334155';
    const muted = '#64748b';
    const accent = '#1d4ed8';
    const hairline = '#cbd5e1';

    // Title Page
    pdf.rect(0, 0, pdf.page.width, 180).fill('#0b1220');
    pdf.fillColor('#38bdf8').fontSize(10).font('Helvetica-Bold').text('LEGALEASE AI', 54, 58);
    pdf
      .fillColor('#f8fafc')
      .fontSize(24)
      .font('Helvetica-Bold')
      .text('Plain-Language Legal Analysis Report', 54, 82, { width: 500 });
    pdf
      .fillColor('#cbd5e1')
      .fontSize(11)
      .font('Helvetica')
      .text(doc.displayName, 54, 134, { width: 500 });

    pdf.y = 220;
    pdf.fillColor(navy).fontSize(12).font('Helvetica-Bold').text('Report Metadata', 54, pdf.y);
    pdf.moveDown(0.5);
    pdf.font('Helvetica').fontSize(10).fillColor(slate);
    const metaRows: Array<[string, string]> = [
      ['Document Name', doc.displayName],
      ['Original File', doc.filename],
      ['Format', doc.format.toUpperCase()],
      ['Pages', doc.pageCount !== null ? String(doc.pageCount) : 'Not applicable (DOCX/TXT)'],
      ['Clauses Identified', String(doc.clauseCount)],
      ['Document Type', analysis.summary.documentType],
      ['Generated On', new Date().toISOString().slice(0, 10)],
      ['AI Model', `${analysis.modelUsed} (${analysis.providerUsed})`],
    ];
    for (const [k, v] of metaRows) {
      pdf.font('Helvetica-Bold').text(`${k}: `, { continued: true }).font('Helvetica').text(v);
      pdf.moveDown(0.25);
    }

    pdf.moveDown(1.5);
    pdf
      .rect(54, pdf.y, pdf.page.width - 108, 66)
      .fillAndStroke('#f1f5f9', hairline);
    pdf
      .fillColor(navy)
      .fontSize(9)
      .font('Helvetica-Bold')
      .text('Important Legal Notice', 68, pdf.y + 12);
    pdf
      .fillColor(slate)
      .fontSize(8.5)
      .font('Helvetica')
      .text(
        'This report is generated for informational plain-language interpretation only and does not constitute legal advice. Severity ratings indicate human review priority rather than legal determinations. Verify all conclusions with a licensed attorney in the relevant jurisdiction.',
        68,
        pdf.y + 4,
        { width: pdf.page.width - 136 }
      );

    pdf.addPage();

    const sectionTitle = (title: string) => {
      if (pdf.y > pdf.page.height - 140) pdf.addPage();
      pdf.moveDown(0.8);
      pdf.fillColor(accent).fontSize(13).font('Helvetica-Bold').text(title);
      pdf.moveTo(54, pdf.y + 2).lineTo(pdf.page.width - 54, pdf.y + 2).strokeColor(hairline).lineWidth(0.75).stroke();
      pdf.moveDown(0.5);
      pdf.fillColor(slate).font('Helvetica').fontSize(9.5);
    };

    const bulletList = (items: string[]) => {
      for (const item of items) {
        if (pdf.y > pdf.page.height - 80) pdf.addPage();
        pdf.fillColor(slate).font('Helvetica').fontSize(9.5).text(`•  ${item}`, { indent: 8 });
        pdf.moveDown(0.2);
      }
    };

    if (has('doc_info')) {
      sectionTitle('1. Document Information');
      bulletList([
        `File: ${doc.filename} (${doc.format.toUpperCase()}, ${(doc.sizeBytes / 1024).toFixed(1)} KB)`,
        `Page Count: ${doc.pageCount !== null ? `${doc.pageCount} page(s)` : 'N/A — DOCX/TXT cite section & clause only'}`,
        `OCR Applied: ${doc.ocrUsed ? `Yes (${doc.ocrPagesCount} page(s))` : 'No'}`,
        `Extracted Structure: ${doc.clauseCount} clauses, ${doc.chunkCount} vector chunks`,
        `Embedding Backend: ${doc.embeddingModel}`,
      ]);
    }

    if (has('exec_summary')) {
      sectionTitle('2. Executive Summary');
      pdf.font('Helvetica-Bold').fillColor(navy).text('Purpose: ', { continued: true }).font('Helvetica').fillColor(slate).text(analysis.summary.purpose);
      pdf.moveDown(0.3);
      pdf.font('Helvetica-Bold').fillColor(navy).text('Governing Law: ', { continued: true }).font('Helvetica').fillColor(slate).text(analysis.summary.governingLaw);
      pdf.moveDown(0.3);
      pdf.font('Helvetica-Bold').fillColor(navy).text('Termination Summary: ', { continued: true }).font('Helvetica').fillColor(slate).text(analysis.summary.terminationSummary);
      if (analysis.summary.concerns.length > 0) {
        pdf.moveDown(0.3);
        pdf.font('Helvetica-Bold').fillColor(navy).text('Key Concerns:');
        bulletList(analysis.summary.concerns);
      }
    }

    if (has('doc_overview')) {
      sectionTitle('3. Document Overview');
      pdf.font('Helvetica-Bold').fillColor(navy).text('Important Terms');
      bulletList(analysis.summary.importantTerms);
      pdf.moveDown(0.25);
      pdf.font('Helvetica-Bold').fillColor(navy).text('Payment Conditions');
      bulletList(analysis.summary.paymentConditions);
      pdf.moveDown(0.25);
      pdf.font('Helvetica-Bold').fillColor(navy).text('Key Dates');
      bulletList(analysis.summary.keyDatesSummary);
    }

    if (has('parties')) {
      sectionTitle('4. Parties Involved');
      bulletList(analysis.summary.parties.length ? analysis.summary.parties : ['No explicit parties identified.']);
    }

    if (has('clauses')) {
      sectionTitle('5. Important Clauses with Plain-Language Explanations');
      for (const ce of analysis.clauseExplanations) {
        if (pdf.y > pdf.page.height - 130) pdf.addPage();
        pdf.fillColor(navy).font('Helvetica-Bold').fontSize(10).text(`${ce.sourceLabel} — ${ce.sectionHeading}`);
        pdf.font('Helvetica').fontSize(9).fillColor(slate);
        pdf.text(`Plain Explanation: ${ce.plainExplanation}`);
        pdf.text(`Practical Meaning: ${ce.practicalMeaning}`);
        pdf.text(`Who is Affected: ${ce.whoIsAffected} | Responsibility: ${ce.actionOrResponsibility}`);
        pdf.text(`Conditions / Exceptions: ${ce.conditionsAndExceptions}`);
        if (ce.uncertaintyFlag) {
          pdf.fillColor('#b45309').text(`Uncertainty Note: ${ce.uncertaintyFlag}`);
        }
        pdf.moveDown(0.5);
      }
    }

    if (has('obligations')) {
      sectionTitle('6. Party-Wise Obligations');
      for (const ob of analysis.obligations) {
        if (pdf.y > pdf.page.height - 90) pdf.addPage();
        pdf.fillColor(navy).font('Helvetica-Bold').fontSize(9.5).text(`${ob.title}  [${ob.party} · ${ob.category}]`);
        pdf.fillColor(slate).font('Helvetica').fontSize(9).text(ob.description);
        pdf.fillColor(muted).fontSize(8.5).text(`Source: ${ob.sourceLabel}${ob.deadlineRef ? ` · Timing: ${ob.deadlineRef}` : ''}`);
        pdf.moveDown(0.35);
      }
    }

    if (has('deadlines')) {
      sectionTitle('7. Important Deadlines');
      for (const dl of analysis.deadlines) {
        if (pdf.y > pdf.page.height - 75) pdf.addPage();
        pdf.fillColor(navy).font('Helvetica-Bold').fontSize(9.5).text(`${dl.event} — ${dl.dateOrDuration}`);
        pdf.fillColor(muted).font('Helvetica').fontSize(8.5).text(`Type: ${dl.deadlineType} · Responsible: ${dl.responsibleParty} · Source: ${dl.sourceLabel}`);
        pdf.moveDown(0.25);
      }
    }

    if (has('risks')) {
      sectionTitle('8. Potential Risk Analysis');
      if (analysis.risks.length === 0) {
        pdf.text('No material legal risks identified in the extracted document.');
      } else {
        for (const rk of analysis.risks) {
          if (pdf.y > pdf.page.height - 130) pdf.addPage();
          const sevColor =
            rk.severity === 'High' ? '#b91c1c' : rk.severity === 'Medium' ? '#b45309' : '#334155';
          pdf.fillColor(sevColor).font('Helvetica-Bold').fontSize(10).text(`[${rk.severity} Review Priority] ${rk.title}`);
          pdf.fillColor(muted).font('Helvetica').fontSize(8.5).text(`Category: ${rk.category} · Source: ${rk.sourceLabel}`);
          pdf.fillColor(slate).fontSize(9).text(rk.plainExplanation);
          pdf.text(`Why It Matters: ${rk.whyItMatters}`);
          pdf.text(`Implications: ${rk.practicalImplications}`);
          pdf.moveDown(0.5);
        }
      }
    }

    if (has('counsel_questions')) {
      sectionTitle('9. Counsel Clarification Questions');
      for (const q of analysis.counselQuestions) {
        if (pdf.y > pdf.page.height - 80) pdf.addPage();
        pdf.fillColor(navy).font('Helvetica-Bold').fontSize(9.5).text(`[${q.priority}] ${q.question}`);
        pdf.fillColor(slate).font('Helvetica').fontSize(9).text(`Rationale: ${q.rationale} (Source: ${q.sourceLabel})`);
        pdf.moveDown(0.3);
      }
    }

    if (has('terminology')) {
      sectionTitle('10. Legal Terminology');
      for (const g of analysis.glossary) {
        if (pdf.y > pdf.page.height - 80) pdf.addPage();
        pdf.fillColor(navy).font('Helvetica-Bold').fontSize(9.5).text(`${g.term} (${g.sourceLabel})`);
        pdf.fillColor(slate).font('Helvetica').fontSize(9).text(`Plain Definition: ${g.plainDefinition}`);
        pdf.text(`In This Document: ${g.documentMeaning}`);
        pdf.moveDown(0.3);
      }
    }

    if (has('sources')) {
      sectionTitle('11. Source References');
      bulletList(clauses.map((c) => `${c.sourceLabel}: ${c.sectionHeading}`));
    }

    if (has('disclaimer')) {
      sectionTitle('12. Analysis Limitations and Legal Disclaimer');
      pdf.fillColor(slate).font('Helvetica').fontSize(9).text(analysis.limitationsNote);
      pdf.moveDown(0.3);
      pdf.text(analysis.summary.jurisdictionNotice);
      pdf.moveDown(0.3);
      pdf.text(
        'Data Processing Disclosure: Document excerpts are sent to the configured AI provider (Google Gemini or OpenAI) when live AI analysis or OCR is performed. Do not treat AI output as confidential attorney-client work product.'
      );
    }

    // Add consistent page numbers on every page after the title page
    const range = pdf.bufferedPageRange();
    for (let i = 0; i < range.count; i++) {
      pdf.switchToPage(i);
      if (i === 0) continue;
      pdf
        .fillColor(muted)
        .font('Helvetica')
        .fontSize(8)
        .text(
          `LegalEase AI  ·  ${doc.displayName}  ·  Page ${i + 1} of ${range.count}`,
          54,
          pdf.page.height - 34,
          { align: 'center', width: pdf.page.width - 108 }
        );
    }

    pdf.end();
  });
}

export async function generateDocxReport(payload: ReportPayload): Promise<Buffer> {
  const { document: doc, clauses, analysis, selectedSections } = payload;
  const has = (id: ReportSectionId) => selectedSections.includes(id);

  const children: Array<Paragraph | Table> = [];

  const addHeading = (text: string) => {
    children.push(
      new Paragraph({
        text,
        heading: HeadingLevel.HEADING_1,
        spacing: { before: 280, after: 120 },
      })
    );
  };

  const addBody = (text: string, opts: { bold?: boolean; italics?: boolean; color?: string } = {}) => {
    children.push(
      new Paragraph({
        spacing: { after: 80 },
        children: [
          new TextRun({
            text,
            bold: opts.bold,
            italics: opts.italics,
            color: opts.color || '1e293b',
            size: 20,
          }),
        ],
      })
    );
  };

  const addBullet = (text: string) => {
    children.push(
      new Paragraph({
        text,
        bullet: { level: 0 },
        spacing: { after: 50 },
      })
    );
  };

  const makeSimpleTable = (headers: string[], rows: string[][]) => {
    const headerRow = new TableRow({
      children: headers.map(
        (h) =>
          new TableCell({
            shading: { fill: '0f172a' },
            children: [
              new Paragraph({
                children: [new TextRun({ text: h, bold: true, color: 'f8fafc', size: 18 })],
              }),
            ],
          })
      ),
    });

    const dataRows = rows.map(
      (r) =>
        new TableRow({
          children: r.map(
            (val) =>
              new TableCell({
                borders: {
                  bottom: { style: BorderStyle.SINGLE, size: 4, color: 'cbd5e1' },
                },
                children: [
                  new Paragraph({
                    children: [new TextRun({ text: val, size: 18, color: '1e293b' })],
                  }),
                ],
              })
          ),
        })
    );

    children.push(
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows: [headerRow, ...dataRows],
      })
    );
  };

  // Title section
  children.push(
    new Paragraph({
      spacing: { before: 120, after: 80 },
      children: [new TextRun({ text: 'LEGALEASE AI', bold: true, color: '1d4ed8', size: 22 })],
    }),
    new Paragraph({
      text: 'Plain-Language Legal Analysis Report',
      heading: HeadingLevel.TITLE,
      spacing: { after: 100 },
    }),
    addBodyParagraph(doc.displayName, true),
    addBodyParagraph(`Generated: ${new Date().toISOString().slice(0, 10)} · Model: ${analysis.modelUsed}`),
    addBodyParagraph(
      'Informational analysis only. Not legal advice. Consult a qualified attorney in the relevant jurisdiction.',
      false,
      true
    )
  );

  if (has('doc_info')) {
    addHeading('1. Document Information');
    makeSimpleTable(
      ['Property', 'Value'],
      [
        ['Display Name', doc.displayName],
        ['Original File', doc.filename],
        ['Format', doc.format.toUpperCase()],
        ['Pages', doc.pageCount !== null ? String(doc.pageCount) : 'N/A (DOCX/TXT)'],
        ['Clauses Extracted', String(doc.clauseCount)],
        ['OCR Used', doc.ocrUsed ? `Yes (${doc.ocrPagesCount} page(s))` : 'No'],
        ['Embedding Model', doc.embeddingModel],
      ]
    );
  }

  if (has('exec_summary')) {
    addHeading('2. Executive Summary');
    addBody(`Document Type: ${analysis.summary.documentType}`, { bold: true });
    addBody(analysis.summary.purpose);
    addBody(`Governing Law: ${analysis.summary.governingLaw}`);
    addBody(`Termination Summary: ${analysis.summary.terminationSummary}`);
  }

  if (has('doc_overview')) {
    addHeading('3. Document Overview');
    addBody('Important Terms', { bold: true });
    analysis.summary.importantTerms.forEach(addBullet);
    addBody('Payment Conditions', { bold: true });
    analysis.summary.paymentConditions.forEach(addBullet);
    addBody('Key Dates', { bold: true });
    analysis.summary.keyDatesSummary.forEach(addBullet);
  }

  if (has('parties')) {
    addHeading('4. Parties Involved');
    (analysis.summary.parties.length ? analysis.summary.parties : ['None identified']).forEach(addBullet);
  }

  if (has('clauses')) {
    addHeading('5. Important Clauses with Plain-Language Explanations');
    for (const ce of analysis.clauseExplanations) {
      addBody(`${ce.sourceLabel} — ${ce.sectionHeading}`, { bold: true });
      addBody(`Plain Explanation: ${ce.plainExplanation}`);
      addBody(`Practical Meaning: ${ce.practicalMeaning}`);
      addBody(`Affected: ${ce.whoIsAffected} · Conditions: ${ce.conditionsAndExceptions}`, { italics: true });
    }
  }

  if (has('obligations')) {
    addHeading('6. Party-Wise Obligations');
    if (analysis.obligations.length > 0) {
      makeSimpleTable(
        ['Party', 'Category', 'Title', 'Timing', 'Source'],
        analysis.obligations.map((o) => [
          o.party,
          o.category,
          o.title,
          o.deadlineRef || '—',
          o.sourceLabel,
        ])
      );
    } else {
      addBody('No explicit obligations extracted.');
    }
  }

  if (has('deadlines')) {
    addHeading('7. Important Deadlines');
    if (analysis.deadlines.length > 0) {
      makeSimpleTable(
        ['Event', 'Date / Duration', 'Type', 'Responsible', 'Source'],
        analysis.deadlines.map((d) => [
          d.event,
          d.dateOrDuration,
          d.deadlineType,
          d.responsibleParty,
          d.sourceLabel,
        ])
      );
    } else {
      addBody('No explicit deadlines extracted.');
    }
  }

  if (has('risks')) {
    addHeading('8. Potential Risk Analysis');
    for (const rk of analysis.risks) {
      addBody(`[${rk.severity}] ${rk.title} (${rk.category})`, { bold: true });
      addBody(rk.plainExplanation);
      addBody(`Why It Matters: ${rk.whyItMatters}`);
      addBody(`Source: ${rk.sourceLabel}`, { italics: true });
    }
    if (analysis.risks.length === 0) addBody('No material legal risks identified.');
  }

  if (has('counsel_questions')) {
    addHeading('9. Counsel Clarification Questions');
    for (const q of analysis.counselQuestions) {
      addBullet(`[${q.priority}] ${q.question} — ${q.rationale} (${q.sourceLabel})`);
    }
  }

  if (has('terminology')) {
    addHeading('10. Legal Terminology');
    for (const g of analysis.glossary) {
      addBody(`${g.term} (${g.sourceLabel})`, { bold: true });
      addBody(`Plain Definition: ${g.plainDefinition}`);
      addBody(`Meaning in This Document: ${g.documentMeaning}`);
    }
  }

  if (has('sources')) {
    addHeading('11. Source References');
    clauses.forEach((c) => addBullet(`${c.sourceLabel}: ${c.sectionHeading}`));
  }

  if (has('disclaimer')) {
    addHeading('12. Analysis Limitations and Legal Disclaimer');
    addBody(analysis.limitationsNote);
    addBody(analysis.summary.jurisdictionNotice);
  }

  const docx = new DocxDocument({
    sections: [{ children }],
  });

  return Packer.toBuffer(docx);
}

function addBodyParagraph(text: string, bold = false, italics = false): Paragraph {
  return new Paragraph({
    spacing: { after: 80 },
    children: [new TextRun({ text, bold, italics, size: 20, color: '334155' })],
  });
}
