/**
 * Loads the Khối's design and estimate track from their app: `design.dossier*`, `design.version_*`, `design.drawing_ref`,
 * `design.handover_item` (BIM models and reads: load-khach-bim.ts), and
 * `cost.price_book*`, `cost.resource_price`, `cost.norm_*`, `cost.cost_rate`, `cost.mapping_rule*`, `cost.detail_estimate*`.
 *
 *   npx tsx --env-file-if-exists=.env scripts/load-khach-design.ts                 dry run from the reference DB
 *   npx tsx --env-file-if-exists=.env scripts/load-khach-design.ts --apply
 *   npx tsx --env-file-if-exists=.env scripts/load-khach-design.ts --out=x.json    bundle only
 *   npx tsx --env-file-if-exists=.env scripts/load-khach-design.ts --from=x.json [--apply]
 *
 * Rows keep the customer's ids so a second run updates. Creators, approvers and preparers are left out; a row whose text
 * names a person is skipped and listed. File bytes are not brought over: a Rev lists its files by name.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import pg from 'pg';
import { newPrisma } from '../src/db';
import { DISCIPLINES } from '../src/design/design';
import { EstimatesController } from '../src/estimate/estimates.controller';
import type { EstimateApproval, PriceBookStatus, PrismaClient } from '../src/generated/prisma/client';
import type { PrismaService } from '../src/prisma.service';
import { NAMES_PERSON, refUrl } from './load-khach-legal';

const PROJECTS: Record<string, string> = { 'DA-DHP': '08', 'DA-CTS': '07', 'DA-TNS': '06' };
const REV_STATUS: Record<string, string> = { DANG_LAP: 'DRAFTING', DA_NOP: 'SUBMITTED', DA_PHE_DUYET: 'APPROVED', DUNG: 'STOPPED' };
const EVENT: Record<string, string> = { THAM_TRA: 'REVIEW', THAM_DINH: 'APPRAISAL', PHE_DUYET: 'APPROVAL', DUNG: 'STOP' };
const BOOK_STATUS: Record<string, PriceBookStatus> = { NHAP: 'DRAFT', CHO_DUYET: 'PENDING', DA_DUYET: 'EFFECTIVE', HET_HIEU_LUC: 'EXPIRED', THAY_THE: 'EXPIRED' };
const APPROVAL: Record<string, EstimateApproval> = { NHAP: 'DRAFT', CHO_DUYET: 'PENDING', DA_DUYET: 'APPROVED', TRA_LAI: 'RETURNED', THAY_THE: 'REPLACED' };
const CALC: Record<string, string> = { CHAN_THIEU_GIA: 'BLOCKED', DA_TINH: 'OK', CHUA_TINH: 'NOT_RUN' };
const SOURCE_KIND: Record<string, string> = { MO_HINH: 'MODEL', TEP: 'FILE', DWG: 'DWG' };
const LINE_ORIGIN: Record<string, string> = { QUY_TAC: 'RULE', THU_CONG: 'MANUAL', HE_SO: 'COEF' };
const PRICE_SOURCE: Record<string, string> = { THIEU: 'MISSING', DINH_MUC: 'NORM', NHAP_TAY: 'MANUAL' };

type Day = string | null;
type Num = number | null;
const d = (v: Date | string | null | undefined): Day => (v ? (v instanceof Date ? new Date(Date.UTC(v.getFullYear(), v.getMonth(), v.getDate())).toISOString().slice(0, 10) : String(v).slice(0, 10)) : null);
const D = (v: Day) => (v ? new Date(`${v}T00:00:00Z`) : null);
/** pg hands back arrays of their domain types as «{A,B}». */
const arr = (v: unknown): string[] => (Array.isArray(v) ? v : typeof v === 'string' ? v.replace(/^\{|\}$/g, '').split(',').filter(Boolean) : []);
const num = (v: unknown): Num => (v === null || v === undefined ? null : Number(v));
/** «DON_GIA» books say what they price in their code (BG-DON_GIA_NC-…). */
const bookKind = (kind: string, code: string) => (kind === 'DON_GIA' ? (/_(VL|NC|M)-/.exec(code)?.[1] ?? 'VL') : kind === 'DINH_MUC' ? 'DM' : kind === 'HE_SO' ? 'HS' : kind);

