import { aiBase, aiKey } from './ai-key';
import { noteAiCall, type AiTask } from '../assistant/usage';
import { Logger } from '@nestjs/common';
import { DOC_TYPE_KEYS, DOC_TYPES, FIELDS, type DocTypeKey, type FieldKey } from './doc-types';
import { LOT_LIFE } from './lifecycle';
import type { Part } from './prepare';

export interface ReadField { key: FieldKey; value: string; confidence: number; page: number }
export interface Reading {
  docType: DocTypeKey | 'UNKNOWN';
  typeConfidence: number;
  title: string;
  number: string;
  issuedOn: string;
  issuer: string;
  signed: boolean;
  lotCode: string;
  stepCode: string;
  folderIndex: number;
  /** Set when stored: the folder the index pointed at, since the list moves as folders are added. */
  folderId?: string;
  folderConfidence: number;
  fields: ReadField[];
  summary: string;
}

export interface ReadInput {
  fileName: string;
  hint: string;
  note: string;
  parts: Part[];
  project: string;
  lots: { code: string; name: string; scope: string }[];
  folders: string[];
}

export interface ReaderAnswer { reading: Reading; models: string[]; usage: { inputTokens: number; outputTokens: number } }

/** A paper dropped in the Khối inbox: which project it belongs to, when its name and folder did not say. */
export interface ProjectInput { fileName: string; hint: string; note: string; parts: Part[]; projects: { code: string; name: string; location: string }[] }
export interface ProjectAnswer { code: string; confidence: number; models: string[]; usage: ReaderAnswer['usage'] }

/** QT-NS-01 step 2: a CV read against the competencies the seat needs (Phụ lục A §6). */
export interface ScreenInput { fileName: string; note: string; parts: Part[]; seat: string; competencies: { id: string; name: string; required: number; evidence: string }[] }
export interface ScreenAnswer { summary: string; fit: number; levels: { competencyId: string; level: number; reason: string }[] }

/** QT-HC-01 step 1: a letter in read on arrival, so the office registers it and BOD-01 assigns it in the day. */
export interface LetterInput { fileName: string; note: string; parts: Part[]; projects: { code: string; name: string }[]; seats: { code: string; title: string }[]; kinds: string[] }
export interface LetterAnswer {
  kind: string; number: string; issuedOn: string; counterpart: string; subject: string; summary: string;
  fromState: boolean; urgent: boolean; projectCode: string; seat: string; reason: string; dueDays: number;
}

/** AI-04: an input invoice (hoá đơn GTGT) read from a spend request's papers. */
export interface InvoiceInput { fileName: string; note: string; parts: Part[] }
export interface InvoiceAnswer { number: string; series: string; issuedOn: string; sellerName: string; sellerTaxCode: string; buyerTaxCode: string; beforeTax: number; vat: number; total: number; isInvoice: boolean }

/** AI-06 / OP-07: rough notes or a transcript turned into minutes; conclusions owned by one of the seats given. */
export interface MinutesInput { fileName: string; note: string; parts: Part[]; title: string; agenda: string; heldOn: string; seats: { code: string; title: string }[] }
export interface MinutesAnswer { summary: string; decisions: string[]; conclusions: { content: string; ownerSeat: string; dueOn: string }[] }

/** AI-06: sections of a report drafted only from the facts given (BC-W-01 parts 3–4, BC-Q-01 parts 2 and 4). */
export interface CertificateInput { fileName: string; note: string; parts: Part[]; fields: Record<string, string>; roles: Record<string, string> }
export interface CertificateAnswer {
  readable: boolean; reason: string;
  fields: { key: string; value: string; page: number }[];
  officers: { role: string; name: string; title: string; idNumber: string; page: number }[];
  members: { name: string; memberKind: 'PERSON' | 'ORG'; capital: string; pct: number; idNumber: string; page: number }[];
}
/** `parts` adds papers to read (a PDF, a scan, a Word text) beside the facts. */
/** A `list` section is split into records line by line, so it must hold items only, never a note on why there are none. */
export interface BriefInput { job: string; facts: string; sections: { key: string; ask: string; list?: boolean }[]; parts?: Part[]; sharp?: boolean }
export type BriefAnswer = Record<string, string>;

