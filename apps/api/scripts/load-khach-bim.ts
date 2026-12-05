/**
 * Loads the Khối's BIM and DWG takeoff data from their app: `design.bim_model`, `bim_read`, `bim_storey`, `bim_element_type`,
 * `bim_element` (+ `bim_element_layout`, `bim_layout` grids), `bim_qty_summary`, `bim_quality_item`, `cost.element_match`,
 * `design.dwg_convention`, `dwg_takeoff`, `_sheet`, `_item`, `_calc`, `_work`, `_row`. No file bytes: a model keeps its file
 * name and hash, so uploading the same IFC to the Rev later links it.
 *
 *   npx tsx --env-file-if-exists=.env scripts/load-khach-bim.ts                 dry run from the reference DB
 *   npx tsx --env-file-if-exists=.env scripts/load-khach-bim.ts --apply
 *   npx tsx --env-file-if-exists=.env scripts/load-khach-bim.ts --out=x.json    bundle only
 *   npx tsx --env-file-if-exists=.env scripts/load-khach-bim.ts --from=x.json [--apply]
 *
 * Rows keep the customer's ids; a read's child rows are replaced as a whole, so a second run gives the same result.
 * Requesters and creators are people of their app and are left out. Run load-khach-design.ts first (Revs, estimates).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import pg from 'pg';
import { newPrisma } from '../src/db';
import type { PrismaClient } from '../src/generated/prisma/client';
import { refUrl } from './load-khach-legal';

const PROJECTS: Record<string, string> = { 'DA-DHP': '08', 'DA-CTS': '07', 'DA-TNS': '06' };
const READ_STATUS: Record<string, string> = { XONG: 'DONE', LOI: 'FAILED', DA_HUY: 'CANCELLED', CHO: 'FAILED', DANG_CHAY: 'FAILED' };
const QTY_SOURCE: Record<string, string> = { MO_HINH: 'MODEL', HINH_HOC: 'GEOM', DEM: 'COUNT', KHONG_CO: 'NONE' };
const RESULT: Record<string, string> = { DAT: 'PASS', KHONG_DAT: 'FAIL', KHONG_DU_DU_LIEU: 'NO_DATA' };
const MATCH: Record<string, string> = { DA_GHEP: 'MATCHED', CHO_GHEP: 'WAITING', XUNG_DOT: 'CONFLICT', LOAI_TRU: 'EXCLUDED', KHONG_CO_KL: 'NO_NUMBER' };
const TAKEOFF: Record<string, string> = { DANG_DOC: 'READING', CHO_XAC_NHAN: 'WAITING', DA_TINH: 'CALCULATED', LOI: 'FAILED', DA_HUY: 'CANCELLED', CAN_TINH_LAI: 'WAITING' };
const SHEET_KIND: Record<string, string> = { MAT_BANG: 'PLAN', MAT_CAT: 'SECTION', MAT_DUNG: 'ELEVATION', KHAC: 'OTHER' };
const SHEET_READ: Record<string, string> = { XONG: 'DONE', LOI: 'FAILED', CHO: 'QUEUED', DANG_DOC: 'RUNNING', BO_QUA: 'SKIPPED' };
const HEIGHT_SOURCE: Record<string, string> = { MAT_CAT: 'SECTION', NHAP_TAY: 'MANUAL', MAC_DINH: 'DEFAULT' };
const ITEM_KIND: Record<string, string> = { TUONG: 'WALL', TRAT: 'PLASTER', LAT: 'FLOOR', CUA: 'OPENING', BE_TONG: 'CONCRETE' };
const CATEGORY: Record<string, string> = { TRAT_TRONG: 'INSIDE', TRAT_NGOAI: 'OUTSIDE', TRAT_LOGIA: 'LOGGIA', TRAT_WC: 'WC', TRAT_HOP: 'SHAFT', CUA_DI: 'DOOR', CUA_SO: 'WINDOW', TUONG_XAY: 'MASONRY' };
const OPENING: Record<string, string> = { DI: 'DOOR', SO: 'WINDOW' };
const ROW_KIND: Record<string, string> = { TANG: 'STOREY', NHOM: 'GROUP', DONG: 'LINE', TRU: 'DEDUCT', GHI_CHU: 'NOTE' };
const METHOD: Record<string, string> = { TRUC_TIEP: 'DIRECT', QUY_TAC: 'RULES' };

type Row = Record<string, any>;
const num = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));
const arr = (v: unknown): string[] => (Array.isArray(v) ? v : typeof v === 'string' ? v.replace(/^\{|\}$/g, '').split(',').filter(Boolean) : []);
const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : v ? String(v) : null);
const sec = (...xs: unknown[]) => xs.reduce<number | null>((s, x) => (x == null ? s : Math.round(((s ?? 0) + Number(x)) * 10) / 10), null);

export interface Bundle {
  models: Row[]; reads: Row[]; storeys: Row[]; types: Row[]; elements: Row[]; summary: Row[]; quality: Row[]; matches: Row[]; estimateReads: { id: string; readId: string }[];
  conventions: Row[]; takeoffs: Row[]; sheets: Row[]; items: Row[]; calcs: Row[]; works: Row[]; rows: Row[];
}

export async function readReference(url: string): Promise<Bundle> {
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  const q = async (sql: string) => (await c.query(sql)).rows as Row[];
  try {
    const ours = new Map((await q('SELECT id, code FROM core.project')).filter((p) => PROJECTS[p.code]).map((p) => [p.id as string, PROJECTS[p.code]!]));
    const file = new Map((await q('SELECT id, sha256, original_name FROM doc.file')).map((f) => [f.id as string, f]));
    const models = (await q('SELECT * FROM design.bim_model WHERE deleted_at IS NULL ORDER BY code')).filter((m) => ours.has(m.project_id)).map((m) => {
      const f = file.get(m.ifc_file_id ?? m.source_file_id);
      return { id: m.id, projectCode: ours.get(m.project_id)!, code: m.code, name: m.name, disciplines: arr(m.disciplines), active: m.is_active, inactiveReason: m.inactive_reason ?? '', revId: m.version_root_id, fileName: f?.original_name ?? '', sha256: f?.sha256 ?? '', ifcSchema: m.ifc_schema ?? '', exporter: m.exporter ?? '', lengthUnit: m.length_unit ?? '', currentReadId: m.current_read_id };
    });
    const mIds = new Set(models.map((m) => m.id));
    const reads = (await q('SELECT * FROM design.bim_read WHERE deleted_at IS NULL ORDER BY model_id, seq_no')).filter((r) => mIds.has(r.model_id)).map((r) => ({
      id: r.id, modelId: r.model_id, seq: r.seq_no, code: r.code, status: READ_STATUS[r.status_code] ?? 'FAILED', stage: r.status_code === 'XONG' ? 'Xong' : '', percent: r.status_code === 'XONG' ? 100 : 0,
      toolVersion: r.tool_version ?? '', threads: r.threads, ramLimitMb: r.ram_limit_mb, timeLimitS: r.time_limit_min == null ? null : r.time_limit_min * 60,
      secOpen: num(r.sec_open), secRead: num(r.sec_read), secGeom: num(r.sec_geom), secWrite: num(r.sec_write), secQuality: num(r.sec_quality), peakRamMb: r.peak_ram_mb,
      ifcSchema: r.ifc_schema ?? '', mvd: r.mvd ?? '', exporter: r.exporter ?? '', lengthUnit: r.length_unit ?? '', unitScaleToM: num(r.unit_scale_to_m),
      nElements: r.n_elements, nWithQto: r.n_with_qto, nGeom: r.n_geom, nGeomFail: r.n_geom_fail, nGeomInvalid: r.n_geom_invalid, nClosed: r.n_closed, nAggregate: r.n_aggregate, nStoreys: r.n_storeys, nTypes: r.n_types,
      startedAt: iso(r.started_at), finishedAt: iso(r.finished_at), errorCode: r.error_code, errorMessage: r.error_message ?? (READ_STATUS[r.status_code] === 'FAILED' && r.status_code !== 'LOI' ? 'Lần đọc chưa xong trên app của Khối.' : null),
      purgedAt: iso(r.data_purged_at), note: r.note ?? '', grids: [] as unknown[], layoutStats: null as unknown,
    }));
    const rIds = new Set(reads.map((r) => r.id));
    const keep = (rows: Row[]) => rows.filter((x) => rIds.has(x.read_id));
    for (const l of keep(await q('SELECT * FROM design.bim_layout'))) {
      const r = reads.find((x) => x.id === l.read_id)!;
      r.grids = l.grids ?? [];
      r.layoutStats = { grids: l.n_grid_axes, wall_axes: l.n_wall_axes, openings: l.n_openings, openings_box: l.n_openings_box };
    }
    const layout = new Map(keep(await q('SELECT * FROM design.bim_element_layout')).map((l) => [`${l.read_id}:${l.step_id}`, l]));
    const storeys = keep(await q('SELECT * FROM design.bim_storey ORDER BY read_id, storey_no')).map((s) => ({ readId: s.read_id, no: s.storey_no, guid: s.global_id, name: s.name, elevation: num(s.elevation_m), elementCount: s.element_count }));
    const types = keep(await q('SELECT * FROM design.bim_element_type ORDER BY read_id, type_no')).map((t) => ({ readId: t.read_id, no: t.type_no, ifcClass: t.ifc_class, family: t.family ?? '', typeName: t.type_name ?? '', closed: t.is_closed, elementCount: t.element_count, hasVolumeCount: t.has_volume_count, storeyCount: t.storey_count }));
    const elements = keep(await q('SELECT * FROM design.bim_element ORDER BY read_id, step_id')).map((e) => {
      const l = layout.get(`${e.read_id}:${e.step_id}`);
      return {
        readId: e.read_id, stepId: e.step_id, globalId: e.global_id, typeNo: e.type_no, storeyNo: e.storey_no, name: e.name, revitId: e.revit_element_id, parentStepId: e.parent_step_id, nParts: e.n_parts, hasRep: e.has_rep,
        materials: e.materials, mainMaterial: e.main_material, mainThicknessMm: num(e.main_thickness_mm), nOpenings: e.n_openings, openingsArea: num(e.openings_area_m2), psets: e.psets, qto: e.qto,
        volume: num(e.volume_m3), surfaceArea: num(e.surface_area_m2), topArea: num(e.top_area_m2), bottomArea: num(e.bottom_area_m2), sideArea: num(e.side_area_m2), faceArea: num(e.face_area_m2), length: num(e.length_m),
        dx: num(e.dx), dy: num(e.dy), dz: num(e.dz), zmin: num(e.zmin), zmax: num(e.zmax), xmin: num(e.bbox_xmin), xmax: num(e.bbox_xmax), ymin: num(e.bbox_ymin), ymax: num(e.bbox_ymax),
        geomValid: e.geom_valid, outsideFrame: e.outside_frame, qtySource: QTY_SOURCE[e.qty_source] ?? 'NONE', closed: e.is_closed, geomError: e.geom_error,
        axis: (l?.axis ?? []).map(Number), openings: l?.openings ?? null,
      };
    });
    const typeOf = new Map(types.map((t) => [`${t.readId}:${t.no}`, t]));
    const storeyOf = new Map(storeys.map((s) => [`${s.readId}:${s.no}`, s.name]));
    const summary = keep(await q('SELECT * FROM design.bim_qty_summary ORDER BY read_id, row_no')).map((s) => {
      const t = typeOf.get(`${s.read_id}:${s.type_no}`);
      return {
        readId: s.read_id, rowNo: s.row_no, typeNo: s.type_no, storeyNo: s.storey_no < 0 ? null : s.storey_no, ifcClass: t?.ifcClass ?? '', family: t?.family ?? '', typeName: t?.typeName ?? '', storey: storeyOf.get(`${s.read_id}:${s.storey_no}`) ?? '', material: s.main_material ?? '',
        elements: s.element_count, volume: num(s.volume_m3), surfaceArea: num(s.surface_area_m2), topArea: num(s.top_area_m2), faceArea: num(s.face_area_m2), bottomArea: num(s.bottom_area_m2), sideArea: num(s.side_area_m2), length: num(s.length_m),
        nModel: s.n_mo_hinh ?? 0, nGeom: s.n_hinh_hoc ?? 0, nCount: s.n_dem ?? 0, nNone: s.n_khong_co ?? 0,
      };
    });
    const quality = keep(await q('SELECT * FROM design.bim_quality_item')).map((i) => ({
      readId: i.read_id, code: i.check_code, result: RESULT[i.result_code] ?? 'NO_DATA', info: i.is_info, severity: i.severity_code ?? '', numerator: num(i.numerator), denominator: num(i.denominator), pct: num(i.ratio_pct),
      description: i.description ?? '', recommendation: i.recommendation ?? '', exampleTotal: i.example_total ?? 0,
      examples: (i.examples ?? []).map((e: Row) => ({ stepId: e.step_id, globalId: e.global_id, revitId: e.revit_element_id ?? null, name: e.name ?? null, ifcClass: e.ifc_class, storey: e.storey ?? null })),
    }));
    const estimateReads = (await q('SELECT id, bim_read_id FROM cost.detail_estimate WHERE bim_read_id IS NOT NULL')).filter((e) => rIds.has(e.bim_read_id)).map((e) => ({ id: e.id as string, readId: e.bim_read_id as string }));
    const eIds = new Set(estimateReads.map((e) => e.id));
    const matches = (await q('SELECT * FROM cost.element_match ORDER BY id')).filter((m) => eIds.has(m.estimate_id) && rIds.has(m.read_id)).map((m) => ({
      estimateId: m.estimate_id, readId: m.read_id, stepId: m.step_id, globalId: m.global_id, status: MATCH[m.status_code] ?? m.status_code, ruleId: m.rule_id, rawValue: num(m.raw_value), skippedRules: arr(m.skipped_rule_codes),
    }));

    const conventions = (await q('SELECT * FROM design.dwg_convention WHERE deleted_at IS NULL')).map((v) => ({ id: v.id, code: v.code, version: v.version_no, name: v.name, isDefault: v.is_default, config: v.config, description: v.description ?? '', source: v.source ?? '', validFrom: v.valid_from ? String(iso(v.valid_from)).slice(0, 10) : null }));
    const takeoffs = (await q('SELECT * FROM design.dwg_takeoff WHERE deleted_at IS NULL')).filter((t) => ours.has(t.project_id)).map((t) => ({
      id: t.id, projectCode: ours.get(t.project_id)!, code: t.code, name: t.name, revId: t.version_root_id, discipline: t.discipline_code ?? '', conventionCode: t.convention_code ?? '', conventionVersion: t.convention_version, convention: t.convention_config ?? {},
      status: TAKEOFF[t.status_code] ?? 'FAILED', progressText: t.progress_text ?? '', nSheets: t.n_sheets ?? 0, nSheetsRead: t.n_sheets_read ?? 0, secRead: sec(t.sec_convert, t.sec_read), peakRamMb: t.peak_ram_mb, toolVersion: t.tool_version ?? '',
      errorCode: t.error_code, errorMessage: t.error_message, needsRecalc: t.needs_recalc ?? false, readStartedAt: iso(t.read_started_at), readFinishedAt: iso(t.read_finished_at),
    }));
    const tIds = new Set(takeoffs.map((t) => t.id));
    const sheets = (await q('SELECT * FROM design.dwg_takeoff_sheet ORDER BY takeoff_id, sheet_no')).filter((s) => tIds.has(s.takeoff_id)).map((s) => ({
      id: s.id, takeoffId: s.takeoff_id, sheetNo: s.sheet_no, fileName: s.file_name ?? '', fileSha256: s.file_sha256 ?? '', kind: SHEET_KIND[s.sheet_kind] ?? 'OTHER', readStatus: SHEET_READ[s.read_status] ?? s.read_status ?? '', readMessage: s.read_message ?? '', viewLevel: s.view_level ?? '',
      proposed: { storeyName: s.proposed_storey_name, storeyCount: s.proposed_storey_count, heightM: num(s.proposed_height_m), heightSource: s.proposed_height_source, slabDeductM: num(s.proposed_slab_deduct_m) },
      included: s.is_included, storeyName: s.storey_name ?? '', storeyCount: s.storey_count, storeyHeightM: num(s.storey_height_m), slabDeductM: num(s.slab_deduct_m), heightSource: HEIGHT_SOURCE[s.height_source] ?? s.height_source ?? '', units: s.units ?? '',
      counts: { entities: s.n_entities, hatch: s.n_hatch, walls: s.n_walls, plaster: s.n_plaster, floors: s.n_floors, openings: s.n_openings, unknownHatch: s.n_unknown_hatch }, unknownHatch: s.unknown_hatch ?? [], grids: s.grids ?? [], levels: s.levels ?? [],
    }));
    const items = (await q('SELECT * FROM design.dwg_takeoff_item ORDER BY takeoff_id, sheet_no, item_no')).filter((i) => tIds.has(i.takeoff_id)).map((i) => ({
      takeoffId: i.takeoff_id, sheetNo: i.sheet_no, itemNo: i.item_no, kind: ITEM_KIND[i.kind_code] ?? 'UNKNOWN', category: CATEGORY[i.category] ?? i.category ?? '', thicknessMm: num(i.thickness_mm), lengthM: num(i.length_m), areaM2: num(i.area_m2),
      box: [i.box_xmin, i.box_ymin, i.box_xmax, i.box_ymax].every((x) => x != null) ? [i.box_xmin, i.box_ymin, i.box_xmax, i.box_ymax].map(Number) : [], dir: i.dir ?? '', splitHow: i.split_how ?? '', exterior: i.is_exterior,
      finishName: i.finish_name ?? '', family: i.family ?? '', typeName: i.type_name ?? '', blockRef: i.block_ref ?? '', widthM: num(i.width_m), heightM: num(i.height_m), sillM: num(i.sill_m), openingKind: OPENING[i.opening_kind] ?? i.opening_kind ?? '', wallTMm: num(i.wall_t_mm), x: num(i.x), y: num(i.y),
    }));
    const calcs = (await q('SELECT * FROM design.dwg_takeoff_calc')).filter((x) => tIds.has(x.takeoff_id)).map((x) => ({ id: x.id, takeoffId: x.takeoff_id, calcNo: x.calc_no, current: x.is_current, method: METHOD[x.method_code] ?? x.method_code ?? '', assumptions: x.assumptions ?? [], unmapped: x.unmapped ?? [], nWorks: x.n_works ?? 0, nRows: x.n_rows ?? 0, nItems: x.n_items ?? 0, seconds: num(x.sec_calc), toolVersion: x.tool_version ?? '' }));
    const cIds = new Set(calcs.map((x) => x.id));
    const works = (await q('SELECT * FROM design.dwg_takeoff_work ORDER BY calc_id, work_no')).filter((w) => cIds.has(w.calc_id)).map((w) => ({ calcId: w.calc_id, workNo: w.work_no, workKey: w.work_key ?? '', sourceCode: w.source_code ?? '', sectionName: w.section_name ?? '', lineKey: w.line_key ?? '', workCode: w.work_code ?? '', workName: w.work_name, unit: w.unit ?? '', quantity: Number(w.quantity), byStorey: w.by_storey ?? {}, nItems: w.n_items ?? 0, note: w.note ?? '' }));
    const rows = (await q('SELECT * FROM design.dwg_takeoff_row ORDER BY calc_id, work_no, row_no')).filter((r) => cIds.has(r.calc_id)).map((r) => ({ calcId: r.calc_id, workNo: r.work_no, rowNo: r.row_no, kind: ROW_KIND[r.kind_code] ?? r.kind_code ?? '', text: r.text, value: Number(r.value ?? 0), nItems: r.n_items ?? 0, itemRefs: arr(r.item_refs), blockRefs: arr(r.block_refs) }));
    return { models, reads, storeys, types, elements, summary, quality, matches, estimateReads, conventions, takeoffs, sheets, items, calcs, works, rows };
  } finally {
    await c.end();
  }
}

const day = (v: string | null) => (v ? new Date(`${v.slice(0, 10)}T00:00:00Z`) : null);
const at = (v: string | null) => (v ? new Date(v) : null);

export async function applyBundle(prisma: PrismaClient, b: Bundle, write: boolean) {
  const projects = new Set((await prisma.project.findMany({ select: { code: true } })).map((p) => p.code));
  const revs = new Set((await prisma.designRev.findMany({ select: { id: true } })).map((r) => r.id));
  const models = b.models.filter((m) => projects.has(m.projectCode));
  const mIds = new Set(models.map((m) => m.id));
  const reads = b.reads.filter((r) => mIds.has(r.modelId));
  const rIds = new Set(reads.map((r) => r.id));
  const ours = <T extends Row>(rows: T[]) => rows.filter((x) => rIds.has(x.readId));
  const estimates = new Set((await prisma.estimate.findMany({ where: { id: { in: b.estimateReads.map((e) => e.id) } }, select: { id: true } })).map((e) => e.id));
  const matches = b.matches.filter((m) => estimates.has(m.estimateId) && rIds.has(m.readId));
  const takeoffs = b.takeoffs.filter((t) => projects.has(t.projectCode));
  const tIds = new Set(takeoffs.map((t) => t.id));
  const calcs = b.calcs.filter((c) => tIds.has(c.takeoffId));
  const cIds = new Set(calcs.map((c) => c.id));
  const counts: Record<string, { add: number; update: number; skip: number }> = {};
  const have = async (t: string, ids: string[], find: (ids: string[]) => Promise<{ id: string }[]>, total: number) => {
    const h = new Set((await find(ids)).map((r) => r.id));
    counts[t] = { add: ids.filter((i) => !h.has(i)).length, update: ids.filter((i) => h.has(i)).length, skip: total - ids.length };
  };
  await have('bim_model', models.map((m) => m.id), (ids) => prisma.bimModel.findMany({ where: { id: { in: ids } }, select: { id: true } }), b.models.length);
  await have('bim_read', reads.map((r) => r.id), (ids) => prisma.bimRead.findMany({ where: { id: { in: ids } }, select: { id: true } }), b.reads.length);
  for (const [t, rows] of [['bim_storey', b.storeys], ['bim_element_type', b.types], ['bim_element', b.elements], ['bim_qty_summary', b.summary], ['bim_quality_item', b.quality]] as const) counts[t] = { add: ours(rows).length, update: 0, skip: rows.length - ours(rows).length };
  counts.element_match = { add: matches.length, update: 0, skip: b.matches.length - matches.length };
  await have('dwg_takeoff', takeoffs.map((t) => t.id), (ids) => prisma.dwgTakeoff.findMany({ where: { id: { in: ids } }, select: { id: true } }), b.takeoffs.length);
  counts.dwg_takeoff_sheet = { add: b.sheets.filter((s) => tIds.has(s.takeoffId)).length, update: 0, skip: 0 };
  counts.dwg_takeoff_item = { add: b.items.filter((s) => tIds.has(s.takeoffId)).length, update: 0, skip: 0 };
  counts.dwg_takeoff_work = { add: b.works.filter((s) => cIds.has(s.calcId)).length, update: 0, skip: 0 };
  counts.dwg_takeoff_row = { add: b.rows.filter((s) => cIds.has(s.calcId)).length, update: 0, skip: 0 };
  if (!write) return counts;

  for (const v of b.conventions) {
    const data = { name: v.name, isDefault: v.isDefault, config: v.config, description: v.description, source: v.source, validFrom: day(v.validFrom), sourceId: v.id };
    await prisma.dwgConvention.upsert({ where: { code_version: { code: v.code, version: v.version } }, create: { code: v.code, version: v.version, ...data }, update: data });
  }
  for (const m of models) {
    const { id, currentReadId, revId, ...rest } = m;
    const data = { ...rest, revId: revs.has(revId) ? revId : null };
    await prisma.bimModel.upsert({ where: { id }, create: { id, sourceId: id, ...data }, update: data } as never);
  }
  for (const r of reads) {
    const { id, startedAt, finishedAt, purgedAt, ...rest } = r;
    const data = { ...rest, startedAt: at(startedAt), finishedAt: at(finishedAt), purgedAt: at(purgedAt), layoutStats: rest.layoutStats ?? undefined };
    await prisma.$transaction(async (tx) => {
      await tx.bimRead.upsert({ where: { id }, create: { id, sourceId: id, ...data }, update: data } as never);
      // Children replaced whole: the cascade from an element-less read is cheap, and a rerun cannot double rows.
      await tx.bimStorey.deleteMany({ where: { readId: id } });
      await tx.bimElementType.deleteMany({ where: { readId: id } });
      await tx.bimElement.deleteMany({ where: { readId: id } });
      await tx.bimQtySummary.deleteMany({ where: { readId: id } });
      await tx.bimQualityItem.deleteMany({ where: { readId: id } });
      const mine = <T extends Row>(rows: T[]) => rows.filter((x) => x.readId === id);
      await tx.bimStorey.createMany({ data: mine(b.storeys) as never });
      await tx.bimElementType.createMany({ data: mine(b.types) as never });
      const els = mine(b.elements);
      for (let i = 0; i < els.length; i += 2000) await tx.bimElement.createMany({ data: els.slice(i, i + 2000).map((e) => ({ ...e, qto: e.qto ?? undefined, openings: e.openings ?? undefined })) as never });
      await tx.bimQtySummary.createMany({ data: mine(b.summary) as never });
      await tx.bimQualityItem.createMany({ data: mine(b.quality) as never });
    }, { timeout: 10 * 60_000 });
  }
  for (const m of models) await prisma.bimModel.update({ where: { id: m.id }, data: { currentReadId: rIds.has(m.currentReadId) ? m.currentReadId : null } });
  for (const e of b.estimateReads.filter((x) => estimates.has(x.id) && rIds.has(x.readId))) {
    await prisma.estimate.update({ where: { id: e.id }, data: { readId: e.readId } });
    await prisma.elementMatch.deleteMany({ where: { estimateId: e.id } });
    const mine = matches.filter((x) => x.estimateId === e.id);
    for (let i = 0; i < mine.length; i += 5000) await prisma.elementMatch.createMany({ data: mine.slice(i, i + 5000) as never });
  }
  for (const t of takeoffs) {
    const { id, readStartedAt, readFinishedAt, revId, ...rest } = t;
    const data = { ...rest, revId: revs.has(revId) ? revId : null, readStartedAt: at(readStartedAt), readFinishedAt: at(readFinishedAt) };
    await prisma.$transaction(async (tx) => {
      await tx.dwgTakeoff.upsert({ where: { id }, create: { id, sourceId: id, ...data }, update: data } as never);
      await tx.dwgTakeoffSheet.deleteMany({ where: { takeoffId: id } });
      await tx.dwgTakeoffItem.deleteMany({ where: { takeoffId: id } });
      await tx.dwgTakeoffCalc.deleteMany({ where: { takeoffId: id } });
      await tx.dwgTakeoffSheet.createMany({ data: b.sheets.filter((s) => s.takeoffId === id) as never });
      const its = b.items.filter((s) => s.takeoffId === id);
      for (let i = 0; i < its.length; i += 2000) await tx.dwgTakeoffItem.createMany({ data: its.slice(i, i + 2000) as never });
      for (const c of calcs.filter((x) => x.takeoffId === id)) {
        await tx.dwgTakeoffCalc.create({ data: { ...c, sourceId: c.id } as never });
        await tx.dwgTakeoffWork.createMany({ data: b.works.filter((w) => w.calcId === c.id) as never });
        await tx.dwgTakeoffRow.createMany({ data: b.rows.filter((w) => w.calcId === c.id) as never });
      }
    }, { timeout: 5 * 60_000 });
  }
  return counts;
}

async function main() {
  const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split('=').slice(1).join('=');
  const write = process.argv.includes('--apply');
  const from = arg('from'); const out = arg('out');
  const b: Bundle = from ? JSON.parse(readFileSync(from, 'utf8')) : await readReference(refUrl());
  console.log(`Nguồn: ${from ?? 'khach_qlda_ref'}`);
  console.log(`Đọc được: ${b.models.length} mô hình, ${b.reads.length} lần đọc, ${b.storeys.length} tầng, ${b.types.length} loại, ${b.elements.length} cấu kiện, ${b.summary.length} dòng tổng hợp, ${b.quality.length} mục chất lượng, ${b.matches.length} trạng thái ghép, ${b.takeoffs.length} lần bóc DWG (${b.sheets.length} bản vẽ, ${b.items.length} đối tượng, ${b.works.length} công tác, ${b.rows.length} dòng diễn giải)`);
  if (out) { writeFileSync(out, JSON.stringify(b)); console.log(`Đã ghi gói ${out}`); return; }
  const prisma = newPrisma();
  try {
    const counts = await applyBundle(prisma, b, write);
    console.log(write ? 'Đã ghi:' : 'Chạy thử (thêm --apply để ghi):');
    for (const [t, c] of Object.entries(counts)) console.log(`  ${t}: thêm ${c.add}, cập nhật ${c.update}${c.skip ? `, bỏ qua ${c.skip} (dự án hoặc dự toán chưa có)` : ''}`);
  } finally {
    await prisma.$disconnect();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