export interface Bundle {
  dossiers: { id: string; projectCode: string; code: string; parentId: string | null; group: boolean; name: string; step: string | null; discipline: string | null; active: boolean; inactiveReason: string; note: string; sortOrder: number }[];
  revs: { id: string; dossierId: string; seq: number; label: string; kind: string; changeDescription: string; status: string; forConstruction: boolean; preparedOn: Day; events: { type: string; on: Day; performer: string; conclusion: string }[]; sourceFiles: string[] }[];
  handover: { id: string; projectCode: string; seq: string; title: string; number: string; itemOn: Day; official: boolean; sourceFile: string; sourceSheet: string; dossierId: string | null; excluded: boolean; excludeReason: string }[];
  drawings: { id: string; projectCode: string; code: string; name: string; discipline: string; revision: string; issuedOn: Day; dossierId: string | null; note: string }[];
  regions: { code: string; name: string }[];
  workTypes: { code: string; name: string; sortOrder: number }[];
  books: { id: string; code: string; kind: string; name: string; region: string; period: string; workType: string; docNumber: string; docTitle: string; issuedOn: Day; issuer: string; sourceUrl: string; sourceNote: string; sourceFile: string; caveat: string; testOnly: boolean; needsReview: boolean; status: PriceBookStatus; validFrom: Day; validTo: Day; previousId: string | null; contentSha: string }[];
  prices: { id: string; bookId: string; code: string; type: string; name: string; unit: string; basePrice: number; freight: number; factor: number; sourceRef: string; reviewNote: string; sortOrder: number }[];
  norms: { id: string; bookId: string; code: string; name: string; unit: string; chapter: string; otherMaterialPct: Num; otherMachinePct: Num; sortOrder: number; consumption: { resourceCode: string; resourceType: string; name: string; unit: string; quantity: number; sortOrder: number }[] }[];
  rates: { id: string; bookId: string; rateType: string; workType: string | null; rangeFrom: Num; rangeTo: Num; base: string | null; value: number; unit: string; basis: string; sortOrder: number }[];
  ruleSets: { id: string; code: string; version: number; name: string; scope: string; projectCode: string | null; discipline: string; workType: string; sample: boolean; description: string; status: EstimateApproval; validFrom: Day }[];
  rules: { id: string; setId: string; code: string; name: string; group: string; kind: string; confidence: string; priority: number; exclusionGroup: string; conditions: unknown; measure: string | null; factor: number; deduct: unknown; fromRules: string[]; inputKey: string | null; splitByStorey: boolean; basis: string; note: string; sortOrder: number }[];
  targets: { id: string; ruleId: string; no: number; lineKey: string; section: string; workCode: string; workName: string; unit: string; share: number }[];
  estimates: { id: string; projectCode: string; code: string; version: number; name: string; sourceKind: string; sourceLabel: string; ruleSetId: string | null; books: Record<string, string | null>; pricePeriod: string; region: string; workType: string; coveragePct: Num; waiting: number; calcStatus: string; totalBeforeTax: Num; vat: Num; totalAfterTax: Num; totalRounded: Num; note: string; status: EstimateApproval }[];
  sections: { id: string; estimateId: string; sortOrder: number; name: string; totals: Record<string, unknown> }[];
  lines: { id: string; estimateId: string; sectionId: string | null; lineNo: number; storey: string; group: string; code: string; name: string; unit: string; origin: string; ruleCodes: string[]; quantity: number; qtyAdjust: Num; adjustReason: string; baseLineId: string | null; coef: Num; coefBasis: string; sourceNote: string; unitVl: Num; unitNc: Num; unitM: Num; amount: Num; priceSource: string }[];
  skipped: { table: string; id: string; why: string }[];
}

