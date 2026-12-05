/**
 * Loads the Khối's own project-legal data (their app's `sched.legal_*`, `doc.project_document` and the procedure
 * templates) into the legal plan, the checklist, the template library, the drafts and the document register.
 *
 *   npx tsx --env-file-if-exists=.env scripts/load-khach-legal.ts                 dry run from the reference DB
 *   npx tsx --env-file-if-exists=.env scripts/load-khach-legal.ts --apply         write
 *   npx tsx --env-file-if-exists=.env scripts/load-khach-legal.ts --out=x.json    write a bundle only (no access to our DB)
 *   npx tsx --env-file-if-exists=.env scripts/load-khach-legal.ts --from=x.json [--apply]
 *
 * The reference DB is DATABASE_URL with the database `khach_qlda_ref`, or KHACH_REF_URL. Production cannot reach it,
 * hence the bundle. Rows keep the customer's ids, so a second run updates instead of adding. Owners, requesters,
 * signers' names and anything naming a person are left out; the run lists what it skipped.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import pg from 'pg';
import { searchText } from '@home/server-kit';
import { newPrisma } from '../src/db';
import type { LegalItemKind, LegalPlanStatus, PrismaClient, RegisterApproval } from '../src/generated/prisma/client';

/** The customer's project codes and ours. */
const PROJECTS: Record<string, string> = { 'DA-DHP': '08', 'DA-CTS': '07', 'DA-TNS': '06' };

const STEP_STATUS: Record<string, LegalPlanStatus> = { CHUA_LAM: 'TODO', DANG_LAM: 'PREPARING', CHO_KET_QUA: 'FILED', HOAN_THANH: 'DONE', KHONG_THUC_HIEN: 'SKIPPED' };
const ITEM_KIND: Record<string, LegalItemKind> = { SOAN: 'DRAFT', DAU_VAO: 'INPUT', KET_QUA: 'RESULT' };
const ITEM_SOURCE: Record<string, string> = { QUY_DINH: 'RULE', QLDA: 'PMO', NGUOI_DUNG: 'USER' };
const EXT_STATUS: Record<string, string> = { CHO_DUYET: 'PENDING', DA_DUYET: 'APPROVED', TU_CHOI: 'REJECTED', DA_RUT: 'WITHDRAWN' };
const APPROVAL: Record<string, RegisterApproval> = { NHAP: 'DRAFT', CHO_KT: 'PENDING', DA_DUYET: 'APPROVED', THAY_THE: 'APPROVED', TRA_LAI: 'RETURNED', HUY: 'CANCELLED' };
const UNSIGNED = ['TTBL-CHUAKY', 'TTBL-CHICC'];
const LINK_KIND: Record<string, string> = {
  'cost.contract': 'CONTRACT', 'cost.package': 'PACKAGE', 'cost.advance': 'ADVANCE', 'sched.project_milestone': 'MILESTONE', 'doc.required_doc_line': 'REQUIRED_DOC', 'design.version_event': 'DESIGN',
};