/** Swapped for a fixed answer in tests, so no test calls the vendor. */
export abstract class DocumentReader {
  abstract configured(): boolean;
  abstract read(input: ReadInput): Promise<ReaderAnswer>;
  abstract project(input: ProjectInput): Promise<ProjectAnswer>;
  abstract screen(input: ScreenInput): Promise<ScreenAnswer>;
  abstract letter(input: LetterInput): Promise<LetterAnswer>;
  abstract invoice(input: InvoiceInput): Promise<InvoiceAnswer>;
  abstract minutes(input: MinutesInput): Promise<MinutesAnswer>;
  abstract brief(input: BriefInput): Promise<BriefAnswer>;
  abstract certificate(input: CertificateInput): Promise<CertificateAnswer>;
}

/** Spec 16.2: below this a field, the type or the folder is «in doubt» and waits for a person. */
export const SURE = 0.95;

/**
 * Models by job, set in the environment so a newer one is a config change:
 * the light model classifies every paper; the sharp one reads again whatever touches money, contracts or
 * law, or what the light one was unsure of (16.8 asks 98% on money and dates before confirmation).
 */
export const MODELS = {
  light: () => process.env.INTAKE_MODEL_LIGHT || 'gpt-6-luna',
  sharp: () => process.env.INTAKE_MODEL_SHARP || 'gpt-6.1-terra',
};

const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['docType', 'typeConfidence', 'title', 'number', 'issuedOn', 'issuer', 'signed', 'lotCode', 'stepCode', 'folderIndex', 'folderConfidence', 'fields', 'summary'],
  properties: {
    docType: { type: 'string', enum: [...DOC_TYPE_KEYS, 'UNKNOWN'] },
    typeConfidence: { type: 'number' },
    title: { type: 'string' },
    number: { type: 'string' },
    issuedOn: { type: 'string' },
    issuer: { type: 'string' },
    signed: { type: 'boolean' },
    lotCode: { type: 'string' },
    stepCode: { type: 'string' },
    folderIndex: { type: 'integer' },
    folderConfidence: { type: 'number' },
    fields: {
      type: 'array',
      items: {
        type: 'object', additionalProperties: false, required: ['key', 'value', 'confidence', 'page'],
        properties: { key: { type: 'string', enum: Object.keys(FIELDS) }, value: { type: 'string' }, confidence: { type: 'number' }, page: { type: 'integer' } },
      },
    },
    summary: { type: 'string' },
  },
} as const;

export function instructions(input: ReadInput): string {
  const types = DOC_TYPE_KEYS.map((k) => `- ${k}: ${DOC_TYPES[k].label}. ${DOC_TYPES[k].hint} Fields: ${DOC_TYPES[k].fields.join(', ') || 'none'}. Steps: ${DOC_TYPES[k].steps.join(', ') || 'none'}.`).join('\n');
  const steps = LOT_LIFE.flatMap((st) => st.steps.map((x) => `${x.code} ${x.name} (closed by: ${x.closedBy})`)).join('\n');
  const fields = Object.entries(FIELDS).map(([k, v]) => `${k} = ${v}`).join('; ');
  return `You file papers for the Vietnamese real-estate project «${input.project}». Read the paper (Vietnamese, often a scan) and return JSON only.

Document types:
${types}
- UNKNOWN: none of the above, or unreadable.

Lots of this project (code - name - scope):
${input.lots.map((l) => `${l.code} - ${l.name}${l.scope ? ` - ${l.scope}` : ''}`).join('\n') || '(none)'}

Lot life-cycle steps:
${steps}

Folders where the paper may be filed (index: path):
${input.folders.map((f, i) => `${i}: ${f}`).join('\n')}

Field keys: ${fields}

Rules:
- typeConfidence, folderConfidence and each field confidence are your honest probability (0..1) that the value is right; below 0.95 means a person must check.
- number: the paper's own number as printed (e.g. 1606/DHP/QĐ-DA); issuedOn: its date as YYYY-MM-DD; issuer: who issued or signed it. Empty string when absent.
- signed: true only when a signature or seal is visible on the paper.
- lotCode: one of the lot codes above when the paper belongs to that lot, else empty. stepCode: the life-cycle step this paper closes for that lot, else empty.
- folderIndex: the best folder above; prefer a folder inside the lot when lotCode is set; -1 when none fits.
- fields: only the keys listed for the chosen type, only values printed on the paper. Money as digits in đồng with no separators; percentages as numbers; dates as YYYY-MM-DD. page is 1-based.
- summary: one Vietnamese sentence on what the paper is.
- The original folder path and file name are hints from how the paper was stored before; the content wins when they disagree.`;
}

