/**
 * Loads the Khối's admin and knowledge set from their app: the forms library (`md.form`, `md.form_task`, `std.form`),
 * the design handbook (`std.*`), approval flows per record type (`wf.record_type*`), the shared catalogue index and its
 * code lists (`md.md_catalog`, `md.code_list`, `md.code_item`) and the history of import batches (`wf.import_batch`).
 *
 *   npx tsx --env-file-if-exists=.env scripts/load-khach-admin.ts                 dry run from the reference DB
 *   npx tsx --env-file-if-exists=.env scripts/load-khach-admin.ts --apply
 *   npx tsx --env-file-if-exists=.env scripts/load-khach-admin.ts --out=x.json    bundle only
 *   npx tsx --env-file-if-exists=.env scripts/load-khach-admin.ts --from=x.json [--apply]
 *
 * Rows keep the customer's ids so a second run updates. Nothing personal: suppliers that are individuals, people in
 * approval pages and revision histories, creators of batches; a row whose text names a person is skipped and listed.
 * The reference DB has no `auth` schema, so the role of each flow step is read back from the customer's seed files
 * (KHACH_SRC, default ~/Activelink/_ref/khoi-home-khach); without them steps keep no role.
 * The `ai` schema was not copied to the reference DB, so the assistant's benchmark v1 (30 questions, SCR-AI-02) is read from
 * the customer's filled template `backend/mau-nap/ai-bo-chuan-v1.xlsx`; it holds no sample answers and no names.
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import ExcelJS from 'exceljs';
import pg from 'pg';
import { searchText } from '@home/server-kit';
import { newPrisma } from '../src/db';
import type { Prisma, PrismaClient } from '../src/generated/prisma/client';
import { NAMES_PERSON, refUrl } from './load-khach-legal';

/** The customer's eight roles as our seats: LD signs as the Giám đốc Khối, PCKS is Pháp chế, QTHT the IT seat. */
export const ROLE_SEAT: Record<string, string> = {
  LD: 'HOME-BOD-01', GDDA: 'HOME-PMO-01', PLDA: 'HOME-PMO-02', QLCL: 'HOME-PMO-03', KTKH: 'HOME-PMO-04', KTDA: 'HOME-FIN-02', PCKS: 'HOME-ADM-02', QTHT: 'HOME-ADM-04',
};
/** Record types whose job a line of our approval matrix already does. */
export const FLOW_RULE: Record<string, string> = {
  CM_LO_NHAP: 'IMPORT_BATCH', CM_LUONG: 'RECORD_FLOW', CM_MD13: 'FORM_TEMPLATE', CM_PHAN_CONG: 'ACCESS_CHANGE',
  T3_DUTOAN_GOI: 'PACKAGE_ESTIMATE', T3_HOP_DONG: 'CONTRACT_IN_BUDGET', T3_NGHIEM_THU: 'CONTRACT_ACCEPTANCE', T3_TAM_UNG: 'CONTRACT_ADVANCE',
  T3_HOA_DON: 'CONTRACT_INVOICE', T3_QUYET_TOAN_HD: 'CONTRACT_SETTLEMENT', T3_THANH_TOAN: 'PAYMENT', T3_TMDT: 'TMDT_VERSION', T3_BTHT_CHI_TRONG_PA: 'COMPENSATION_IN_PLAN', T3_BO_GIA: 'PRICE_BOOK', T3_QUY_TAC_GHEP: 'MAPPING_RULE_SET', T3_DUTOAN_CT: 'DETAIL_ESTIMATE',
  T3_BTHT_CHI_VUOT_PA: 'COMPENSATION_OVER_PLAN', T3_PLHD: 'VARIATION', T4_HSYC: 'RFP', T4_MAU_HSYC: 'RFP_TEMPLATE', T4_KHGT: 'PROCUREMENT_PLAN', T4_KQLC: 'SELECTION_RESULT',
  T2_THAY_DOI_NHO: 'DESIGN_CHANGE', T2_THAY_DOI_LON: 'DESIGN_CHANGE_BEYOND',
};
const MODULE = (code: string) => (code.startsWith('CM_') ? 'CM' : code.slice(0, 2));

type Day = string | null;
const d = (v: Date | string | null | undefined): Day => (v ? (v instanceof Date ? new Date(Date.UTC(v.getFullYear(), v.getMonth(), v.getDate())).toISOString().slice(0, 10) : String(v).slice(0, 10)) : null);
const D = (v: Day) => (v ? new Date(`${v}T00:00:00Z`) : null);