export async function readReference(url: string): Promise<Bundle> {
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  const q = async <T = Record<string, any>>(sql: string) => (await c.query(sql)).rows as T[];
  try {
    const skipped: Bundle['skipped'] = [];
    const ours = new Map((await q<{ id: string; code: string }>('SELECT id, code FROM core.project')).filter((p) => PROJECTS[p.code]).map((p) => [p.id, PROJECTS[p.code]!]));
    const person = (table: string, id: string, ...texts: (string | null)[]) => { if (texts.some((t) => t && NAMES_PERSON.test(t))) { skipped.push({ table, id, why: 'ghi tên người' }); return true; } return false; };

    const dossiers: Bundle['dossiers'] = (await q('SELECT * FROM design.dossier WHERE is_effective AND deleted_at IS NULL ORDER BY ord, code'))
      .filter((r) => ours.has(r.project_id) && !person('design.dossier', r.id, r.name, r.note))
      .map((r, i) => ({ id: r.id, projectCode: ours.get(r.project_id)!, code: r.code, parentId: r.parent_id, group: r.is_group, name: r.name, step: r.step_code, discipline: DISCIPLINES[r.discipline_code] ? r.discipline_code : r.discipline_code ? 'KHAC' : null, active: r.is_active, inactiveReason: r.inactive_reason ?? '', note: r.note ?? '', sortOrder: r.ord ?? (i + 1) * 10 }));
    const dossierIds = new Set(dossiers.map((x) => x.id));
    const events = new Map<string, Bundle['revs'][number]['events']>();
    for (const e of await q('SELECT * FROM design.version_event WHERE is_effective AND deleted_at IS NULL ORDER BY event_date'))
      events.set(e.version_id, [...(events.get(e.version_id) ?? []), { type: EVENT[e.event_type] ?? e.event_type, on: d(e.event_date), performer: e.performer_name && !NAMES_PERSON.test(e.performer_name) ? e.performer_name : '', conclusion: e.conclusion ?? e.stop_cancel_reason ?? '' }]);
    const files = new Map<string, string[]>();
    for (const f of await q('SELECT vf.version_id, f.original_name FROM design.version_file vf JOIN doc.file f ON f.id = vf.file_id WHERE vf.deleted_at IS NULL ORDER BY f.original_name'))
      files.set(f.version_id, [...(files.get(f.version_id) ?? []), f.original_name]);
    const revs: Bundle['revs'] = (await q('SELECT * FROM design.dossier_version WHERE is_effective AND deleted_at IS NULL ORDER BY seq_no'))
      .filter((r) => dossierIds.has(r.dossier_id))
      .map((r) => ({ id: r.id, dossierId: r.dossier_id, seq: r.seq_no, label: r.label ?? `Rev ${r.seq_no - 1}`, kind: r.version_kind === 'DIEU_CHINH' ? 'ADJUST' : 'NEW', changeDescription: r.change_description ?? '', status: REV_STATUS[r.business_status] ?? 'DRAFTING', forConstruction: !!r.for_construction, preparedOn: d(r.prepared_on), events: events.get(r.id) ?? [], sourceFiles: files.get(r.id) ?? [] }));

    const handover: Bundle['handover'] = (await q('SELECT * FROM design.handover_item WHERE deleted_at IS NULL ORDER BY source_seq'))
      .filter((r) => ours.has(r.project_id) && !person('design.handover_item', r.id, r.title))
      .map((r) => ({ id: r.id, projectCode: ours.get(r.project_id)!, seq: r.source_seq ?? '', title: r.title, number: r.number_text ?? '', itemOn: d(r.item_date), official: r.is_official ?? true, sourceFile: r.source_file ?? '', sourceSheet: r.source_sheet ?? '', dossierId: dossierIds.has(r.mapped_dossier_id) ? r.mapped_dossier_id : null, excluded: !!r.excluded, excludeReason: r.exclude_reason ?? '' }));

    const seen = new Set<string>();
    const drawings: Bundle['drawings'] = (await q('SELECT * FROM design.drawing_ref WHERE deleted_at IS NULL ORDER BY ord, file_name')).filter((r) => ours.has(r.project_id)).map((r) => {
      // Their drawing number is empty on every loaded file; the file name stands in, as on their catalogue.
      let code = (r.drawing_no || String(r.file_name).replace(/\.[^.]*$/, '')).slice(0, 80);
      const key = (k: string) => `${ours.get(r.project_id)}|${k}`;
      for (let n = 2; seen.has(key(code)); n++) code = `${code.replace(/ \(\d+\)$/, '')} (${n})`;
      seen.add(key(code));
      return { id: r.id, projectCode: ours.get(r.project_id)!, code, name: r.title || r.file_name, discipline: DISCIPLINES[r.discipline_code] ?? 'Khác', revision: '0', issuedOn: d(r.issued_on), dossierId: dossierIds.has(r.dossier_id) ? r.dossier_id : null, note: r.file_kind === 'THUYET_MINH' ? 'Thuyết minh' : '' };
    });

    const regions = (await q('SELECT code, name FROM cost.price_region WHERE deleted_at IS NULL ORDER BY code')).map((r) => ({ code: r.code, name: r.name }));
    const workTypes = (await q('SELECT code, name, display_order FROM cost.work_type WHERE deleted_at IS NULL ORDER BY display_order')).map((r, i) => ({ code: r.code, name: r.name, sortOrder: r.display_order ?? i + 1 }));
    const books: Bundle['books'] = (await q('SELECT * FROM cost.price_book WHERE deleted_at IS NULL AND is_effective ORDER BY code')).map((b) => ({
      id: b.id, code: b.code, kind: bookKind(b.book_kind, b.code), name: b.name, region: b.region_code ?? '', period: b.period_label ?? '', workType: b.work_type_code ?? '', docNumber: b.document_number ?? '', docTitle: b.document_title ?? '',
      issuedOn: d(b.issued_on), issuer: b.issuer_name ?? '', sourceUrl: b.source_url ?? '', sourceNote: b.basis_note ?? '', sourceFile: b.source_file_name ?? '', caveat: b.caveat_note ?? '', testOnly: !!b.is_test_only, needsReview: !!b.needs_review,
      status: BOOK_STATUS[b.approval_status] ?? 'DRAFT', validFrom: d(b.valid_from), validTo: d(b.valid_to), previousId: b.previous_book_id, contentSha: b.content_sha256 ?? '',
    }));
    const bookIds = new Set(books.map((b) => b.id));
    const prices: Bundle['prices'] = (await q('SELECT * FROM cost.resource_price WHERE deleted_at IS NULL ORDER BY display_order')).filter((p) => bookIds.has(p.price_book_id))
      .map((p, i) => ({ id: p.id, bookId: p.price_book_id, code: p.resource_code, type: p.resource_type, name: p.name, unit: p.unit ?? '', basePrice: Number(p.base_price ?? 0), freight: Number(p.freight ?? 0), factor: Number(p.price_factor ?? 1), sourceRef: p.source_ref ?? '', reviewNote: p.review_note ?? '', sortOrder: p.display_order ?? i }));
    const cons = new Map<string, Bundle['norms'][number]['consumption']>();
    for (const x of await q('SELECT c.norm_item_id, c.quantity, c.display_order, r.code, r.resource_type, r.name, r.unit FROM cost.norm_consumption c JOIN cost.resource r ON r.id = c.resource_id WHERE c.deleted_at IS NULL ORDER BY c.display_order'))
      cons.set(x.norm_item_id, [...(cons.get(x.norm_item_id) ?? []), { resourceCode: x.code, resourceType: x.resource_type, name: x.name ?? '', unit: x.unit ?? '', quantity: Number(x.quantity), sortOrder: x.display_order ?? 0 }]);
    const norms: Bundle['norms'] = (await q('SELECT * FROM cost.norm_item WHERE deleted_at IS NULL ORDER BY display_order')).filter((n) => bookIds.has(n.price_book_id))
      .map((n, i) => ({ id: n.id, bookId: n.price_book_id, code: n.code, name: n.name, unit: n.unit ?? '', chapter: n.chapter ?? '', otherMaterialPct: num(n.other_material_pct), otherMachinePct: num(n.other_machine_pct), sortOrder: n.display_order ?? i, consumption: cons.get(n.id) ?? [] }));
    const rates: Bundle['rates'] = (await q('SELECT * FROM cost.cost_rate WHERE deleted_at IS NULL ORDER BY display_order')).filter((r) => bookIds.has(r.price_book_id))
      .map((r, i) => ({ id: r.id, bookId: r.price_book_id, rateType: r.rate_type, workType: r.work_type_code, rangeFrom: num(r.range_from), rangeTo: num(r.range_to), base: r.base_code, value: Number(r.rate_value), unit: r.value_unit ?? 'PERCENT', basis: r.basis_ref ?? '', sortOrder: r.display_order ?? i }));

    const ruleSets: Bundle['ruleSets'] = (await q('SELECT * FROM cost.mapping_rule_set WHERE deleted_at IS NULL ORDER BY code, version_no')).map((s) => ({
      id: s.id, code: s.code, version: s.version_no ?? 1, name: s.name, scope: s.scope_code === 'DU_AN' ? 'PROJECT' : 'SHARED', projectCode: s.project_id ? ours.get(s.project_id) ?? null : null, discipline: s.discipline_code ?? '', workType: s.work_type_code ?? '', sample: !!s.is_sample, description: s.description ?? '', status: APPROVAL[s.approval_status] ?? 'DRAFT', validFrom: d(s.valid_from),
    }));
    const setIds = new Set(ruleSets.map((s) => s.id));
    const rules: Bundle['rules'] = (await q('SELECT * FROM cost.mapping_rule WHERE deleted_at IS NULL ORDER BY display_order')).filter((r) => setIds.has(r.rule_set_id)).map((r, i) => ({
      id: r.id, setId: r.rule_set_id, code: r.code, name: r.name, group: r.group_name ?? '', kind: r.kind_code, confidence: r.confidence_code ?? '', priority: r.priority ?? 100, exclusionGroup: r.exclusion_group ?? '', conditions: r.conditions ?? [], measure: r.measure_code, factor: Number(r.factor ?? 1), deduct: r.deduct ?? [], fromRules: arr(r.from_rule_codes), inputKey: r.input_key, splitByStorey: !!r.split_by_storey, basis: r.basis_text ?? '', note: r.note ?? '', sortOrder: r.display_order ?? i,
    }));
    const ruleIds = new Set(rules.map((r) => r.id));
    const targets: Bundle['targets'] = (await q('SELECT * FROM cost.mapping_rule_target WHERE deleted_at IS NULL ORDER BY rule_id, target_no')).filter((t) => ruleIds.has(t.rule_id))
      .map((t) => ({ id: t.id, ruleId: t.rule_id, no: t.target_no, lineKey: t.line_key, section: t.section_name ?? '', workCode: t.work_code ?? '', workName: t.work_name, unit: t.unit ?? '', share: Number(t.share ?? 1) }));

    const estRows = (await q('SELECT e.*, r.rule_set_id FROM cost.detail_estimate e LEFT JOIN (SELECT DISTINCT ON (estimate_id) estimate_id, rule_set_id FROM cost.estimate_rule_set) r ON r.estimate_id = e.id WHERE e.deleted_at IS NULL')).filter((e) => ours.has(e.project_id));
    const estimates: Bundle['estimates'] = estRows.map((e) => ({
      id: e.id, projectCode: ours.get(e.project_id)!, code: e.code, version: e.version_no ?? 1, name: e.name, sourceKind: SOURCE_KIND[e.source_kind] ?? 'FILE', sourceLabel: '', ruleSetId: setIds.has(e.rule_set_id) ? e.rule_set_id : null,
      books: { norm: e.norm_book_id, vl: e.vl_book_id, nc: e.nc_book_id, m: e.m_book_id, rate: e.rate_book_id, fallback: e.price_book_id }, pricePeriod: e.price_period ?? '', region: e.region_code ?? '', workType: e.work_type_code ?? '',
      coveragePct: num(e.coverage_pct), waiting: e.n_waiting ?? 0, calcStatus: CALC[e.calc_status] ?? 'NOT_RUN', totalBeforeTax: num(e.total_before_tax), vat: num(e.vat_amount), totalAfterTax: num(e.total_after_tax), totalRounded: num(e.total_rounded), note: e.note ?? '', status: APPROVAL[e.approval_status] ?? 'DRAFT',
    }));
    const estIds = new Set(estimates.map((e) => e.id));
    const sections: Bundle['sections'] = (await q('SELECT * FROM cost.detail_estimate_section WHERE deleted_at IS NULL ORDER BY ord')).filter((s) => estIds.has(s.estimate_id)).map((s) => ({
      id: s.id, estimateId: s.estimate_id, sortOrder: s.ord, name: s.name,
      totals: { vl: num(s.vl_amount), nc: num(s.nc_amount), m: num(s.m_amount), t: num(s.direct_cost), c: num(s.overhead_amount), lt: num(s.temp_site_amount), tt: num(s.unmeasured_amount), gt: num(s.indirect_cost), tl: num(s.taxable_income), g: num(s.before_tax), vat: num(s.vat_amount), gxd: num(s.after_tax), rounded: num(s.rounded_after_tax), rows: s.thkp_detail ?? null },
    }));
    const lines: Bundle['lines'] = (await q('SELECT * FROM cost.detail_estimate_line WHERE deleted_at IS NULL ORDER BY line_no')).filter((l) => estIds.has(l.estimate_id)).map((l) => ({
      id: l.id, estimateId: l.estimate_id, sectionId: l.section_id, lineNo: l.line_no, storey: l.storey_name ?? '', group: l.group_name ?? '', code: l.norm_code ?? '', name: l.work_name, unit: l.unit ?? '', origin: LINE_ORIGIN[l.source_code] ?? 'MANUAL', ruleCodes: arr(l.rule_codes),
      quantity: Number(l.qty_rule ?? l.quantity ?? 0), qtyAdjust: num(l.qty_adjust), adjustReason: l.adjust_reason ?? '', baseLineId: l.base_line_id, coef: num(l.coef), coefBasis: l.coef_basis ?? '', sourceNote: l.source_note ?? '',
      unitVl: num(l.unit_vl), unitNc: num(l.unit_nc), unitM: num(l.unit_m), amount: num(l.amount_total), priceSource: PRICE_SOURCE[l.price_source] ?? l.price_source ?? '',
    }));
    return { dossiers, revs, handover, drawings, regions, workTypes, books, prices, norms, rates, ruleSets, rules, targets, estimates, sections, lines, skipped };
  } finally {
    await c.end();
  }
}