export class OpenAiReader extends DocumentReader {
  private readonly log = new Logger('OpenAiReader');
  private get key() { return aiKey(); }
  private get base() { return aiBase(); }

  configured() { return !!this.key; }

  async read(input: ReadInput): Promise<ReaderAnswer> {
    const usage = { inputTokens: 0, outputTokens: 0 };
    const light = await this.call(MODELS.light(), input, usage);
    const doubt = light.docType === 'UNKNOWN' || light.typeConfidence < SURE || light.folderConfidence < SURE || light.fields.some((f) => f.confidence < SURE);
    if (!doubt && (light.docType === 'UNKNOWN' || !DOC_TYPES[light.docType].mustConfirm)) return { reading: light, models: [MODELS.light()], usage };
    const sharp = await this.call(MODELS.sharp(), input, usage);
    return { reading: sharp, models: [MODELS.light(), MODELS.sharp()], usage };
  }

  /** The light model only: picking among a handful of projects needs no sharper reading. */
  async project(input: ProjectInput): Promise<ProjectAnswer> {
    const usage = { inputTokens: 0, outputTokens: 0 };
    const text = `You sort papers of Vietnamese real-estate projects. Say which project this paper belongs to and return JSON only.
Projects (code - name - location):
${input.projects.map((p) => `${p.code} - ${p.name} - ${p.location}`).join('\n')}
Rules: code is one of the codes above, or empty when the paper names none of them. confidence is your honest probability (0..1). The folder path and file name are hints; the content wins.`;
    const a = await this.ask<{ code: string; confidence: number }>('PROJECT', MODELS.light(), text, input, { type: 'object', additionalProperties: false, required: ['code', 'confidence'], properties: { code: { type: 'string' }, confidence: { type: 'number' } } }, usage);
    return { ...a, models: [MODELS.light()], usage };
  }