export interface Bundle {
  forms: { id: string; code: string; source: 'LEGAL' | 'HANDBOOK'; name: string; shortName: string; formNumber: string; kind: string; issuingCode: string; issuingTitle: string; validFrom: Day; validTo: Day; usable: boolean; usageNote: string; tasks: { code: string; name: string }[]; fields: unknown[]; numberPattern: string; approvalFlow: string; pages: string }[];
  document: { code: string; title: string; shortTitle: string; version: string; issuedOn: Day; validFrom: Day; appliesTo: string; segment: string; issuer: string; pageCount: number | null; legend: unknown[] } | null;
  sections: { id: string; code: string; kind: string; parentId: string | null; chapter: string; sortOrder: number; heading: string; title: string; pageFrom: number; pageTo: number; body: string }[];
  requirements: { id: string; sectionId: string; code: string; itemNo: string; itemName: string; group: string; subgroup: string; lineNo: number; marker: string; level: string; content: string; note: string; refCodes: string[]; pageFrom: number; pageTo: number }[];
  checklist: { id: string; sectionId: string; code: string; chapter: string; itemNo: number; content: string; refCodes: string[]; page: number }[];
  figures: { id: string; sectionId: string; sortOrder: number; figureNo: string; caption: string; page: number }[];
  entries: { id: string; sectionId: string; kind: 'SUPPLIER' | 'PACKAGE' | 'REFERENCE' | 'MATERIAL'; code: string; itemNo: number; name: string; detail: Record<string, unknown>; page: number }[];
  flows: { id: string; code: string; name: string; module: string; entity: string; hasMoney: boolean; legalEffect: boolean; valueAttribute: string; entryRoles: string[]; steps: { no: number; name: string; roles: string[]; deadline: number | null; unit: string | null }[];
    approverRole: string | null; deadline: number | null; deadlineUnit: string | null; escalation: string; thresholdParams: string[]; requiredLink: string; version: number; validFrom: Day; inUse: boolean; ruleCode: string | null }[];
  catalogs: { code: string; name: string; owner: string; schemaName: string; mainTables: string; subTables: string; expectedMain: number | null; expectedSub: number | null; section: string; source: string }[];
  lists: { code: string; mdCode: string | null; name: string; prefix: string; kind: string; section: string; description: string }[];
  items: { id: string; listCode: string; code: string; name: string; shortName: string; description: string; validFrom: Day; validTo: Day; source: string; reliability: string; needsConfirmation: boolean; sortOrder: number }[];
  batches: { id: string; code: string; template: string; title: string; projectCode: string | null; rowsRead: number; rowsValid: number; rowsError: number; rowsExcluded: number; status: 'APPROVED' | 'PENDING' | 'REJECTED' | 'DRAFT'; writtenAt: string | null; createdAt: string }[];
  skipped: { table: string; id: string; why: string }[];
  benchmark?: { code: string; name: string; projectCode: string | null; minCorrect: number; minSourced: number; maxExpired: number; minField: number; questions: BenchmarkRow[] } | null;
}
export interface BenchmarkRow {
  code: string; sortOrder: number; question: string; origin: string; module: string; expected: string; referenceOn: Day; quickIntent: string; expectedSources: string;
  requiredKeywords: string[]; forbiddenKeywords: string[]; passRule: string; needsReview: boolean; reviewUnit: string; counted: boolean; notCountedReason: string; note: string;
}

/** The customer's project codes as ours (DA-DHP is 08). */
const PROJECT_OF: Record<string, string> = { 'DA-DHP': '08', 'DA-CTS': '07', 'DA-TNS': '06' };