export async function applyBundle(prisma: PrismaClient, b: Bundle, write: boolean) {
  const projects = new Set((await prisma.project.findMany({ select: { code: true } })).map((p) => p.code));
  const inProject = <T extends { projectCode: string }>(rows: T[]) => rows.filter((r) => projects.has(r.projectCode));
  const dossiers = inProject(b.dossiers); const dIds = new Set(dossiers.map((x) => x.id));
  const revs = b.revs.filter((r) => dIds.has(r.dossierId));
  const handover = inProject(b.handover); const drawings = inProject(b.drawings);
  const estimates = inProject(b.estimates); const eIds = new Set(estimates.map((e) => e.id));
  const sections = b.sections.filter((s) => eIds.has(s.estimateId)); const lines = b.lines.filter((l) => eIds.has(l.estimateId));

  type Finder = { findMany(a: { where: { id: { in: string[] } }; select: { id: true } }): Promise<{ id: string }[]> };
  const counts: Record<string, { add: number; update: number; skip: number }> = {};
  const tally = async (t: string, model: Finder, ids: string[], skip = 0) => {
    const have = new Set((await model.findMany({ where: { id: { in: ids } }, select: { id: true } })).map((r) => r.id));
    counts[t] = { add: ids.filter((i) => !have.has(i)).length, update: ids.filter((i) => have.has(i)).length, skip };
  };
  await tally('design_dossier', prisma.designDossier, dossiers.map((x) => x.id), b.dossiers.length - dossiers.length);
  await tally('design_rev', prisma.designRev, revs.map((x) => x.id));
  await tally('design_handover_item', prisma.designHandoverItem, handover.map((x) => x.id), b.handover.length - handover.length);
  await tally('drawing', prisma.drawing, drawings.map((x) => x.id), b.drawings.length - drawings.length);
  await tally('price_book', prisma.priceBook, b.books.map((x) => x.id));
  await tally('resource_price', prisma.resourcePrice, b.prices.map((x) => x.id));
  await tally('norm_item', prisma.normItem, b.norms.map((x) => x.id));
  counts.norm_consumption = { add: b.norms.reduce((s, n) => s + n.consumption.length, 0), update: 0, skip: 0 };
  await tally('cost_rate', prisma.costRate, b.rates.map((x) => x.id));
  counts.price_region = { add: b.regions.length, update: 0, skip: 0 };
  counts.work_type = { add: b.workTypes.length, update: 0, skip: 0 };
  await tally('mapping_rule_set', prisma.mappingRuleSet, b.ruleSets.map((x) => x.id));
  await tally('mapping_rule', prisma.mappingRule, b.rules.map((x) => x.id));
  await tally('mapping_rule_target', prisma.mappingRuleTarget, b.targets.map((x) => x.id));
  await tally('estimate', prisma.estimate, estimates.map((x) => x.id), b.estimates.length - estimates.length);
  await tally('estimate_section', prisma.estimateSection, sections.map((x) => x.id));
  await tally('estimate_line', prisma.estimateLine, lines.map((x) => x.id));
  if (!write) return counts;

  // Groups first: a dossier points at its group.
  for (const x of [...dossiers].sort((a, c) => Number(c.group) - Number(a.group))) { const { id, ...data } = x; await prisma.designDossier.upsert({ where: { id }, create: { id, sourceId: id, ...data }, update: data }); }
  for (const x of revs) { const { id, preparedOn, ...rest } = x; const data = { ...rest, preparedOn: D(preparedOn) }; await prisma.designRev.upsert({ where: { id }, create: { id, sourceId: id, ...data }, update: data }); }
  for (const x of handover) { const { id, itemOn, ...rest } = x; const data = { ...rest, itemOn: D(itemOn) }; await prisma.designHandoverItem.upsert({ where: { id }, create: { id, sourceId: id, ...data }, update: data }); }
  for (const x of drawings) { const { id, issuedOn, ...rest } = x; const data = { ...rest, issuedOn: D(issuedOn), origin: 'FILE' }; await prisma.drawing.upsert({ where: { id }, create: { id, sourceId: id, status: 'ISSUED', ...data }, update: data }); }

  for (const x of b.regions) await prisma.priceRegion.upsert({ where: { code: x.code }, create: x, update: { name: x.name } });
  for (const x of b.workTypes) await prisma.workType.upsert({ where: { code: x.code }, create: x, update: { name: x.name, sortOrder: x.sortOrder } });
  for (const x of b.books) { const { id, issuedOn, validFrom, validTo, previousId, ...rest } = x; const data = { ...rest, issuedOn: D(issuedOn), validFrom: D(validFrom), validTo: D(validTo) }; await prisma.priceBook.upsert({ where: { id }, create: { id, sourceId: id, ...data }, update: data }); }
  for (const x of b.books.filter((k) => k.previousId)) await prisma.priceBook.update({ where: { id: x.id }, data: { previousId: x.previousId } });
  for (const x of b.prices) { const { id, ...data } = x; await prisma.resourcePrice.upsert({ where: { id }, create: { id, ...data }, update: data }); }
  for (const x of b.norms) {
    const { id, consumption, ...data } = x;
    await prisma.normItem.upsert({ where: { id }, create: { id, ...data }, update: data });
    await prisma.normConsumption.deleteMany({ where: { normId: id } });
    await prisma.normConsumption.createMany({ data: consumption.map((c) => ({ ...c, normId: id })) });
  }
  for (const x of b.rates) { const { id, ...data } = x; await prisma.costRate.upsert({ where: { id }, create: { id, ...data }, update: data }); }
  for (const x of b.ruleSets) { const { id, validFrom, projectCode, ...rest } = x; const data = { ...rest, projectCode: projectCode && projects.has(projectCode) ? projectCode : null, validFrom: D(validFrom) }; await prisma.mappingRuleSet.upsert({ where: { id }, create: { id, sourceId: id, ...data }, update: data }); }
  for (const x of b.rules) { const { id, conditions, deduct, ...rest } = x; const data = { ...rest, conditions: conditions as never, deduct: deduct as never }; await prisma.mappingRule.upsert({ where: { id }, create: { id, sourceId: id, ...data }, update: data }); }
  for (const x of b.targets) { const { id, ...data } = x; await prisma.mappingRuleTarget.upsert({ where: { id }, create: { id, sourceId: id, ...data }, update: data }); }

  for (const x of estimates) { const { id, books, ...data } = x; const full = { ...data, books: books as never }; await prisma.estimate.upsert({ where: { id }, create: { id, sourceId: id, ...full }, update: full }); }
  for (const x of sections) { const { id, totals, ...data } = x; await prisma.estimateSection.upsert({ where: { id }, create: { id, sourceId: id, ...data, totals: totals as never }, update: { ...data, totals: totals as never } }); }
  for (const x of lines) { const { id, baseLineId, ...data } = x; await prisma.estimateLine.upsert({ where: { id }, create: { id, sourceId: id, ...data }, update: data }); }
  for (const x of lines.filter((l) => l.baseLineId)) await prisma.estimateLine.update({ where: { id: x.id }, data: { baseLineId: x.baseLineId } });
  // Their run stored only a count of missing prices; pricing it again here fills the list the missing-price card shows.
  const calc = new EstimatesController(prisma as unknown as PrismaService, { onApproved: () => undefined } as never);
  for (const e of estimates.filter((x) => x.status === 'DRAFT' || x.status === 'RETURNED')) counts[`tính lại ${e.code}`] = { ...(await calc.recalc(e.id)), add: 0, update: 1, skip: 0 } as never;
  return counts;
}

