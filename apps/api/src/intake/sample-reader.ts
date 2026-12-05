import type { DocTypeKey, FieldKey } from './doc-types';
import { DocumentReader, type BriefAnswer, type BriefInput, type CertificateAnswer, type CertificateInput, type InvoiceAnswer, type InvoiceInput, type LetterAnswer, type LetterInput, type MinutesAnswer, type MinutesInput, type ScreenAnswer, type ScreenInput, type ProjectAnswer, type ProjectInput, type ReadInput, type ReaderAnswer, type Reading } from './reader';

interface SamplePaper { file: string; lot?: string; project?: string; docType: DocTypeKey; title: string; number: string; issuedOn: string; issuer: string; fields: Record<string, string>; step?: string; folder?: string; folderCode?: string }

const SAMPLE_PROJECT = '99';
const usage = { inputTokens: 0, outputTokens: 0 };

/**
 * A stand-in for the AI reader on a developer's machine (INTAKE_READER=sample): it knows the papers in scripts/sample-docs
 * («Dự án mẫu» and the brand-new «Hồng Lĩnh Garden») by file name and answers what a good read of them gives; anything else it does not recognise.
 * The rest of the pipeline (auto-filing, confirmation by the data owner, the trash folder) runs for real.
 * Never set on production.
 */
export class SampleReader extends DocumentReader {
  private papers?: Promise<Map<string, SamplePaper>>;

  configured() { return true; }

  /** Rates every competency at the level the seat needs, so a developer can walk the hiring flow. */
  async screen(input: ScreenInput): Promise<ScreenAnswer> {
    return { summary: 'Bản đọc mẫu trên máy phát triển.', fit: 0.8, levels: input.competencies.map((c) => ({ competencyId: c.id, level: c.required, reason: 'Bản đọc mẫu' })) };
  }

  /** A fixed reading, so a developer can walk a letter in from scan to handler. */
  async letter(input: LetterInput): Promise<LetterAnswer> {
    return {
      kind: 'LETTER', number: '2974/SXD-QLN', issuedOn: '', counterpart: 'Sở Xây dựng', subject: input.fileName.replace(/\.[^.]+$/, ''), summary: 'Bản đọc mẫu trên máy phát triển.',
      fromState: true, urgent: false, projectCode: input.projects[0]?.code ?? '', seat: 'HOME-PMO-02', reason: 'Bản đọc mẫu', dueDays: 5,
    };
  }

  /** A fixed invoice, so a developer can walk the invoice check without the vendor. */
  async invoice(input: InvoiceInput): Promise<InvoiceAnswer> {
    return { isInvoice: true, number: '1234', series: '1C26TAA', issuedOn: '', sellerName: input.fileName.replace(/\.[^.]+$/, ''), sellerTaxCode: '', buyerTaxCode: '', beforeTax: 0, vat: 0, total: 0 };
  }

  /** A fixed draft, so a developer can walk the minutes form without the vendor. */
  async minutes(input: MinutesInput): Promise<MinutesAnswer> {
    return {
      summary: 'Bản soạn mẫu trên máy phát triển.', decisions: ['Thống nhất theo chương trình họp.'],
      conclusions: [{ content: 'Rà soát việc quá hạn và báo lại', ownerSeat: input.seats[0]?.code ?? '', dueOn: input.heldOn }],
    };
  }

  /** A fixed reading, so a developer can walk the certificate check without the vendor. */
  async certificate(input: CertificateInput): Promise<CertificateAnswer> {
    return { readable: true, reason: '', fields: [{ key: 'address', value: `Bản đọc mẫu: ${input.fileName}`, page: 1 }], officers: [], members: [] };
  }

  async brief(input: BriefInput): Promise<BriefAnswer> {
    return Object.fromEntries(input.sections.map((x) => [x.key, '- Bản soạn mẫu trên máy phát triển.']));
  }

  private load() {
    const at = (f: string) => new URL(`../../scripts/sample-docs/${f}`, import.meta.url).href;
    this.papers ??= Promise.all([import(at('g09.mjs')), import(at('sale.mjs')), import(at('new.mjs'))])
      .then(([g09, sale, fresh]) => new Map([
        ...(g09.DOCS as SamplePaper[]).map((d) => ({ ...d, lot: g09.LOT, project: SAMPLE_PROJECT })),
        ...(sale.SALE_DOCS as SamplePaper[]).map((d) => ({ ...d, project: SAMPLE_PROJECT })),
        // The brand-new project gets its code when the tester creates it, so its papers name no project.
        ...(fresh.NEW_DOCS as SamplePaper[]).map((d) => ({ ...d, lot: fresh.NEW_LOT })),
        ...(fresh.NEW_LEGAL as SamplePaper[]),
      ].map((d) => [d.file, d])));
    return this.papers;
  }

  async read(input: ReadInput): Promise<ReaderAnswer> {
    const p = (await this.load()).get(input.fileName);
    const unknown: Reading = { docType: 'UNKNOWN', typeConfidence: 0.3, title: '', number: '', issuedOn: '', issuer: '', signed: false, lotCode: '', stepCode: '', folderIndex: -1, folderConfidence: 0, fields: [], summary: 'Không phải tài liệu của dự án.' };
    if (!p) return { reading: unknown, models: ['sample'], usage };
    const path = (f: string) => f.split(' — ')[0]!;
    const folderIndex = p.folderCode
      ? input.folders.findIndex((f) => path(f).split(' / ').some((seg) => seg.startsWith(`${p.folderCode} `)))
      : input.folders.findIndex((f) => path(f).split(' / ').some((seg) => seg.startsWith(`${p.lot} `)) && path(f).split(' / ').at(-1)!.replace(/^\d+ /, '') === p.folder);
    return {
      reading: {
        docType: p.docType, typeConfidence: 0.99, title: p.title, number: p.number, issuedOn: p.issuedOn, issuer: p.issuer, signed: true,
        lotCode: p.step ? p.lot! : '', stepCode: p.step ?? '', folderIndex, folderConfidence: folderIndex < 0 ? 0 : 0.99,
        fields: Object.entries(p.fields).map(([key, value]) => ({ key: key as FieldKey, value: String(value), confidence: 0.99, page: 1 })),
        summary: p.title,
      },
      models: ['sample'],
      usage,
    };
  }

  async project(input: ProjectInput): Promise<ProjectAnswer> {
    const code = (await this.load()).get(input.fileName)?.project ?? '';
    return { code, confidence: code ? 0.99 : 0, models: ['sample'], usage };
  }
}