export async function readBenchmark(file: string): Promise<Bundle['benchmark']> {
  if (!existsSync(file)) return null;
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(file);
  const ws = wb.getWorksheet('DuLieu');
  if (!ws) return null;
  const text = (v: ExcelJS.CellValue) => (v === null || v === undefined ? '' : v instanceof Date ? v.toISOString().slice(0, 10) : typeof v === 'object' && 'richText' in v ? v.richText.map((r) => r.text).join('') : String(v)).trim();
  const list = (v: string) => v.split(';').map((x) => x.trim()).filter(Boolean);
  const dmy = (v: string): Day => { const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(v); return m ? `${m[3]}-${m[2]}-${m[1]}` : /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null; };
  const questions: BenchmarkRow[] = [];
  ws.eachRow((row, n) => {
    if (n < 3) return;
    const c = (i: number) => text(row.getCell(i).value);
    if (!/^[A-Z]+-\d+$/.test(c(1))) return;
    questions.push({
      code: c(1), sortOrder: Number(c(2)) || n, question: c(3), origin: c(4), module: c(5), expected: c(6) || 'TRA_LOI', referenceOn: dmy(c(7)), quickIntent: c(8), expectedSources: c(9),
      requiredKeywords: list(c(10)), forbiddenKeywords: list(c(11)), passRule: c(12), needsReview: c(13) === 'Có', reviewUnit: c(14), counted: c(15) !== 'Không', notCountedReason: c(16), note: c(19),
    });
  });
  const project = PROJECT_OF[/DA-[A-Z]+/.exec(questions.map((q) => q.expectedSources).join(' '))?.[0] ?? 'DA-DHP'] ?? '08';
  return { code: 'BCH-V1', name: 'Bộ câu hỏi chuẩn Trợ lý AI v1', projectCode: project, minCorrect: 90, minSourced: 100, maxExpired: 0, minField: 95, questions };
}

const PROJECTS: Record<string, string> = { 'DA-DHP': '08', 'DA-CTS': '07', 'DA-TNS': '06' };
const BATCH_KIND: Record<string, string> = { DU_LIEU_LICH_SU: 'Dữ liệu lịch sử', DU_LIEU_BAN_DAU: 'Dữ liệu ban đầu', BO_SUNG: 'Bổ sung' };
const APPROVAL: Record<string, Bundle['batches'][number]['status']> = { DA_DUYET: 'APPROVED', CHO_KT: 'PENDING', CHO_DUYET: 'PENDING', TRA_LAI: 'REJECTED', HUY: 'REJECTED', NHAP: 'DRAFT' };

/**
 * Role of each step and entry, from the seed files that wrote them: the step-role inserts name the record type, the
 * step and the role code; matching those pairs against the reference rows tells which role each id stands for.
 */
export function rolesFromSeeds(dir: string): { steps: Map<string, string[]>; entries: Map<string, string[]> } {
  const steps = new Map<string, string[]>(), entries = new Map<string, string[]>();
  if (!existsSync(dir)) return { steps, entries };
  const push = (m: Map<string, string[]>, k: string, v: string) => m.set(k, [...new Set([...(m.get(k) ?? []), v])]);
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.sql')).sort()) {
    const sql = readFileSync(join(dir, f), 'utf8');
    for (const m of sql.matchAll(/t\.code\s*=\s*'([A-Z0-9_]+)'\s+AND\s+s\.step_no\s*=\s*(\d+)\)\s*,\s*core\.fn_md_id\('auth\.role',\s*'([A-Z]+)'\)/g)) push(steps, `${m[1]}|${m[2]}`, m[3]!);
    for (const m of sql.matchAll(/FROM wf\.record_type WHERE code\s*=\s*'([A-Z0-9_]+)'\)\s*,\s*core\.fn_md_id\('auth\.role',\s*'([A-Z]+)'\)/g)) push(entries, m[1]!, m[2]!);
  }
  return { steps, entries };
}

/** Votes each role id to the code it was written with most often. */
export function resolveRoles(pairs: { id: string; candidates: string[] }[]): Map<string, string> {
  const votes = new Map<string, Map<string, number>>();
  for (const p of pairs) for (const c of p.candidates) { const v = votes.get(p.id) ?? new Map(); v.set(c, (v.get(c) ?? 0) + 1 / p.candidates.length); votes.set(p.id, v); }
  return new Map([...votes].map(([id, v]) => [id, [...v].sort((a, b) => b[1] - a[1])[0]![0]]));
}