async function main() {
  const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split('=').slice(1).join('=');
  const write = process.argv.includes('--apply');
  const from = arg('from'); const out = arg('out');
  const b: Bundle = from ? JSON.parse(readFileSync(from, 'utf8')) : await readReference(refUrl());
  console.log(`Nguồn: ${from ?? 'khach_qlda_ref'}`);
  console.log(`Đọc được: ${b.dossiers.length} hồ sơ thiết kế, ${b.revs.length} Rev, ${b.handover.length} mục bàn giao, ${b.drawings.length} bản vẽ, ${b.books.length} bộ giá, ${b.prices.length} giá tài nguyên, ${b.norms.length} định mức (${b.norms.reduce((s, n) => s + n.consumption.length, 0)} hao phí), ${b.rates.length} hệ số, ${b.ruleSets.length} bộ quy tắc (${b.rules.length} quy tắc, ${b.targets.length} công tác đích), ${b.estimates.length} dự toán (${b.sections.length} hạng mục, ${b.lines.length} dòng)`);
  const why = new Map<string, number>();
  for (const s of b.skipped) why.set(`${s.table}: ${s.why}`, (why.get(`${s.table}: ${s.why}`) ?? 0) + 1);
  console.log(`Bỏ qua ${b.skipped.length} dòng${why.size ? ':' : ''}`);
  for (const [k, n] of why) console.log(`  ${k} — ${n}`);
  if (out) { writeFileSync(out, JSON.stringify(b)); console.log(`Đã ghi gói ${out}`); return; }
  const prisma = newPrisma();
  try {
    const counts = await applyBundle(prisma, b, write);
    console.log(write ? 'Đã ghi:' : 'Chạy thử (thêm --apply để ghi):');
    for (const [t, c] of Object.entries(counts)) console.log(`  ${t}: ${'status' in c ? JSON.stringify(c) : `thêm ${c.add}, cập nhật ${c.update}${c.skip ? `, bỏ qua ${c.skip} (dự án chưa có)` : ''}`}`);
  } finally {
    await prisma.$disconnect();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