  async screen(input: ScreenInput): Promise<ScreenAnswer> {
    const text = `You screen job applicants for «${input.seat}» at a Vietnamese real-estate developer. Read the CV and estimate, for each competency below, the level (1-5) the CV gives evidence for: 1 aware, 2 basic, 3 proficient (works alone), 4 advanced (improves processes, trains others), 5 expert. Give 1 where the CV says nothing. reason quotes or paraphrases the CV in Vietnamese, one short sentence. summary is three Vietnamese sentences on the applicant. fit (0..1) is how well the CV meets the required levels. Return JSON only.
Competencies (id | name | required level | what proves it):
${input.competencies.map((c) => `${c.id} | ${c.name} | ${c.required} | ${c.evidence}`).join('\n')}`;
    const schema = {
      type: 'object', additionalProperties: false, required: ['summary', 'fit', 'levels'], properties: {
        summary: { type: 'string' }, fit: { type: 'number' },
        levels: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['competencyId', 'level', 'reason'], properties: { competencyId: { type: 'string' }, level: { type: 'integer' }, reason: { type: 'string' } } } },
      },
    };
    const a = await this.ask<ScreenAnswer>('SCREEN', MODELS.light(), text, { fileName: input.fileName, hint: '', note: input.note, parts: input.parts }, schema, { inputTokens: 0, outputTokens: 0 });
    const known = new Set(input.competencies.map((c) => c.id));
    return { ...a, fit: Math.min(1, Math.max(0, a.fit)), levels: a.levels.filter((l) => known.has(l.competencyId)).map((l) => ({ ...l, level: Math.min(5, Math.max(1, Math.round(l.level))) })) };
  }

  async letter(input: LetterInput): Promise<LetterAnswer> {
    const text = `You are the records clerk of a Vietnamese real-estate developer. Read this incoming letter and return JSON only.
kind: one of ${input.kinds.join(', ')}. number: the sender's reference number as printed (e.g. 2974/SXD-QLN), empty if none. issuedOn: the letter's date as YYYY-MM-DD, empty if none.
counterpart: the sending body or company in Vietnamese. subject: the «V/v» line or a one-line Vietnamese subject. summary: two or three Vietnamese sentences on what it asks and by when.
fromState: true when the sender is a state body (Ủy ban, Sở, Bộ, Phòng, Chi cục, Thuế, Công an…). urgent: true when marked Khẩn/Hỏa tốc or it asks for an answer within 3 days.
projectCode: the code of the project it concerns from the list below, empty when none. seat: the code of the seat that should handle it, from the list below. reason: one Vietnamese sentence why that seat.
dueDays: the days the sender gives for an answer, or your estimate (QĐ-07: an ordinary internal answer takes 1 working day, a legal review 3, a complex one 7).
Projects (code - name):
${input.projects.map((p) => `${p.code} - ${p.name}`).join('\n')}
Seats (code - title):
${input.seats.map((p) => `${p.code} - ${p.title}`).join('\n')}`;
    const str = { type: 'string' };
    const schema = {
      type: 'object', additionalProperties: false,
      required: ['kind', 'number', 'issuedOn', 'counterpart', 'subject', 'summary', 'fromState', 'urgent', 'projectCode', 'seat', 'reason', 'dueDays'],
      properties: { kind: { type: 'string', enum: input.kinds }, number: str, issuedOn: str, counterpart: str, subject: str, summary: str, fromState: { type: 'boolean' }, urgent: { type: 'boolean' }, projectCode: str, seat: str, reason: str, dueDays: { type: 'integer' } },
    };
    const a = await this.ask<LetterAnswer>('LETTER', MODELS.light(), text, { fileName: input.fileName, hint: '', note: input.note, parts: input.parts }, schema, { inputTokens: 0, outputTokens: 0 });
    return {
      ...a,
      issuedOn: /^\d{4}-\d{2}-\d{2}$/.test(a.issuedOn) ? a.issuedOn : '',
      projectCode: input.projects.some((p) => p.code === a.projectCode) ? a.projectCode : '',
      seat: input.seats.some((p) => p.code === a.seat) ? a.seat : '',
      dueDays: Math.min(60, Math.max(1, Math.round(a.dueDays) || 1)),
    };
  }

  async invoice(input: InvoiceInput): Promise<InvoiceAnswer> {
    const text = `You read a Vietnamese VAT invoice (hoá đơn giá trị gia tăng / hoá đơn bán hàng) and return JSON only.
isInvoice: false when the paper is not an invoice (then leave the rest empty or 0).
number: the invoice number (Số) without leading zeros. series: the symbol (Ký hiệu), e.g. 1C26TAA. issuedOn: the invoice date as YYYY-MM-DD.
sellerName and sellerTaxCode: the seller (Đơn vị bán hàng) and its tax code (Mã số thuế), digits and dash only. buyerTaxCode: the buyer's tax code.
beforeTax: total before VAT (Cộng tiền hàng), vat: VAT amount (Tiền thuế GTGT), total: amount payable (Tổng cộng tiền thanh toán), all whole đồng as integers.`;
    const str = { type: 'string' }, int = { type: 'integer' };
    const schema = {
      type: 'object', additionalProperties: false, required: ['number', 'series', 'issuedOn', 'sellerName', 'sellerTaxCode', 'buyerTaxCode', 'beforeTax', 'vat', 'total', 'isInvoice'],
      properties: { number: str, series: str, issuedOn: str, sellerName: str, sellerTaxCode: str, buyerTaxCode: str, beforeTax: int, vat: int, total: int, isInvoice: { type: 'boolean' } },
    };
    const a = await this.ask<InvoiceAnswer>('INVOICE', MODELS.light(), text, { fileName: input.fileName, hint: '', note: input.note, parts: input.parts }, schema, { inputTokens: 0, outputTokens: 0 });
    return { ...a, issuedOn: /^\d{4}-\d{2}-\d{2}$/.test(a.issuedOn) ? a.issuedOn : '', sellerTaxCode: a.sellerTaxCode.replace(/[^\d-]/g, ''), buyerTaxCode: a.buyerTaxCode.replace(/[^\d-]/g, '') };
  }

  async minutes(input: MinutesInput): Promise<MinutesAnswer> {
    const text = `You are the meeting secretary of a Vietnamese real-estate developer. From the rough notes or transcript of the meeting «${input.title}» held on ${input.heldOn}, write the minutes in Vietnamese and return JSON only.
summary: what was discussed, item by item, short and factual; no decisions or tasks here.
decisions: each decision taken, one sentence each.
conclusions: each task given, with content (what, expected result), ownerSeat (the code of the seat that owns it from the list below, empty when the notes name nobody) and dueOn (YYYY-MM-DD, worked out from the meeting date when the notes say «thứ Sáu», «tuần sau»…; empty when none is said).
Write only what the notes say; never invent a decision, owner or date.
Agenda: ${input.agenda || '(none)'}
Seats (code - title):
${input.seats.map((p) => `${p.code} - ${p.title}`).join('\n')}`;
    const str = { type: 'string' };
    const schema = {
      type: 'object', additionalProperties: false, required: ['summary', 'decisions', 'conclusions'], properties: {
        summary: str, decisions: { type: 'array', items: str },
        conclusions: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['content', 'ownerSeat', 'dueOn'], properties: { content: str, ownerSeat: str, dueOn: str } } },
      },
    };
    const a = await this.ask<MinutesAnswer>('MINUTES', MODELS.light(), text, { fileName: input.fileName, hint: '', note: input.note, parts: input.parts }, schema, { inputTokens: 0, outputTokens: 0 });
    return {
      ...a,
      conclusions: a.conclusions.map((c) => ({ content: c.content, ownerSeat: input.seats.some((p) => p.code === c.ownerSeat) ? c.ownerSeat : '', dueOn: /^\d{4}-\d{2}-\d{2}$/.test(c.dueOn) ? c.dueOn : '' })),
    };
  }

  /** CTG One trich-xuat: a business registration certificate read field by field with its page, for a person to confirm. */
  async certificate(input: CertificateInput): Promise<CertificateAnswer> {
    const text = `You read a Vietnamese business registration certificate (Giấy chứng nhận đăng ký doanh nghiệp) or a filing for it, and return JSON only.
readable: false when the paper is not such a certificate or cannot be read (then explain in reason, Vietnamese, and leave the lists empty). Never guess a value.
fields: only values printed on the paper, keys among: ${Object.entries(input.fields).map(([k, v]) => `${k} (${v})`).join(', ')}.
Dates as YYYY-MM-DD; money as digits in đồng; regChangeNo as digits; form one of LLC1, LLC2, JSC, PARTNERSHIP, PRIVATE, BRANCH, OTHER; status ACTIVE unless the paper says otherwise.
officers: the people named with a role among ${Object.entries(input.roles).map(([k, v]) => `${k} (${v})`).join(', ')}; title as printed; idNumber digits only or empty.
members: members or founding shareholders with capital (digits, đồng) and percentage when printed; memberKind PERSON or ORG.
page: the 1-based page the value was read on.`;
    const str = { type: 'string' }, int = { type: 'integer' };
    const schema = {
      type: 'object', additionalProperties: false, required: ['readable', 'reason', 'fields', 'officers', 'members'],
      properties: {
        readable: { type: 'boolean' }, reason: str,
        fields: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['key', 'value', 'page'], properties: { key: { type: 'string', enum: Object.keys(input.fields) }, value: str, page: int } } },
        officers: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['role', 'name', 'title', 'idNumber', 'page'], properties: { role: { type: 'string', enum: Object.keys(input.roles) }, name: str, title: str, idNumber: str, page: int } } },
        members: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['name', 'memberKind', 'capital', 'pct', 'idNumber', 'page'], properties: { name: str, memberKind: { type: 'string', enum: ['PERSON', 'ORG'] }, capital: str, pct: { type: 'number' }, idNumber: str, page: int } } },
      },
    };
    return this.ask<CertificateAnswer>('CERTIFICATE', MODELS.sharp(), text, { fileName: input.fileName, hint: '', note: input.note, parts: input.parts }, schema, { inputTokens: 0, outputTokens: 0 });
  }

  async brief(input: BriefInput): Promise<BriefAnswer> {
    const text = `You are the executive assistant of a Vietnamese real-estate developer. ${input.job}
Write in Vietnamese, short lines starting with «- », from the facts below only: name the figures, never invent one. When the facts give nothing for a section, say so in one line, except a [list] section: it holds only the items asked, one per line, and is an empty string when none fits; never put a note, a reason or a remark there.
Return JSON only, one field per section:
${input.sections.map((x) => `${x.key}${x.list ? ' [list]' : ''}: ${x.ask}`).join('\n')}`;
    const schema = { type: 'object', additionalProperties: false, required: input.sections.map((x) => x.key), properties: Object.fromEntries(input.sections.map((x) => [x.key, { type: 'string' }])) };
    return this.ask<BriefAnswer>('BRIEF', input.sharp ? MODELS.sharp() : MODELS.light(), text, { fileName: '', hint: '', note: '', parts: [{ kind: 'text', text: input.facts }, ...(input.parts ?? [])] }, schema, { inputTokens: 0, outputTokens: 0 });
  }

  private call(model: string, input: ReadInput, usage: ReaderAnswer['usage']): Promise<Reading> {
    return this.ask<Reading>('READ', model, instructions(input), input, SCHEMA, usage);
  }

  private async ask<T>(task: AiTask, model: string, text: string, input: Pick<ReadInput, 'fileName' | 'hint' | 'note' | 'parts'>, schema: object, usage: ReaderAnswer['usage']): Promise<T> {
    const content = [
      { type: 'input_text', text: `File name: ${input.fileName}\nOriginal folder: ${input.hint || '(none)'}\n${input.note}` },
      ...input.parts.map((p) => (p.kind === 'text' ? { type: 'input_text', text: p.text }
        : p.kind === 'image' ? { type: 'input_image', image_url: `data:${p.mediaType};base64,${p.data}` }
          : { type: 'input_file', filename: 'tai-lieu.pdf', file_data: `data:${p.mediaType};base64,${p.data}` })),
    ];
    const started = Date.now();
    const res = await fetch(`${this.base}/v1/responses`, {
      method: 'POST',
      signal: AbortSignal.timeout(180_000),
      headers: { 'content-type': 'application/json', authorization: `Bearer ${this.key}` },
      body: JSON.stringify({
        model, instructions: text, input: [{ role: 'user', content }],
        text: { format: { type: 'json_schema', name: 'paper', strict: true, schema } },
      }),
    }).catch((e: Error) => { noteAiCall({ task, model, status: 'ERROR', durationMs: Date.now() - started, error: e.message.slice(0, 200) }); throw e; });
    if (!res.ok) {
      const body = (await res.text()).slice(0, 300);
      this.log.warn(`OpenAI ${res.status} on ${model}: ${body}`);
      noteAiCall({ task, model, status: 'ERROR', durationMs: Date.now() - started, error: `HTTP ${res.status}` });
      throw new Error(`Dịch vụ đọc tài liệu trả lỗi ${res.status}.`);
    }
    const json = (await res.json()) as { output?: { type: string; content?: { type: string; text?: string }[] }[]; usage?: { input_tokens?: number; output_tokens?: number; input_tokens_details?: { cached_tokens?: number } } };
    usage.inputTokens += json.usage?.input_tokens ?? 0;
    usage.outputTokens += json.usage?.output_tokens ?? 0;
    noteAiCall({ task, model, status: 'OK', durationMs: Date.now() - started, inputTokens: json.usage?.input_tokens, outputTokens: json.usage?.output_tokens, cacheRead: json.usage?.input_tokens_details?.cached_tokens });
    // The REST body has no top-level output_text (only the SDKs add it): the answer sits in message items.
    const raw = (json.output ?? []).filter((o) => o.type === 'message').flatMap((o) => o.content ?? []).filter((c) => c.type === 'output_text').map((c) => c.text ?? '').join('');
    try {
      return JSON.parse(raw) as T;
    } catch {
      throw new Error('Dịch vụ đọc tài liệu không trả về kết quả đọc được.');
    }
  }
}