export async function readReference(url: string, seeds = join(process.env.KHACH_SRC ?? join(homedir(), 'Activelink/_ref/khoi-home-khach'), 'db/seed')): Promise<Bundle> {
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  const q = async <T = Record<string, any>>(sql: string) => (await c.query(sql)).rows as T[];
  try {
    const skipped: Bundle['skipped'] = [];
    const named = (table: string, id: string, ...text: (string | null | undefined)[]) => { if (NAMES_PERSON.test(text.filter(Boolean).join(' '))) { skipped.push({ table, id, why: 'có tên người' }); return true; } return false; };

    const tasks = new Map<string, { code: string; name: string }[]>();
    for (const r of await q(`SELECT ft.form_id, t.code, t.name FROM md.form_task ft JOIN md.task t ON t.id = ft.task_id WHERE ft.deleted_at IS NULL ORDER BY t.code`)) tasks.set(r.form_id, [...(tasks.get(r.form_id) ?? []), { code: r.code, name: r.name }]);
    const forms: Bundle['forms'] = [];
    for (const f of await q(`SELECT f.*, l.number_text, l.title AS law_title FROM md.form f LEFT JOIN md.legal_document l ON l.id = f.legal_document_id WHERE f.deleted_at IS NULL AND f.approval_status = 'DA_DUYET' AND f.is_effective ORDER BY f.display_order, f.code`)) {
      if (named('form', f.id, f.name, f.usage_note)) continue;
      forms.push({ id: f.id, code: f.code, source: 'LEGAL', name: f.name, shortName: f.short_name ?? '', formNumber: f.form_number ?? '', kind: f.form_kind ?? 'KHAC', issuingCode: f.number_text ?? '', issuingTitle: f.law_title ?? '',
        validFrom: d(f.valid_from), validTo: d(f.valid_to), usable: f.is_usable, usageNote: f.usage_note ?? '', tasks: tasks.get(f.id) ?? [], fields: [], numberPattern: '', approvalFlow: '', pages: '' });
    }
    for (const f of await q(`SELECT * FROM std.form WHERE deleted_at IS NULL ORDER BY code`)) {
      forms.push({ id: f.id, code: `STD-${f.code}`, source: 'HANDBOOK', name: f.name, shortName: f.code, formNumber: f.code, kind: 'KHAC', issuingCode: 'CT-DS-2026-V01', issuingTitle: 'Sổ tay Tiêu chuẩn Thiết kế Cát Tường',
        validFrom: null, validTo: null, usable: true, usageNote: (f.notes ?? []).join?.(' ') ?? '', tasks: [], fields: f.fields ?? [], numberPattern: f.number_pattern ?? '', approvalFlow: f.approval_flow ?? '', pages: f.page_from === f.page_to ? String(f.page_from) : `${f.page_from}–${f.page_to}` });
    }

    const doc = (await q(`SELECT * FROM std.standard_document WHERE deleted_at IS NULL ORDER BY issued_on DESC NULLS LAST LIMIT 1`))[0];
    // The approval page and revision history name the people who signed; only the document's own facts are kept.
    const document: Bundle['document'] = doc ? { code: doc.code, title: doc.title, shortTitle: doc.short_title ?? '', version: doc.version_label ?? '', issuedOn: d(doc.issued_on), validFrom: d(doc.valid_from), appliesTo: doc.applies_to ?? '', segment: doc.segment ?? '', issuer: doc.issuer_text ?? '', pageCount: doc.page_count, legend: doc.symbol_legend ?? [] } : null;
    const sections: Bundle['sections'] = (await q(`SELECT * FROM std.section WHERE deleted_at IS NULL ORDER BY ord`)).map((s) => ({
      id: s.id, code: s.code, kind: s.kind, parentId: s.parent_id, chapter: s.chapter_code ?? '', sortOrder: s.ord, heading: s.heading ?? '', title: s.title, pageFrom: s.page_from, pageTo: s.page_to, body: s.body_text ?? '',
    }));
    const requirements: Bundle['requirements'] = (await q(`SELECT * FROM std.requirement WHERE deleted_at IS NULL ORDER BY page_from, line_no, item_seq`)).map((r) => ({
      id: r.id, sectionId: r.section_id, code: r.code, itemNo: r.item_no_text ?? '', itemName: r.item_name ?? '', group: r.group_label ?? '', subgroup: r.subgroup_label ?? '', lineNo: r.line_no ?? 0, marker: r.marker ?? '', level: r.level_code ?? '',
      content: r.content, note: r.note_text ?? '', refCodes: r.ref_codes ?? [], pageFrom: r.page_from, pageTo: r.page_to,
    }));
    const checklist: Bundle['checklist'] = (await q(`SELECT * FROM std.checklist_item WHERE deleted_at IS NULL ORDER BY chapter_code, item_no`)).map((x) => ({ id: x.id, sectionId: x.section_id, code: x.code, chapter: x.chapter_code ?? '', itemNo: x.item_no, content: x.content, refCodes: x.ref_codes ?? [], page: x.page }));
    const figures: Bundle['figures'] = (await q(`SELECT * FROM std.figure WHERE deleted_at IS NULL ORDER BY ord`)).map((x) => ({ id: x.id, sectionId: x.section_id, sortOrder: x.ord, figureNo: x.figure_no ?? '', caption: x.caption, page: x.page }));
    const entries: Bundle['entries'] = [];
    for (const s of await q(`SELECT * FROM std.supplier WHERE deleted_at IS NULL ORDER BY item_no`)) {
      if (s.is_individual) { skipped.push({ table: 'std.supplier', id: s.id, why: 'cá nhân' }); continue; }
      entries.push({ id: s.id, sectionId: s.section_id, kind: 'SUPPLIER', code: s.code, itemNo: s.item_no, name: s.name, detail: { materialGroup: s.material_group_text ?? '', tier: s.tier ?? '' }, page: s.page });
    }
    for (const p of await q(`SELECT * FROM std.package_template WHERE deleted_at IS NULL ORDER BY code`)) entries.push({ id: p.id, sectionId: p.section_id, kind: 'PACKAGE', code: p.code, itemNo: p.item_no, name: p.item_name ?? p.package_name, detail: { scope: p.scope ?? '', packageNo: p.package_no ?? '', packageName: p.package_name ?? '', description: p.description ?? '', standard: p.standard_text ?? '', refCodes: p.ref_codes ?? [] }, page: p.page });
    for (const r of await q(`SELECT * FROM std.reference_document WHERE deleted_at IS NULL ORDER BY code`)) entries.push({ id: r.id, sectionId: r.section_id, kind: 'REFERENCE', code: r.code, itemNo: r.item_no, name: r.name, detail: { list: r.list_code ?? '', kind: r.ref_kind ?? '', number: r.code_text ?? '', issued: r.issued_text ?? '', appliesTo: r.applies_to ?? '' }, page: r.page });
    for (const m of await q(`SELECT * FROM std.material_group WHERE deleted_at IS NULL ORDER BY code`)) entries.push({ id: m.id, sectionId: m.section_id, kind: 'MATERIAL', code: m.code, itemNo: m.item_no, name: m.name, detail: { description: m.description ?? '', standard: m.standard_text ?? '', refCodes: m.ref_codes ?? [], note: m.note ?? '' }, page: m.page });

    const types = await q(`SELECT * FROM wf.record_type WHERE deleted_at IS NULL AND is_effective AND approval_status = 'DA_DUYET' ORDER BY code`);
    const stepRows = await q(`SELECT s.*, t.code AS type_code FROM wf.record_type_step s JOIN wf.record_type t ON t.id = s.record_type_id WHERE s.deleted_at IS NULL ORDER BY s.step_no`);
    const stepRoles = await q(`SELECT sr.step_id, sr.role_id FROM wf.record_type_step_role sr WHERE sr.deleted_at IS NULL`);
    const entryRows = await q(`SELECT er.record_type_id, er.role_id, t.code AS type_code FROM wf.record_type_entry_role er JOIN wf.record_type t ON t.id = er.record_type_id WHERE er.deleted_at IS NULL`);
    const seed = rolesFromSeeds(seeds);
    const stepOf = new Map(stepRows.map((s) => [s.id as string, s]));
    const role = resolveRoles([
      ...stepRoles.map((r) => { const s = stepOf.get(r.step_id); return { id: r.role_id as string, candidates: s ? seed.steps.get(`${s.type_code}|${s.step_no}`) ?? [] : [] }; }),
      ...entryRows.map((r) => ({ id: r.role_id as string, candidates: seed.entries.get(r.type_code) ?? [] })),
    ]);
    const seat = (id: string | null) => (id && role.get(id) ? ROLE_SEAT[role.get(id)!] ?? role.get(id)! : null);
    const flows: Bundle['flows'] = types.map((t) => ({
      id: t.id, code: t.code, name: t.name, module: MODULE(t.code), entity: t.entity_code ?? '', hasMoney: t.has_money_value, legalEffect: t.has_legal_effect, valueAttribute: t.value_attribute ?? '',
      entryRoles: [...new Set(entryRows.filter((e) => e.record_type_id === t.id).map((e) => seat(e.role_id)).filter((x): x is string => !!x))].sort(),
      steps: stepRows.filter((s) => s.record_type_id === t.id).map((s) => ({ no: s.step_no, name: s.step_name, roles: [...new Set(stepRoles.filter((r) => r.step_id === s.id).map((r) => seat(r.role_id)).filter((x): x is string => !!x))], deadline: s.deadline, unit: s.deadline_unit })),
      approverRole: t.has_approval_step ? seat(t.approver_role_id) ?? (t.use_authority_rule ? 'THEO_THAM_QUYEN' : null) : null,
      deadline: t.approval_deadline, deadlineUnit: t.approval_deadline_unit, escalation: t.escalation_order ?? '', thresholdParams: t.threshold_param_codes ?? [],
      requiredLink: [t.required_link_role, t.required_link_note].filter(Boolean).join(' · '), version: t.version_no ?? 1, validFrom: d(t.valid_from), inUse: t.is_in_use !== false, ruleCode: FLOW_RULE[t.code] ?? null,
    }));

    const units = new Map((await q<{ id: string; name: string }>(`SELECT id, name FROM core.org_unit`)).map((u) => [u.id, u.name]));
    const catalogs: Bundle['catalogs'] = (await q(`SELECT * FROM md.md_catalog WHERE deleted_at IS NULL ORDER BY code`)).map((m) => ({
      code: m.code, name: m.name, owner: [units.get(m.owner_unit_id), units.get(m.co_owner_unit_id)].filter(Boolean).join(', '), schemaName: m.schema_name ?? '', mainTables: m.main_tables ?? '', subTables: m.sub_tables ?? '',
      expectedMain: m.expected_main, expectedSub: m.expected_sub, section: m.md_section ?? '', source: m.source ?? '',
    }));
    const listRows = await q(`SELECT * FROM md.code_list WHERE deleted_at IS NULL ORDER BY md_code, code`);
    const lists: Bundle['lists'] = listRows.map((l) => ({ code: l.code, mdCode: l.md_code, name: l.name, prefix: l.prefix ?? '', kind: l.kind ?? '', section: l.md_section ?? '', description: l.description ?? '' }));
    const listCode = new Map(listRows.map((l) => [l.id as string, l.code as string]));
    const items: Bundle['items'] = [];
    for (const i of await q(`SELECT * FROM md.code_item WHERE deleted_at IS NULL AND approval_status = 'DA_DUYET' AND is_effective ORDER BY display_order NULLS LAST, code`)) {
      if (named('code_item', i.id, i.name, i.description)) continue;
      items.push({ id: i.id, listCode: listCode.get(i.code_list_id)!, code: i.code, name: i.name, shortName: i.short_name ?? '', description: i.description ?? '', validFrom: d(i.valid_from), validTo: d(i.valid_to), source: i.source ?? '', reliability: i.reliability_code ?? 'NHAP_TRUC_TIEP', needsConfirmation: i.needs_confirmation, sortOrder: i.display_order ?? 0 });
    }

    const projects = new Map((await q<{ id: string; code: string }>('SELECT id, code FROM core.project')).map((p) => [p.id, PROJECTS[p.code] ?? null]));
    const batches: Bundle['batches'] = (await q(`SELECT * FROM wf.import_batch WHERE deleted_at IS NULL ORDER BY created_at`)).map((b) => ({
      id: b.id, code: b.code, template: b.target_entity_code ?? '', title: BATCH_KIND[b.batch_type] ?? b.batch_type, projectCode: b.project_id ? projects.get(b.project_id) ?? null : null,
      rowsRead: b.rows_read ?? 0, rowsValid: b.rows_valid ?? 0, rowsError: b.rows_error ?? 0, rowsExcluded: b.rows_excluded ?? 0, status: APPROVAL[b.approval_status] ?? 'DRAFT',
      writtenAt: b.written_at ? new Date(b.written_at).toISOString() : null, createdAt: new Date(b.created_at).toISOString(),
    }));
    return { forms, document, sections, requirements, checklist, figures, entries, flows, catalogs, lists, items, batches, skipped };
  } finally {
    await c.end();
  }
}