/** A person named in the text («ông Nguyễn…», «hộ bà…»): the row is not loaded. */
export const NAMES_PERSON = /(^|[\s(,;:.])(hộ\s+)?(Ông|Bà|ông|bà)\s+[A-ZĐÀ-Ỹ][a-zà-ỹđ]/u;

type Day = string | null;
export interface Bundle {
  source: string;
  procedures: { code: string; name: string; authority: string; statutoryDays: number | null; calendarDays: boolean; basis: string; sortOrder: number; papers: { name: string; kind: LegalItemKind; required: boolean; basis: string; docKind: string | null }[] }[];
  steps: { id: string; projectCode: string; phase: string; sheet: string | null; section: string | null; seq: string | null; name: string; sortOrder: number; procedureCode: string | null; agency: string; prepDays: number; procDays: number; workdays: boolean;
    planStart: Day; planSubmit: Day; planEnd: Day; baselineStart: Day; baselineEnd: Day; actualStart: Day; actualSubmit: Day; actualEnd: Day; status: LegalPlanStatus; note: string; issueKind: string | null; issueText: string; issueSince: Day; fixed: boolean }[];
  deps: { stepId: string; dependsOnId: string }[];
  items: { id: string; stepId: string; kind: LegalItemKind; name: string; required: boolean; basis: string; source: string; docKind: string | null; notApplicable: boolean; refText: string; note: string; sortOrder: number;
    done: boolean; doneAt: string | null; dueOn: Day; supplement: boolean; reason: string; requestedBy: string; startOn: Day; issueKind: string | null; issueText: string }[];
  extensions: { id: string; projectCode: string; stepId: string; itemId: string | null; oldDue: Day; newDue: string; reason: string; status: string; requestedAt: string; decisionNote: string; approvedDue: Day }[];
  drafts: { id: string; projectCode: string; stepId: string | null; itemId: string | null; kind: string; number: string; issuer: string; unit: string; place: string; dateText: string; subject: string; authority: string;
    recipients: string[]; bases: string[]; body: string; receivers: string[]; signerTitle: string; status: string; version: number; finalizedAt: string | null }[];
  documents: { id: string; projectCode: string; code: string; rootId: string; version: number; current: boolean; docType: string; number: string; issuedOn: Day; receivedOn: Day; issuer: string; issuerTemp: boolean; signerTitle: string; summary: string;
    docStatus: string; validFrom: Day; validTo: Day; phase: string | null; procedureCode: string | null; faceValue: string | null; copyKind: string; unsigned: boolean; paperLocation: string; legalRegister: boolean; reliability: string;
    approval: RegisterApproval; source: string; sourceFile: string; createdAt: string }[];
  links: { id: string; documentId: string; targetKind: string; label: string; role: string; note: string }[];
  skipped: { table: string; id: string; why: string }[];
  templates?: { id: string; code: string; name: string; kind: string; procedureCode: string | null; subject: string; issuer: string; unit: string; number: string; authority: string; recipients: string[]; bases: string[];
    body: string; receivers: string[]; signerTitle: string; fields: string[]; basisText: string; perHousehold: boolean; usable: boolean; usageNote: string; keywords: string[]; sortOrder: number }[];
  fields?: { key: string; label: string; valueType: string; source: string; description: string; example: string; sortOrder: number }[];
}

const d = (v: Date | string | null | undefined): Day => (v ? (v instanceof Date ? new Date(Date.UTC(v.getFullYear(), v.getMonth(), v.getDate())).toISOString().slice(0, 10) : String(v).slice(0, 10)) : null);
const ts = (v: Date | string | null | undefined) => (v ? new Date(v).toISOString() : null);

/** «CQ-TPBN-SXD» → the agency's name; «VBPL-ND-192-2025» → «Nghị định 192/2025/NĐ-CP», as the customer's screens print them. */
export function cleanAgency(s: string | null | undefined, agencies: Map<string, string>) {
  return String(s ?? '').replace(/CQ-[A-Z0-9]+(?:-[A-Z0-9]+)*/g, (c) => agencies.get(c) ?? 'cơ quan có thẩm quyền').trim();
}
const LAW_TYPE: Record<string, string> = { ND: 'Nghị định', NQ: 'Nghị quyết', TT: 'Thông tư', LUAT: 'Luật', QD: 'Quyết định', VBHN: 'Văn bản hợp nhất', CT: 'Chỉ thị' };
const SUFFIX: Record<string, string> = { ND: 'NĐ-CP', NQ: 'NQ', TT: 'TT', QD: 'QĐ' };
export function cleanBasis(s: string | null | undefined) {
  if (!s || s.trim() === '—') return '';
  return s
    .replace(/VBPL-([A-Z]+)-(\d+)-(\d{4})(?:-([A-Z0-9]+))?/g, (_x, t: string, n0: string, y: string, cq?: string) => {
      const n = n0 === '6619' ? '66.19' : n0;
      const name = LAW_TYPE[t] ?? 'Văn bản';
      if (t === 'LUAT') return `${name} số ${n}/${y}`;
      if (t === 'QD' && cq === 'BN') return `${name} số ${n}/${y} (tỉnh Bắc Ninh)`;
      if (t === 'NQ' && cq && /^QH/.test(cq)) return `${name} ${n}/${y}/${cq}`;
      if (cq) return `${name} ${n}/${y}/${SUFFIX[t] ?? t}-${cq}`;
      return `${name} ${n}/${y}${t === 'ND' ? '/NĐ-CP' : ''}`;
    })
    .replace(/(^|[\s,;(])Đ(\d+)/g, '$1Điều $2')
    .replace(/\bk(\d+)/g, 'khoản $1')
    .replace(/\bPL\b/g, 'Phụ lục')
    // `\b` does not see «đ» as a letter, so the abbreviation is matched by what surrounds it.
    .replace(/(^|[\s(,;])sđ(?=\s)/g, '$1sửa đổi bởi')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function refUrl() {
  if (process.env.KHACH_REF_URL) return process.env.KHACH_REF_URL;
  const u = new URL(process.env.DATABASE_URL ?? '');
  u.pathname = '/khach_qlda_ref';
  u.searchParams.delete('schema');
  return u.toString();
}

export async function readReference(url: string): Promise<Bundle> {
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  const q = async <T>(sql: string, args: unknown[] = []) => (await c.query(sql, args)).rows as T[];
  try {
    const skipped: Bundle['skipped'] = [];
    const projects = await q<{ id: string; code: string }>('SELECT id, code FROM core.project');
    const ours = new Map(projects.filter((p) => PROJECTS[p.code]).map((p) => [p.id, PROJECTS[p.code]!]));
    const agencies = new Map((await q<{ code: string; name: string }>('SELECT code, name FROM md.agency WHERE is_effective')).map((a) => [a.code, a.name]));

    const tpl = await q<{ id: string; code: string; name: string; agency_text: string | null; basis_text: string | null; deadline_days: number | null; use_workdays: boolean; sort_order: number }>(
      `SELECT p.id, p.code, p.name, p.agency_text, p.basis_text, t.deadline_days, t.use_workdays, t.sort_order
         FROM sched.legal_procedure_tpl t JOIN md.procedure p ON p.id = t.procedure_id WHERE t.deleted_at IS NULL ORDER BY t.sort_order`);
    const tplItems = await q<{ procedure_id: string; kind: string; name: string; required: boolean; basis: string | null; doc_kind: string | null }>(
      'SELECT procedure_id, kind, name, required, basis, doc_kind FROM sched.legal_procedure_tpl_item WHERE deleted_at IS NULL ORDER BY sort_order');
    const procedures: Bundle['procedures'] = tpl.map((p) => ({
      code: p.code, name: p.name, authority: cleanAgency(p.agency_text, agencies) || 'Cơ quan có thẩm quyền', statutoryDays: p.deadline_days || null, calendarDays: !p.use_workdays,
      basis: cleanBasis(p.basis_text), sortOrder: 100 + p.sort_order,
      papers: tplItems.filter((i) => i.procedure_id === p.id).map((i) => ({ name: i.name, kind: ITEM_KIND[i.kind] ?? 'INPUT', required: i.required, basis: cleanBasis(i.basis), docKind: i.doc_kind })),
    }));
    const tplCodes = new Set(procedures.map((p) => p.code));

    const stepRows = await q<Record<string, never> & { id: string; project_id: string; phase: string; proc_code: string | null; proc_agency: string | null; [k: string]: unknown }>(
      `SELECT s.*, ph.code AS phase, p.code AS proc_code, p.agency_text AS proc_agency FROM sched.legal_step s JOIN md.phase ph ON ph.id = s.phase_id
         LEFT JOIN md.procedure p ON p.id = s.procedure_id WHERE s.deleted_at IS NULL ORDER BY s.sort_order`);
    const steps: Bundle['steps'] = [];
    for (const s of stepRows as Record<string, any>[]) {
      const projectCode = ours.get(s.project_id);
      if (!projectCode) { skipped.push({ table: 'legal_step', id: s.id, why: 'dự án không có bên mình' }); continue; }
      if (NAMES_PERSON.test(`${s.name} ${s.note ?? ''} ${s.issue_text ?? ''}`)) { skipped.push({ table: 'legal_step', id: s.id, why: 'có tên người' }); continue; }
      steps.push({
        id: s.id, projectCode, phase: s.phase, sheet: s.sheet_label, section: s.section, seq: s.seq_label, name: s.name, sortOrder: s.sort_order,
        procedureCode: s.proc_code && tplCodes.has(s.proc_code) ? s.proc_code : null, agency: cleanAgency(s.agency_text ?? s.proc_agency, agencies),
        prepDays: s.prep_days, procDays: s.proc_days, workdays: s.use_workdays,
        planStart: d(s.plan_start), planSubmit: d(s.plan_submit), planEnd: d(s.plan_end), baselineStart: d(s.baseline_start), baselineEnd: d(s.baseline_end),
        actualStart: d(s.actual_start), actualSubmit: d(s.actual_submit), actualEnd: d(s.actual_end), status: STEP_STATUS[s.status] ?? 'TODO',
        note: s.note ?? '', issueKind: s.issue_kind, issueText: s.issue_text ?? '', issueSince: d(s.issue_since), fixed: s.is_fixed,
      });
    }
    const stepIds = new Set(steps.map((s) => s.id));
    const deps = (await q<{ step_id: string; depends_on_id: string }>('SELECT step_id, depends_on_id FROM sched.legal_step_dep WHERE deleted_at IS NULL'))
      .filter((x) => stepIds.has(x.step_id) && stepIds.has(x.depends_on_id)).map((x) => ({ stepId: x.step_id, dependsOnId: x.depends_on_id }));

    const items: Bundle['items'] = [];
    for (const i of await q<Record<string, any>>('SELECT * FROM sched.legal_step_item WHERE deleted_at IS NULL ORDER BY sort_order')) {
      if (!stepIds.has(i.step_id)) { skipped.push({ table: 'legal_step_item', id: i.id, why: 'bước không được nạp' }); continue; }
      if (NAMES_PERSON.test(`${i.name} ${i.note ?? ''} ${i.reason ?? ''} ${i.issue_text ?? ''}`)) { skipped.push({ table: 'legal_step_item', id: i.id, why: 'có tên người' }); continue; }
      items.push({
        id: i.id, stepId: i.step_id, kind: ITEM_KIND[i.kind] ?? 'INPUT', name: i.name, required: i.required, basis: cleanBasis(i.basis), source: ITEM_SOURCE[i.item_source] ?? 'USER',
        docKind: i.doc_kind, notApplicable: i.not_applicable, refText: i.ref_text ?? '', note: i.note ?? '', sortOrder: i.sort_order, done: i.done, doneAt: ts(i.done_at), dueOn: d(i.due_on),
        supplement: i.is_supplement, reason: i.reason ?? '', requestedBy: cleanAgency(i.requested_by_text, agencies), startOn: d(i.start_on), issueKind: i.issue_kind, issueText: i.issue_text ?? '',
      });
    }
    const itemIds = new Set(items.map((i) => i.id));

    const extensions: Bundle['extensions'] = [];
    for (const e of await q<Record<string, any>>('SELECT * FROM sched.legal_extension WHERE deleted_at IS NULL')) {
      const projectCode = ours.get(e.project_id);
      if (!projectCode || !stepIds.has(e.step_id) || (e.item_id && !itemIds.has(e.item_id))) { skipped.push({ table: 'legal_extension', id: e.id, why: 'bước hoặc hồ sơ không được nạp' }); continue; }
      extensions.push({ id: e.id, projectCode, stepId: e.step_id, itemId: e.item_id, oldDue: d(e.old_due), newDue: d(e.new_due)!, reason: e.reason, status: EXT_STATUS[e.status] ?? 'PENDING', requestedAt: ts(e.requested_at)!, decisionNote: e.decision_note ?? '', approvedDue: d(e.approved_due) });
    }

    const drafts: Bundle['drafts'] = [];
    const arr = (v: unknown) => (Array.isArray(v) ? v.map(String) : []);
    for (const x of await q<Record<string, any>>('SELECT * FROM sched.legal_draft WHERE deleted_at IS NULL')) {
      const projectCode = ours.get(x.project_id);
      if (!projectCode) { skipped.push({ table: 'legal_draft', id: x.id, why: 'dự án không có bên mình' }); continue; }
      if (x.gpmb_household_no !== null) { skipped.push({ table: 'legal_draft', id: x.id, why: 'dự thảo cho từng hộ' }); continue; }
      if (NAMES_PERSON.test(`${x.subject} ${x.body ?? ''}`)) { skipped.push({ table: 'legal_draft', id: x.id, why: 'có tên người' }); continue; }
      const signer = Array.isArray(x.signers) ? x.signers[0] : null;
      drafts.push({
        id: x.id, projectCode, stepId: x.step_id && stepIds.has(x.step_id) ? x.step_id : null, itemId: x.item_id && itemIds.has(x.item_id) ? x.item_id : null, kind: x.kind ?? 'KHAC',
        number: x.number_text ?? '', issuer: x.issuer ?? '', unit: x.unit ?? '', place: x.place ?? '', dateText: x.date_text ?? '', subject: x.subject ?? '', authority: x.authority ?? '',
        recipients: arr(x.recipients), bases: arr(x.bases), body: x.body ?? '', receivers: arr(x.receivers), signerTitle: String(signer?.title ?? '').split('\n')[0]!.trim(),
        status: x.status === 'DA_CHOT' ? 'FINAL' : 'DRAFT', version: x.version ?? 1, finalizedAt: ts(x.finalized_at),
      });
    }

    const docRows = await q<Record<string, any>>(
      `SELECT d.*, dt.code AS type_code, ds.name AS status_name, ag.name AS agency_name, le.name AS entity_name, ph.code AS phase_code, pr.code AS proc_code, ci.code AS archive_code,
              f.original_name AS file_name, (SELECT sl.file_name FROM doc.drive_match m JOIN doc.source_file_link sl ON sl.id = m.source_file_link_id
                                               WHERE m.target_table = 'doc.project_document' AND m.target_root_id = d.root_id AND m.deleted_at IS NULL ORDER BY m.confidence DESC NULLS LAST LIMIT 1) AS drive_name
         FROM doc.project_document d JOIN md.document_type dt ON dt.id = d.doc_type_id
         LEFT JOIN md.document_status ds ON ds.id = d.doc_status_id LEFT JOIN md.agency ag ON ag.id = d.issuer_agency_id LEFT JOIN core.legal_entity le ON le.id = d.issuer_entity_id
         LEFT JOIN md.phase ph ON ph.id = d.phase_id LEFT JOIN md.procedure pr ON pr.id = d.procedure_id LEFT JOIN md.code_item ci ON ci.id = d.archive_status_item_id
         LEFT JOIN doc.file f ON f.id = d.main_file_id
        WHERE d.deleted_at IS NULL ORDER BY d.code, d.version_no`);
    const documents: Bundle['documents'] = [];
    for (const x of docRows) {
      const projectCode = ours.get(x.project_id);
      if (!projectCode) { skipped.push({ table: 'project_document', id: x.id, why: 'dự án không có bên mình' }); continue; }
      if (NAMES_PERSON.test(`${x.summary ?? ''} ${x.number_text ?? ''}`)) { skipped.push({ table: 'project_document', id: x.id, why: 'có tên người' }); continue; }
      documents.push({
        id: x.id, projectCode, code: x.code, rootId: x.root_id ?? x.id, version: x.version_no ?? 1, current: !!x.is_effective, docType: x.type_code, number: x.number_text ?? '',
        issuedOn: d(x.issued_on), receivedOn: d(x.received_on), issuer: x.agency_name ?? x.entity_name ?? x.issuer_temp_name ?? x.entity_name_on_doc ?? '', issuerTemp: !x.agency_name && !x.entity_name && !!x.issuer_temp_name,
        signerTitle: x.signer_title ?? '', summary: x.summary ?? '(không có trích yếu)', docStatus: x.status_name ?? 'Còn hiệu lực', validFrom: d(x.valid_from), validTo: d(x.valid_to), phase: x.phase_code,
        procedureCode: x.proc_code && tplCodes.has(x.proc_code) ? x.proc_code : null, faceValue: x.face_value === null ? null : String(x.face_value), copyKind: x.copy_kind ?? 'CHUA_CO',
        unsigned: UNSIGNED.includes(x.archive_code ?? ''), paperLocation: x.paper_location ?? '', legalRegister: x.is_legal_register !== false, reliability: x.reliability_code ?? 'NHAP_TRUC_TIEP',
        approval: APPROVAL[x.approval_status] ?? 'DRAFT', source: NAMES_PERSON.test(x.source ?? '') ? '' : x.source ?? '', sourceFile: x.file_name ?? x.drive_name ?? '', createdAt: ts(x.created_at)!,
      });
    }
    const docIds = new Set(documents.map((x) => x.id));
    const linkRows = await q<Record<string, any>>(
      `SELECT l.*, coalesce(
          (SELECT 'HĐ ' || coalesce(c.contract_number, c.code) || coalesce(' · ' || c.name, '') FROM cost.contract c WHERE l.target_table = 'cost.contract' AND c.id = l.target_id),
          (SELECT p.code || coalesce(' · ' || p.name, '') FROM cost.package p WHERE l.target_table = 'cost.package' AND p.id = l.target_id),
          (SELECT a.code FROM cost.advance a WHERE l.target_table = 'cost.advance' AND a.id = l.target_id),
          (SELECT m.code FROM sched.project_milestone m WHERE l.target_table = 'sched.project_milestone' AND m.id = l.target_id),
          (SELECT v.code FROM design.version_event v WHERE l.target_table = 'design.version_event' AND v.id = l.target_id),
          (SELECT r.description FROM doc.required_doc_line r WHERE l.target_table = 'doc.required_doc_line' AND r.id = l.target_id)) AS label
         FROM doc.document_link l WHERE l.deleted_at IS NULL`);
    const links: Bundle['links'] = [];
    for (const l of linkRows) {
      if (!docIds.has(l.document_id)) { skipped.push({ table: 'document_link', id: l.id, why: 'văn bản không được nạp' }); continue; }
      if (!l.label || NAMES_PERSON.test(l.label)) { skipped.push({ table: 'document_link', id: l.id, why: l.label ? 'có tên người' : 'không tìm thấy đối tượng liên kết' }); continue; }
      links.push({ id: l.id, documentId: l.document_id, targetKind: LINK_KIND[l.target_table] ?? 'OTHER', label: l.label, role: l.link_role ?? 'THAM_KHAO', note: l.note ?? '' });
    }
    // SCR-T5-25 template library: household blanks and personal fields stay out; a household template is listed, not draftable.
    const procOf = new Map(tpl.map((p) => [p.id, p.code]));
    const basisRows = await q<{ template_id: string; article_text: string | null; number_text: string | null }>(
      'SELECT b.template_id, b.article_text, l.number_text FROM sched.legal_doc_template_basis b LEFT JOIN md.legal_document l ON l.id = b.legal_document_id WHERE b.deleted_at IS NULL ORDER BY b.sort_order');
    const fields: NonNullable<Bundle['fields']> = (await q<Record<string, any>>('SELECT * FROM sched.legal_doc_field WHERE deleted_at IS NULL ORDER BY sort_order'))
      .filter((f) => { const keep = !f.is_pii && f.source !== 'HO_DAN'; if (!keep) skipped.push({ table: 'legal_doc_field', id: f.key, why: 'trường dữ liệu cá nhân, hộ dân' }); return keep; })
      .map((f) => ({ key: f.key, label: f.label, valueType: f.value_type ?? 'TEXT', source: f.source, description: f.description ?? '', example: NAMES_PERSON.test(f.example ?? '') ? '' : f.example ?? '', sortOrder: f.sort_order ?? 0 }));
    const templates: NonNullable<Bundle['templates']> = [];
    for (const t of await q<Record<string, any>>('SELECT * FROM sched.legal_doc_template WHERE deleted_at IS NULL ORDER BY sort_order, code')) {
      if (NAMES_PERSON.test(`${t.subject_tpl ?? ''} ${t.body_tpl ?? ''}`)) { skipped.push({ table: 'legal_doc_template', id: t.code, why: 'có tên người' }); continue; }
      const law = basisRows.filter((b) => b.template_id === t.id && b.number_text).map((b) => `${b.number_text}${b.article_text ? ` (${b.article_text})` : ''}`);
      const signer = Array.isArray(t.signers_tpl) ? t.signers_tpl[0] : null;
      templates.push({
        id: t.id, code: t.code, name: t.name, kind: t.doc_kind ?? 'KHAC', procedureCode: t.procedure_id ? procOf.get(t.procedure_id) ?? null : null, subject: t.subject_tpl ?? '', issuer: t.issuer_tpl ?? '', unit: t.unit_tpl ?? '',
        number: t.number_tpl ?? '', authority: t.authority_tpl ?? '', recipients: arr(t.recipients_tpl), bases: [...law, ...arr(t.bases_extra)], body: t.body_tpl ?? '', receivers: arr(t.receivers_tpl),
        signerTitle: String(signer?.title ?? ''), fields: Array.isArray(t.fields) ? t.fields.map((f: { key: string }) => f.key).filter((k: string) => fields.some((x) => x.key === k)) : [], basisText: t.basis_text ?? '',
        perHousehold: !!t.is_per_household, usable: t.is_usable !== false, usageNote: t.usage_note ?? '', keywords: Array.isArray(t.keywords) ? t.keywords : [], sortOrder: t.sort_order ?? 0,
      });
    }
    return { source: 'khach_qlda_ref', procedures, steps, deps, items, extensions, drafts, documents, links, skipped, templates, fields };
  } finally {
    await c.end();
  }
}

const D = (v: Day) => (v ? new Date(`${v}T00:00:00Z`) : null);

/** Upserts the bundle; a dry run counts what would be added and changed. Returns the counts per table. */
export async function applyBundle(prisma: PrismaClient, b: Bundle, write: boolean) {
  const projects = new Set((await prisma.project.findMany({ select: { code: true } })).map((p) => p.code));
  const counts: Record<string, { add: number; update: number; skip: number }> = {};
  const tally = (t: string, k: 'add' | 'update' | 'skip') => ((counts[t] ??= { add: 0, update: 0, skip: 0 })[k] += 1);
  const exists = async (t: string, ids: string[], find: (ids: string[]) => Promise<{ id: string }[]>) => {
    const have = new Set((await find(ids)).map((r) => r.id));
    for (const id of ids) tally(t, have.has(id) ? 'update' : 'add');
  };
  const missingProject = (code: string, t: string) => { if (projects.has(code)) return false; tally(t, 'skip'); return true; };

  const steps = b.steps.filter((s) => !missingProject(s.projectCode, 'legal_plan_step'));
  const stepIds = new Set(steps.map((s) => s.id));
  const items = b.items.filter((i) => stepIds.has(i.stepId));
  const docs = b.documents.filter((x) => !missingProject(x.projectCode, 'project_document'));
  const docIds = new Set(docs.map((x) => x.id));

  const have = new Set((await prisma.legalProcedure.findMany({ where: { code: { in: b.procedures.map((p) => p.code) } }, select: { code: true } })).map((p) => p.code));
  for (const p of b.procedures) tally('legal_procedure', have.has(p.code) ? 'update' : 'add');
  await exists('legal_plan_step', steps.map((s) => s.id), (ids) => prisma.legalPlanStep.findMany({ where: { id: { in: ids } }, select: { id: true } }));
  await exists('legal_plan_item', items.map((s) => s.id), (ids) => prisma.legalPlanItem.findMany({ where: { id: { in: ids } }, select: { id: true } }));
  await exists('legal_extension', b.extensions.filter((e) => stepIds.has(e.stepId)).map((s) => s.id), (ids) => prisma.legalExtension.findMany({ where: { id: { in: ids } }, select: { id: true } }));
  await exists('legal_plan_draft', b.drafts.filter((x) => projects.has(x.projectCode)).map((s) => s.id), (ids) => prisma.legalPlanDraft.findMany({ where: { id: { in: ids } }, select: { id: true } }));
  await exists('project_document', docs.map((s) => s.id), (ids) => prisma.projectDocument.findMany({ where: { id: { in: ids } }, select: { id: true } }));
  await exists('project_document_link', b.links.filter((l) => docIds.has(l.documentId)).map((s) => s.id), (ids) => prisma.projectDocumentLink.findMany({ where: { id: { in: ids } }, select: { id: true } }));
  counts.legal_plan_dep = { add: b.deps.filter((x) => stepIds.has(x.stepId)).length, update: 0, skip: 0 };
  const haveTpl = new Set((await prisma.legalDocTemplate.findMany({ select: { code: true } })).map((t) => t.code));
  for (const t of b.templates ?? []) tally('legal_doc_template', haveTpl.has(t.code) ? 'update' : 'add');
  const haveField = new Set((await prisma.legalDocField.findMany({ select: { key: true } })).map((f) => f.key));
  for (const f of b.fields ?? []) tally('legal_doc_field', haveField.has(f.key) ? 'update' : 'add');
  if (!write) return counts;

  for (const f of b.fields ?? []) { const { key, ...data } = f; await prisma.legalDocField.upsert({ where: { key }, create: f, update: data }); }
  const procs = new Set((await prisma.legalProcedure.findMany({ select: { code: true } })).map((p) => p.code));
  for (const t of b.templates ?? []) {
    const { id, code, ...rest } = t;
    const data = { ...rest, procedureCode: t.procedureCode && (procs.has(t.procedureCode) || b.procedures.some((p) => p.code === t.procedureCode)) ? t.procedureCode : null, search: searchText(code, t.name, t.subject, ...t.keywords) };
    await prisma.legalDocTemplate.upsert({ where: { code }, create: { code, sourceId: id, ...data }, update: data });
  }

  for (const p of b.procedures) {
    const data = { name: p.name, authority: p.authority, statutoryDays: p.statutoryDays, calendarDays: p.calendarDays, basis: p.basis, documents: p.papers.map((x) => x.name), papers: p.papers, sortOrder: p.sortOrder, search: searchText(p.code, p.name, p.authority) };
    await prisma.legalProcedure.upsert({ where: { code: p.code }, create: { code: p.code, ...data }, update: data });
  }
  for (const s of steps) {
    const { id, ...rest } = s;
    const data = { ...rest, planStart: D(s.planStart), planSubmit: D(s.planSubmit), planEnd: D(s.planEnd), baselineStart: D(s.baselineStart), baselineEnd: D(s.baselineEnd), actualStart: D(s.actualStart), actualSubmit: D(s.actualSubmit), actualEnd: D(s.actualEnd), issueSince: D(s.issueSince) };
    await prisma.legalPlanStep.upsert({ where: { id }, create: { id, sourceId: id, ...data }, update: data });
  }
  // Dependencies are replaced as a set, so a link removed on the customer's side goes here too.
  await prisma.$transaction([
    prisma.legalPlanDep.deleteMany({ where: { stepId: { in: [...stepIds] } } }),
    prisma.legalPlanDep.createMany({ data: b.deps.filter((x) => stepIds.has(x.stepId)), skipDuplicates: true }),
  ]);
  for (const i of items) {
    const { id, doneAt, ...rest } = i;
    const data = { ...rest, doneAt: doneAt ? new Date(doneAt) : null, dueOn: D(i.dueOn), startOn: D(i.startOn) };
    await prisma.legalPlanItem.upsert({ where: { id }, create: { id, sourceId: id, ...data }, update: data });
  }
  for (const e of b.extensions.filter((x) => stepIds.has(x.stepId))) {
    const { id, ...rest } = e;
    const data = { ...rest, status: rest.status as never, oldDue: D(e.oldDue), newDue: D(e.newDue)!, approvedDue: D(e.approvedDue), requestedAt: new Date(e.requestedAt) };
    await prisma.legalExtension.upsert({ where: { id }, create: { id, sourceId: id, ...data }, update: data });
  }
  for (const x of b.drafts.filter((y) => projects.has(y.projectCode))) {
    const { id, finalizedAt, ...rest } = x;
    const data = { ...rest, stepId: x.stepId && stepIds.has(x.stepId) ? x.stepId : null, finalizedAt: finalizedAt ? new Date(finalizedAt) : null };
    await prisma.legalPlanDraft.upsert({ where: { id }, create: { id, sourceId: id, ...data }, update: data });
  }
  for (const x of docs) {
    const { id, createdAt, faceValue, ...rest } = x;
    const data = { ...rest, issuedOn: D(x.issuedOn), receivedOn: D(x.receivedOn), validFrom: D(x.validFrom), validTo: D(x.validTo), faceValue, search: searchText(x.code, x.number, x.summary, x.issuer, x.signerTitle) };
    await prisma.projectDocument.upsert({ where: { id }, create: { id, sourceId: id, createdAt: new Date(createdAt), ...data }, update: data });
  }
  for (const l of b.links.filter((y) => docIds.has(y.documentId))) {
    const { id, ...data } = l;
    await prisma.projectDocumentLink.upsert({ where: { id }, create: { id, sourceId: id, ...data }, update: data });
  }
  return counts;
}

async function main() {
  const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split('=').slice(1).join('=');
  const write = process.argv.includes('--apply');
  const from = arg('from');
  const out = arg('out');
  const bundle: Bundle = from ? JSON.parse(readFileSync(from, 'utf8')) : await readReference(refUrl());
  console.log(`Nguồn: ${from ?? bundle.source}`);
  console.log(`Đọc được: ${bundle.procedures.length} thủ tục mẫu (${bundle.procedures.reduce((n, p) => n + p.papers.length, 0)} hồ sơ), ${bundle.steps.length} bước, ${bundle.deps.length} phụ thuộc, ${bundle.items.length} hồ sơ, ${bundle.extensions.length} gia hạn, ${bundle.drafts.length} dự thảo, ${bundle.documents.length} văn bản, ${bundle.links.length} liên kết, ${bundle.templates?.length ?? 0} mẫu dự thảo, ${bundle.fields?.length ?? 0} trường điền mẫu`);
  const why = new Map<string, number>();
  for (const s of bundle.skipped) why.set(`${s.table}: ${s.why}`, (why.get(`${s.table}: ${s.why}`) ?? 0) + 1);
  console.log(`Bỏ qua ${bundle.skipped.length} dòng${why.size ? ':' : ''}`);
  for (const [k, n] of why) console.log(`  ${k} — ${n}`);
  if (out) {
    writeFileSync(out, JSON.stringify(bundle));
    console.log(`Đã ghi gói ${out}`);
    return;
  }
  const prisma = newPrisma();
  try {
    const counts = await applyBundle(prisma, bundle, write);
    console.log(write ? 'Đã ghi:' : 'Chạy thử (thêm --apply để ghi):');
    for (const [t, c] of Object.entries(counts)) console.log(`  ${t}: thêm ${c.add}, cập nhật ${c.update}${c.skip ? `, bỏ qua ${c.skip} (dự án chưa có)` : ''}`);
  } finally {
    await prisma.$disconnect();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