export async function applyBundle(prisma: PrismaClient, b: Bundle, write: boolean) {
  const projects = new Set((await prisma.project.findMany({ select: { code: true } })).map((p) => p.code));
  const counts: Record<string, { add: number; update: number }> = {};
  const tally = async (t: string, keys: string[], have: () => Promise<string[]>) => { const h = new Set(await have()); counts[t] = { add: keys.filter((k) => !h.has(k)).length, update: keys.filter((k) => h.has(k)).length }; };
  await tally('form_template', b.forms.map((f) => f.code), async () => (await prisma.formTemplate.findMany({ select: { code: true } })).map((r) => r.code));
  await tally('std_section', b.sections.map((x) => x.id), async () => (await prisma.stdSection.findMany({ select: { id: true } })).map((r) => r.id));
  await tally('std_requirement', b.requirements.map((x) => x.id), async () => (await prisma.stdRequirement.findMany({ select: { id: true } })).map((r) => r.id));
  await tally('std_checklist_item', b.checklist.map((x) => x.id), async () => (await prisma.stdChecklistItem.findMany({ select: { id: true } })).map((r) => r.id));
  await tally('std_figure', b.figures.map((x) => x.id), async () => (await prisma.stdFigure.findMany({ select: { id: true } })).map((r) => r.id));
  for (const k of ['SUPPLIER', 'PACKAGE', 'REFERENCE', 'MATERIAL'] as const) await tally(`std_entry ${k}`, b.entries.filter((e) => e.kind === k).map((x) => x.id), async () => (await prisma.stdEntry.findMany({ where: { kind: k }, select: { id: true } })).map((r) => r.id));
  await tally('record_flow', b.flows.map((x) => x.code), async () => (await prisma.recordFlow.findMany({ select: { code: true } })).map((r) => r.code));
  await tally('md_catalog', b.catalogs.map((x) => x.code), async () => (await prisma.mdCatalog.findMany({ select: { code: true } })).map((r) => r.code));
  await tally('code_list', b.lists.map((x) => x.code), async () => (await prisma.codeList.findMany({ select: { code: true } })).map((r) => r.code));
  await tally('code_item', b.items.map((x) => `${x.listCode}|${x.code}`), async () => (await prisma.codeItem.findMany({ select: { listCode: true, code: true } })).map((r) => `${r.listCode}|${r.code}`));
  await tally('import_batch', b.batches.map((x) => x.code), async () => (await prisma.importBatch.findMany({ select: { code: true } })).map((r) => r.code));
  if (b.benchmark) await tally('ai_benchmark_question', b.benchmark.questions.map((q) => q.code), async () => (await prisma.aiBenchmarkQuestion.findMany({ where: { set: { code: b.benchmark!.code } }, select: { code: true } })).map((r) => r.code));
  if (!write) return counts;

  if (b.benchmark) {
    const { questions, projectCode, ...set } = b.benchmark;
    // The customer approved v1 and ran it once; it comes in as the version in force.
    const data = { ...set, projectCode: projectCode && projects.has(projectCode) ? projectCode : null, version: 1, note: 'Nạp từ bộ v1 của Khối' };
    const row = await prisma.aiBenchmarkSet.upsert({ where: { code: set.code }, create: { ...data, status: 'APPROVED', approvedAt: new Date() }, update: data });
    for (const q of questions) {
      const { code, referenceOn, quickIntent, note, ...rest } = q;
      const qd = { ...rest, quickIntent, note, referenceOn: D(referenceOn) };
      await prisma.aiBenchmarkQuestion.upsert({ where: { setId_code: { setId: row.id, code } }, create: { setId: row.id, code, ...qd }, update: qd });
    }
  }

  for (const f of b.forms) {
    const { id, code, validFrom, validTo, tasks, fields, ...rest } = f;
    const data = { ...rest, validFrom: D(validFrom), validTo: D(validTo), tasks: tasks as Prisma.InputJsonValue, fields: fields as Prisma.InputJsonValue, status: 'APPROVED' as const, search: searchText(code, f.name, f.shortName, f.formNumber, f.issuingCode, f.issuingTitle, ...tasks.map((t) => t.code)) };
    await prisma.formTemplate.upsert({ where: { code }, create: { code, sourceId: id, ...data }, update: data });
  }
  if (b.document) {
    const { code, issuedOn, validFrom, legend, ...rest } = b.document;
    const data = { ...rest, issuedOn: D(issuedOn), validFrom: D(validFrom), legend: legend as Prisma.InputJsonValue };
    await prisma.stdDocument.upsert({ where: { code }, create: { code, ...data }, update: data });
    for (const s of b.sections) { const { id, ...data } = s; await prisma.stdSection.upsert({ where: { id }, create: { id, documentCode: code, ...data }, update: data }); }
    for (const r of b.requirements) { const { id, ...rest } = r; const data = { ...rest, search: searchText(r.code, r.itemName, r.group, r.subgroup, r.content, r.note) }; await prisma.stdRequirement.upsert({ where: { id }, create: { id, ...data }, update: data }); }
    for (const x of b.checklist) { const { id, ...data } = x; await prisma.stdChecklistItem.upsert({ where: { id }, create: { id, ...data }, update: data }); }
    for (const x of b.figures) { const { id, ...data } = x; await prisma.stdFigure.upsert({ where: { id }, create: { id, ...data }, update: data }); }
    for (const x of b.entries) {
      const { id, detail, ...rest } = x;
      const data = { ...rest, detail: detail as Prisma.InputJsonValue, search: searchText(x.code, x.name, ...Object.values(detail).filter((v): v is string => typeof v === 'string')) };
      await prisma.stdEntry.upsert({ where: { id }, create: { id, ...data }, update: data });
    }
  }
  const rules = new Set((await prisma.approvalRule.findMany({ select: { code: true } })).map((r) => r.code));
  for (const f of b.flows) {
    const { id, code, validFrom, steps, ruleCode, ...rest } = f;
    const data = { ...rest, validFrom: D(validFrom), steps: steps as Prisma.InputJsonValue, ruleCode: ruleCode && rules.has(ruleCode) ? ruleCode : null, search: searchText(code, f.name, f.entity) };
    await prisma.recordFlow.upsert({ where: { code }, create: { code, sourceId: id, ...data }, update: data });
  }
  for (const c of b.catalogs) { const { code, ...data } = c; await prisma.mdCatalog.upsert({ where: { code }, create: c, update: data }); }
  const catalogs = new Set(b.catalogs.map((c) => c.code));
  for (const l of b.lists) { const { code, mdCode, ...rest } = l; const data = { ...rest, mdCode: mdCode && catalogs.has(mdCode) ? mdCode : null }; await prisma.codeList.upsert({ where: { code }, create: { code, ...data }, update: data }); }
  for (const i of b.items) {
    const { id, listCode, code, validFrom, validTo, ...rest } = i;
    const data = { ...rest, validFrom: D(validFrom), validTo: D(validTo), search: searchText(code, i.name, i.shortName, i.description) };
    await prisma.codeItem.upsert({ where: { listCode_code: { listCode, code } }, create: { listCode, code, sourceId: id, ...data }, update: data });
  }
  for (const x of b.batches) {
    const { id, code, writtenAt, createdAt, projectCode, ...rest } = x;
    const data = { ...rest, projectCode: projectCode && projects.has(projectCode) ? projectCode : null, writtenAt: writtenAt ? new Date(writtenAt) : null };
    await prisma.importBatch.upsert({ where: { code }, create: { code, sourceId: id, createdAt: new Date(createdAt), ...data }, update: data });
  }
  return counts;
}

async function main() {
  const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split('=').slice(1).join('=');
  const write = process.argv.includes('--apply');
  const from = arg('from'); const out = arg('out');
  const b: Bundle = from ? JSON.parse(readFileSync(from, 'utf8')) : await readReference(refUrl());
  if (!from) b.benchmark = await readBenchmark(join(process.env.KHACH_SRC ?? join(homedir(), 'Activelink/_ref/khoi-home-khach'), 'backend/mau-nap/ai-bo-chuan-v1.xlsx'));
  console.log(`Nguồn: ${from ?? 'khach_qlda_ref'}`);
  console.log(`Đọc được: ${b.forms.length} mẫu biểu, sổ tay ${b.document?.code ?? '—'} (${b.sections.length} mục, ${b.requirements.length} chỉ tiêu, ${b.figures.length} hình, ${b.checklist.length} dòng checklist, ${b.entries.length} dòng phụ lục), ${b.flows.length} luồng duyệt, ${b.catalogs.length} danh mục, ${b.lists.length} bảng mã (${b.items.length} giá trị), ${b.batches.length} lô nhập, ${b.benchmark?.questions.length ?? 0} câu hỏi chuẩn Trợ lý AI`);
  const unresolved = b.flows.reduce((n, f) => n + f.steps.filter((s) => !s.roles.length).length, 0);
  if (unresolved) console.log(`Bước duyệt chưa rõ vai trò: ${unresolved}`);
  const why = new Map<string, number>();
  for (const s of b.skipped) why.set(`${s.table}: ${s.why}`, (why.get(`${s.table}: ${s.why}`) ?? 0) + 1);
  console.log(`Bỏ qua ${b.skipped.length} dòng${why.size ? ':' : ''}`);
  for (const [k, n] of why) console.log(`  ${k} — ${n}`);
  if (out) { writeFileSync(out, JSON.stringify(b)); console.log(`Đã ghi gói ${out}`); return; }
  const prisma = newPrisma();
  try {
    const counts = await applyBundle(prisma, b, write);
    console.log(write ? 'Đã ghi:' : 'Chạy thử (thêm --apply để ghi):');
    for (const [t, c] of Object.entries(counts)) console.log(`  ${t}: thêm ${c.add}, cập nhật ${c.update}`);
  } finally {
    await prisma.$disconnect();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
