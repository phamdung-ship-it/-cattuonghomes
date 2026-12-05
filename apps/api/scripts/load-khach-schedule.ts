/**
 * Loads the Khối's milestone layer, work breakdown, parameters and alerts from their app (`md.milestone*`, `md.parameter`,
 * `md.alert_rule*`, `sched.wbs_*`, `sched.project_milestone`, `sched.progress_*`, `wf.alert`).
 *
 *   npx tsx --env-file-if-exists=.env scripts/load-khach-schedule.ts                 dry run from the reference DB
 *   npx tsx --env-file-if-exists=.env scripts/load-khach-schedule.ts --apply
 *   npx tsx --env-file-if-exists=.env scripts/load-khach-schedule.ts --out=x.json    bundle only
 *   npx tsx --env-file-if-exists=.env scripts/load-khach-schedule.ts --from=x.json [--apply]
 *
 * Rows keep the customer's ids so a second run updates. People are left out: owners, requesters, assignees and the
 * creators of updates (their accounts are not ours); a row whose text names a person is skipped and listed.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import pg from 'pg';
import { searchText } from '@home/server-kit';
import { newPrisma } from '../src/db';
import type { AlertLevel, AlertStatus, MilestoneStatus, PrismaClient } from '../src/generated/prisma/client';
import { NAMES_PERSON, refUrl } from './load-khach-legal';

const PROJECTS: Record<string, string> = { 'DA-DHP': '08', 'DA-CTS': '07', 'DA-TNS': '06' };
const STATUS: Record<string, MilestoneStatus> = { 'TTMOC-CHUABD': 'NOT_STARTED', 'TTMOC-DANGLAM': 'IN_PROGRESS', 'TTMOC-CHOCQ': 'FILED', 'TTMOC-HOANTHANH': 'DONE', 'TTMOC-TAMDUNG': 'PAUSED', 'TTMOC-KHONGAD': 'NOT_APPLICABLE' };
const LEVEL: Record<string, AlertLevel> = { DO: 'RED', VANG: 'YELLOW', THONG_TIN: 'INFO' };
const ALERT_STATUS: Record<string, AlertStatus> = { MOI: 'NEW', DA_NHAN: 'ACKNOWLEDGED', DANG_XU_LY: 'WORKING', DA_XU_LY: 'RESOLVED', BO_QUA: 'IGNORED', TU_DONG: 'AUTO_CLOSED' };
const KIND: Record<string, string> = { DINH_KY: 'WEEKLY', DOT_XUAT: 'ADHOC', KHOI_TAO: 'INITIAL' };
/** Our master plan's construction milestones that stand for a library milestone on ĐHP; their dates seed the Concept. */
const PLAN_LINKS: Record<string, string> = { 'MOC-08': 'M1', 'MOC-23': 'M4', 'MOC-27': 'M11', 'MOC-28': 'M17' };

type Day = string | null;
const d = (v: Date | string | null | undefined): Day => (v ? (v instanceof Date ? new Date(Date.UTC(v.getFullYear(), v.getMonth(), v.getDate())).toISOString().slice(0, 10) : String(v).slice(0, 10)) : null);
const ts = (v: Date | string | null | undefined) => (v ? new Date(v).toISOString() : null);
const D = (v: Day) => (v ? new Date(`${v}T00:00:00Z`) : null);
/** «CQT-G2» → «G2 – Quyết định đầu tư…»; the legal-gate set reads «Cổng pháp lý: PCCC». */
const gateLabel = (code: string, name: string) => (code.startsWith('CPL-') ? `Cổng pháp lý: ${name}` : name);

export interface Bundle {
  defs: { code: string; name: string; shortName: string; phase: string; critical: boolean; criticalOrder: number | null; proof: string; procedure: string; agency: string; prerequisite: string; gate: string; condition: string; prerequisites: string[]; components: string[]; gates: string[]; docTypes: string[]; deadlineParams: string[]; allowBatches: boolean; perItem: boolean; composite: boolean; sortOrder: number }[];
  constraints: { code: string; name: string; source: string; target: string; kind: string; startBasis: string; params: string[]; condition: string; perBatch: boolean; brRefs: string }[];
  parameters: { code: string; name: string; module: string; valueType: string; value: string; unit: string; durationUnit: string | null; comparator: string; basis: string; brRefs: string; internal: boolean; validFrom: Day; validTo: Day; note: string }[];
  rules: { code: string; name: string; module: string; level: AlertLevel; watched: string; condition: string; schedule: string; enabled: boolean; message: string; params: string[] }[];
  template: { template: string; version: number; code: string; name: string; level: number; parentCode: string | null; phase: string | null; sortOrder: number; milestones: string[]; tasks: string[] }[];
  wbs: { id: string; projectCode: string; code: string; name: string; template: string | null; version: number; status: 'APPROVED' | 'DRAFT' | 'REPLACED'; changeReason: string; createdAt: string }[];
  nodes: { id: string; versionId: string; code: string; name: string; level: number; parentCode: string | null; phase: string | null; description: string; tasks: string[]; sortOrder: number }[];
  milestones: { id: string; projectCode: string; code: string; defCode: string; batch: number; displayName: string; wbsCode: string | null; applicable: boolean; notApplicableReason: string; commitmentOn: Day; deadlineParam: string | null; status: MilestoneStatus; forecastOn: Day; actualStartOn: Day; actualOn: Day; noForecastReason: string; proofId: string | null; reliability: string; lastUpdateAt: string | null; sortOrder: number; planCode: string | null }[];
  updates: { id: string; projectCode: string; code: string; kind: string; week: string | null; dataOn: string; note: string; status: 'APPROVED' | 'DRAFT' | 'PENDING' | 'RETURNED' | 'CANCELLED'; appliedAt: string | null; createdAt: string }[];
  lines: { id: string; updateId: string; milestoneId: string; unchanged: boolean; status: MilestoneStatus | null; forecastOn: Day; noForecastReason: string; actualStartOn: Day; actualOn: Day; proofId: string | null; reason: string; issues: string; reliability: string }[];
  alerts: { id: string; code: string; ruleCode: string; level: AlertLevel; projectCode: string; objectKind: string; objectId: string | null; dedupeKey: string; periodKey: string; content: string; compareValue: string; dueOn: Day; status: AlertStatus; note: string; raisedAt: string; closedAt: string | null }[];
  skipped: { table: string; id: string; why: string }[];
}

export async function readReference(url: string): Promise<Bundle> {
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  const q = async <T = Record<string, any>>(sql: string) => (await c.query(sql)).rows as T[];
  try {
    const skipped: Bundle['skipped'] = [];
    const ours = new Map((await q<{ id: string; code: string }>('SELECT id, code FROM core.project')).filter((p) => PROJECTS[p.code]).map((p) => [p.id, PROJECTS[p.code]!]));
    const pairs = async (sql: string) => { const m = new Map<string, string[]>(); for (const r of await q<{ k: string; v: string }>(sql)) m.set(r.k, [...(m.get(r.k) ?? []), r.v]); return m; };
    const pre = await pairs('SELECT x.milestone_id AS k, m.code AS v FROM md.milestone_prerequisite x JOIN md.milestone m ON m.id = x.prerequisite_id WHERE x.deleted_at IS NULL ORDER BY m.code');
    const comp = await pairs('SELECT x.milestone_id AS k, m.code AS v FROM md.milestone_component x JOIN md.milestone m ON m.id = x.component_id WHERE x.deleted_at IS NULL ORDER BY m.code');
    const gates = await pairs(`SELECT x.milestone_id AS k, ci.code || '|' || ci.name AS v FROM md.milestone_gate x JOIN md.code_item ci ON ci.id = x.gate_item_id WHERE x.deleted_at IS NULL ORDER BY ci.code`);
    const docs = await pairs('SELECT x.milestone_id AS k, t.code AS v FROM md.milestone_doc_type x JOIN md.document_type t ON t.id = x.doc_type_id WHERE x.deleted_at IS NULL ORDER BY t.code');
    const defRows = await q(`SELECT m.*, ph.code AS ph FROM md.milestone m JOIN md.phase ph ON ph.id = m.phase_id WHERE m.is_effective AND m.deleted_at IS NULL ORDER BY m.display_order, m.code`);
    const defs: Bundle['defs'] = defRows.map((m, i) => ({
      code: m.code, name: m.name, shortName: m.short_name ?? '', phase: m.ph, critical: m.is_critical, criticalOrder: m.critical_order, proof: m.proof_text ?? '', procedure: m.procedure_text ?? '', agency: m.agency_text ?? '',
      prerequisite: m.prerequisite_text ?? '', gate: m.gate_text ?? '', condition: m.condition_text ?? '', prerequisites: pre.get(m.id) ?? [], components: comp.get(m.id) ?? [],
      gates: (gates.get(m.id) ?? []).map((g) => { const [code, name] = g.split('|') as [string, string]; return gateLabel(code, name); }), docTypes: docs.get(m.id) ?? [], deadlineParams: m.deadline_param_codes ?? [],
      allowBatches: m.allow_batches, perItem: m.per_project_item, composite: m.is_auto_composite, sortOrder: m.display_order ?? i + 1,
    }));
    const defCode = new Map(defRows.map((m) => [m.id as string, m.code as string]));
    const constraints: Bundle['constraints'] = (await q(`SELECT c.*, s.code AS sc, t.code AS tc FROM md.milestone_constraint c JOIN md.milestone s ON s.id = c.source_milestone_id JOIN md.milestone t ON t.id = c.target_milestone_id WHERE c.is_effective AND c.deleted_at IS NULL`))
      .map((k) => ({ code: k.code, name: k.name, source: k.sc, target: k.tc, kind: k.constraint_kind, startBasis: k.start_basis_text ?? '', params: k.param_codes ?? [], condition: k.condition_text ?? '', perBatch: k.per_batch, brRefs: k.br_refs ?? '' }));
    const parameters: Bundle['parameters'] = (await q(`SELECT * FROM md.parameter WHERE is_effective AND deleted_at IS NULL AND scope_project_id IS NULL ORDER BY code, valid_from DESC NULLS LAST`))
      .filter((p, i, all) => all.findIndex((x) => x.code === p.code) === i)
      .map((p) => ({ code: p.code, name: p.name, module: p.module ?? '', valueType: p.value_type ?? 'CHUOI', value: p.value ?? '', unit: p.unit ?? '', durationUnit: p.duration_unit, comparator: p.comparator ?? '', basis: p.basis_text ?? '', brRefs: (p.br_refs ?? []).join?.(', ') ?? String(p.br_refs ?? ''), internal: !!p.is_internal_rule, validFrom: d(p.valid_from), validTo: d(p.valid_to), note: p.value_note ?? '' }));
    const ruleParams = await pairs('SELECT rule_id AS k, parameter_code AS v FROM md.alert_rule_param WHERE deleted_at IS NULL');
    const rules: Bundle['rules'] = (await q(`SELECT * FROM md.alert_rule WHERE is_effective AND deleted_at IS NULL ORDER BY code`))
      .map((r) => ({ code: r.code, name: r.name, module: r.module ?? '', level: LEVEL[r.default_level] ?? 'YELLOW', watched: r.watched_entity ?? '', condition: r.condition_text ?? '', schedule: r.schedule ?? '', enabled: r.is_enabled, message: r.message_template ?? '', params: ruleParams.get(r.id) ?? [] }));
    if (!rules.some((r) => r.code === 'NV-THU-CONG')) rules.push({ code: 'NV-THU-CONG', name: 'Nhắc việc', module: 'CM', level: 'INFO', watched: '', condition: '', schedule: 'THU_CONG', enabled: true, message: '', params: [] });
    const tasks = await pairs('SELECT x.template_node_id AS k, t.code AS v FROM sched.wbs_template_node_task x JOIN md.task t ON t.id = x.task_id WHERE x.deleted_at IS NULL ORDER BY t.code');
    const tms = await pairs('SELECT x.template_node_id AS k, m.code AS v FROM sched.wbs_template_node_milestone x JOIN md.milestone m ON m.id = x.milestone_id WHERE x.deleted_at IS NULL ORDER BY m.code');
    const phase = new Map((await q<{ id: string; code: string }>('SELECT id, code FROM md.phase')).map((p) => [p.id, p.code]));
    const template: Bundle['template'] = (await q('SELECT * FROM sched.wbs_template_node WHERE deleted_at IS NULL ORDER BY ord'))
      .map((n) => ({ template: n.template_code, version: Number(String(n.template_version ?? '1').replace(/\D/g, '')) || 1, code: n.node_code, name: n.name, level: n.node_level, parentCode: n.parent_code, phase: n.phase_id ? phase.get(n.phase_id) ?? null : null, sortOrder: n.ord ?? 0, milestones: tms.get(n.id) ?? [], tasks: tasks.get(n.id) ?? [] }));
    const wbsRows = await q('SELECT * FROM sched.wbs_version WHERE deleted_at IS NULL');
    const wbs: Bundle['wbs'] = wbsRows.filter((w) => ours.has(w.project_id)).map((w) => ({ id: w.id, projectCode: ours.get(w.project_id)!, code: w.wbs_code, name: w.name, template: w.template_code, version: w.version_no ?? 1, status: w.approval_status === 'DA_DUYET' && w.is_effective ? 'APPROVED' : w.approval_status === 'THAY_THE' ? 'REPLACED' : 'DRAFT', changeReason: w.change_reason ?? '', createdAt: ts(w.created_at)! }));
    const wbsIds = new Set(wbs.map((w) => w.id));
    const nodeTasks = await pairs('SELECT x.wbs_node_id AS k, t.code AS v FROM sched.wbs_node_task x JOIN md.task t ON t.id = x.task_id WHERE x.deleted_at IS NULL ORDER BY t.code');
    const nodes: Bundle['nodes'] = (await q('SELECT * FROM sched.wbs_node WHERE deleted_at IS NULL ORDER BY ord')).filter((n) => wbsIds.has(n.wbs_version_id))
      .map((n) => ({ id: n.id, versionId: n.wbs_version_id, code: n.wbs_code, name: n.name, level: n.node_level, parentCode: n.parent_code, phase: n.phase_id ? phase.get(n.phase_id) ?? null : null, description: n.description ?? '', tasks: nodeTasks.get(n.id) ?? [], sortOrder: n.ord ?? 0 }));

    const statusCode = new Map((await q<{ id: string; code: string }>(`SELECT id, code FROM md.code_item WHERE code LIKE 'TTMOC-%'`)).map((r) => [r.id, r.code]));
    const upRows = await q('SELECT * FROM sched.progress_update WHERE deleted_at IS NULL ORDER BY created_at');
    const updates: Bundle['updates'] = upRows.filter((u) => ours.has(u.project_id)).map((u) => ({ id: u.id, projectCode: ours.get(u.project_id)!, code: u.update_code, kind: KIND[u.update_kind] ?? 'ADHOC', week: u.period_week, dataOn: d(u.data_date)!, note: u.note ?? '', status: u.approval_status === 'DA_DUYET' ? 'APPROVED' : u.approval_status === 'TRA_LAI' ? 'RETURNED' : u.approval_status === 'HUY' ? 'CANCELLED' : u.approval_status === 'CHO_KT' ? 'PENDING' : 'DRAFT', appliedAt: ts(u.applied_at), createdAt: ts(u.created_at)! }));
    const upIds = new Set(updates.map((u) => u.id));
    const applied = new Map(updates.map((u) => [u.id, u]));
    const lineRows = await q('SELECT * FROM sched.progress_line WHERE deleted_at IS NULL');
    const lines: Bundle['lines'] = [];
    for (const l of lineRows) {
      if (!upIds.has(l.update_id)) { skipped.push({ table: 'progress_line', id: l.id, why: 'lần cập nhật không được nạp' }); continue; }
      if (NAMES_PERSON.test(`${l.issues_text ?? ''} ${l.forecast_change_reason ?? ''}`)) { skipped.push({ table: 'progress_line', id: l.id, why: 'có tên người' }); continue; }
      lines.push({ id: l.id, updateId: l.update_id, milestoneId: l.project_milestone_id, unchanged: l.confirm_unchanged, status: l.new_status_item_id ? STATUS[statusCode.get(l.new_status_item_id) ?? ''] ?? null : null, forecastOn: d(l.forecast_date), noForecastReason: l.no_forecast_reason ?? '', actualStartOn: d(l.actual_start_date), actualOn: d(l.actual_date), proofId: l.main_proof_document_id, reason: [l.forecast_change_reason, l.actual_date_diff_reason, l.reopen_reason].filter(Boolean).join(' · '), issues: l.issues_text ?? '', reliability: l.reliability_code ?? 'NHAP_TRUC_TIEP' });
    }
    const latest = new Map<string, Bundle['lines'][number]>();
    for (const l of [...lines].sort((a, b) => (applied.get(a.updateId)!.appliedAt ?? '').localeCompare(applied.get(b.updateId)!.appliedAt ?? ''))) if (applied.get(l.updateId)!.status === 'APPROVED') latest.set(l.milestoneId, l);
    const msRows = await q(`SELECT pm.*, wm.display_name, wm.wbs_code, wm.is_applicable, wm.not_applicable_reason, wm.commitment_date, wm.deadline_param_code, wm.ord AS wo
                              FROM sched.project_milestone pm LEFT JOIN sched.wbs_milestone wm ON wm.project_milestone_id = pm.id AND wm.deleted_at IS NULL WHERE pm.deleted_at IS NULL ORDER BY pm.code`);
    const milestones: Bundle['milestones'] = [];
    for (const m of msRows) {
      const projectCode = ours.get(m.project_id);
      if (!projectCode) { skipped.push({ table: 'project_milestone', id: m.id, why: 'dự án không có bên mình' }); continue; }
      const code = defCode.get(m.milestone_id)!;
      const l = latest.get(m.id);
      const def = defs.find((x) => x.code === code)!;
      milestones.push({
        id: m.id, projectCode, code: m.code, defCode: code, batch: m.batch_no ?? 1, displayName: m.display_name ?? def.name, wbsCode: m.wbs_code, applicable: m.is_applicable !== false, notApplicableReason: m.not_applicable_reason ?? '',
        commitmentOn: d(m.commitment_date), deadlineParam: m.deadline_param_code, status: m.is_applicable === false ? 'NOT_APPLICABLE' : l?.status ?? 'NOT_STARTED',
        forecastOn: l?.forecastOn ?? null, actualStartOn: l?.actualStartOn ?? null, actualOn: l?.actualOn ?? null, noForecastReason: l?.noForecastReason ?? '', proofId: l?.proofId ?? null, reliability: l?.reliability ?? 'NHAP_TRUC_TIEP',
        lastUpdateAt: l ? applied.get(l.updateId)!.appliedAt : null, sortOrder: def.sortOrder * 10 + (m.batch_no ?? 1), planCode: projectCode === '08' && (m.batch_no ?? 1) === 1 ? PLAN_LINKS[code] ?? null : null,
      });
    }
    const msIds = new Set(milestones.map((m) => m.id));
    const ruleCode = new Map((await q<{ id: string; code: string }>('SELECT id, code FROM md.alert_rule')).map((r) => [r.id, r.code]));
    const alerts: Bundle['alerts'] = [];
    for (const a of await q('SELECT * FROM wf.alert WHERE deleted_at IS NULL ORDER BY raised_at')) {
      const projectCode = ours.get(a.project_id);
      if (!projectCode) { skipped.push({ table: 'alert', id: a.id, why: 'dự án không có bên mình' }); continue; }
      if (NAMES_PERSON.test(`${a.content ?? ''} ${a.handling_note ?? ''}`)) { skipped.push({ table: 'alert', id: a.id, why: 'có tên người' }); continue; }
      const rule = (a.rule_id && ruleCode.get(a.rule_id)) || a.br_code || 'NV-THU-CONG';
      alerts.push({
        id: a.id, code: a.code, ruleCode: rules.some((r) => r.code === rule) ? rule : 'NV-THU-CONG', level: LEVEL[a.alert_level] ?? 'YELLOW', projectCode,
        objectKind: a.object_table === 'sched.project_milestone' ? 'milestone' : a.object_table ?? '', objectId: a.object_table === 'sched.project_milestone' && msIds.has(a.object_id) ? a.object_id : null,
        dedupeKey: `${a.object_id ?? ''}:${a.period_key ?? a.code}`, periodKey: a.period_key ?? '', content: a.content ?? '', compareValue: a.compare_value ?? '', dueOn: d(a.due_on),
        status: ALERT_STATUS[a.alert_status] ?? 'NEW', note: a.handling_note ?? '', raisedAt: ts(a.raised_at)!, closedAt: ts(a.closed_at),
      });
    }
    return { defs, constraints, parameters, rules, template, wbs, nodes, milestones, updates, lines: lines.filter((l) => msIds.has(l.milestoneId)), alerts, skipped };
  } finally {
    await c.end();
  }
}

export async function applyBundle(prisma: PrismaClient, b: Bundle, write: boolean) {
  const projects = new Set((await prisma.project.findMany({ select: { code: true } })).map((p) => p.code));
  const counts: Record<string, { add: number; update: number; skip: number }> = {};
  const tally = async (t: string, ids: string[], have: (ids: string[]) => Promise<string[]>, skip = 0) => {
    const h = new Set(await have(ids));
    counts[t] = { add: ids.filter((i) => !h.has(i)).length, update: ids.filter((i) => h.has(i)).length, skip };
  };
  const inProject = <T extends { projectCode: string }>(rows: T[]) => rows.filter((r) => projects.has(r.projectCode));
  const wbs = inProject(b.wbs); const wbsIds = new Set(wbs.map((w) => w.id));
  const nodes = b.nodes.filter((n) => wbsIds.has(n.versionId));
  const ms = inProject(b.milestones); const msIds = new Set(ms.map((m) => m.id));
  const ups = inProject(b.updates); const upIds = new Set(ups.map((u) => u.id));
  const lines = b.lines.filter((l) => upIds.has(l.updateId) && msIds.has(l.milestoneId));
  const alerts = inProject(b.alerts);
  await tally('milestone_def', b.defs.map((x) => x.code), async (ids) => (await prisma.milestoneDef.findMany({ where: { code: { in: ids } }, select: { code: true } })).map((r) => r.code));
  await tally('milestone_constraint', b.constraints.map((x) => x.code), async (ids) => (await prisma.milestoneConstraint.findMany({ where: { code: { in: ids } }, select: { code: true } })).map((r) => r.code));
  await tally('parameter', b.parameters.map((x) => x.code), async (ids) => (await prisma.parameter.findMany({ where: { code: { in: ids } }, select: { code: true } })).map((r) => r.code));
  await tally('alert_rule', b.rules.map((x) => x.code), async (ids) => (await prisma.alertRule.findMany({ where: { code: { in: ids } }, select: { code: true } })).map((r) => r.code));
  await tally('wbs_template_node', b.template.map((x) => `${x.template}|${x.code}`), async () => (await prisma.wbsTemplateNode.findMany({ select: { template: true, code: true } })).map((r) => `${r.template}|${r.code}`));
  await tally('wbs_version', wbs.map((x) => x.id), async (ids) => (await prisma.wbsVersion.findMany({ where: { id: { in: ids } }, select: { id: true } })).map((r) => r.id), b.wbs.length - wbs.length);
  await tally('wbs_node', nodes.map((x) => x.id), async (ids) => (await prisma.wbsNode.findMany({ where: { id: { in: ids } }, select: { id: true } })).map((r) => r.id));
  await tally('project_milestone', ms.map((x) => x.id), async (ids) => (await prisma.projectMilestone.findMany({ where: { id: { in: ids } }, select: { id: true } })).map((r) => r.id), b.milestones.length - ms.length);
  await tally('milestone_update', ups.map((x) => x.id), async (ids) => (await prisma.milestoneUpdate.findMany({ where: { id: { in: ids } }, select: { id: true } })).map((r) => r.id));
  await tally('milestone_update_line', lines.map((x) => x.id), async (ids) => (await prisma.milestoneUpdateLine.findMany({ where: { id: { in: ids } }, select: { id: true } })).map((r) => r.id));
  await tally('alert', alerts.map((x) => x.id), async (ids) => (await prisma.alert.findMany({ where: { id: { in: ids } }, select: { id: true } })).map((r) => r.id), b.alerts.length - alerts.length);
  if (!write) return counts;

  for (const x of b.defs) { const { code, ...data } = x; await prisma.milestoneDef.upsert({ where: { code }, create: x, update: data }); }
  for (const x of b.constraints) { const { code, ...data } = x; await prisma.milestoneConstraint.upsert({ where: { code }, create: x, update: data }); }
  for (const x of b.parameters) {
    const { code, validFrom, validTo, ...rest } = x;
    const data = { ...rest, validFrom: D(validFrom), validTo: D(validTo), search: searchText(code, x.name, x.value) };
    await prisma.parameter.upsert({ where: { code }, create: { code, ...data }, update: data });
  }
  for (const x of b.rules) { const { code, ...data } = x; await prisma.alertRule.upsert({ where: { code }, create: x, update: data }); }
  for (const x of b.template) { const { template, version, code, ...data } = x; await prisma.wbsTemplateNode.upsert({ where: { template_version_code: { template, version, code } }, create: x, update: data }); }
  for (const x of wbs) { const { id, createdAt, ...data } = x; await prisma.wbsVersion.upsert({ where: { id }, create: { id, sourceId: id, createdAt: new Date(createdAt), ...data }, update: data }); }
  for (const x of nodes) { const { id, ...data } = x; await prisma.wbsNode.upsert({ where: { id }, create: { id, sourceId: id, ...data }, update: data }); }
  const plan = new Map((await prisma.scheduleTask.findMany({ where: { projectCode: '08', milestone: true, code: { in: Object.values(PLAN_LINKS) } }, select: { id: true, code: true, endsOn: true } })).map((t) => [t.code, t]));
  for (const x of ms) {
    const { id, planCode, commitmentOn, forecastOn, actualStartOn, actualOn, lastUpdateAt, ...rest } = x;
    const task = planCode ? plan.get(planCode) : undefined;
    const data = { ...rest, commitmentOn: D(commitmentOn), forecastOn: D(forecastOn), actualStartOn: D(actualStartOn), actualOn: D(actualOn), lastUpdateAt: lastUpdateAt ? new Date(lastUpdateAt) : null, taskId: task?.id ?? null };
    // The Concept date is set once from the plan line; after that it belongs to whoever locks the baseline here.
    await prisma.projectMilestone.upsert({ where: { id }, create: { id, sourceId: id, ...data, plannedOn: task?.endsOn ?? null }, update: data });
  }
  for (const x of ups) { const { id, dataOn, appliedAt, createdAt, ...data } = x; const full = { ...data, dataOn: D(dataOn)!, appliedAt: appliedAt ? new Date(appliedAt) : null }; await prisma.milestoneUpdate.upsert({ where: { id }, create: { id, sourceId: id, createdAt: new Date(createdAt), ...full }, update: full }); }
  for (const x of lines) { const { id, forecastOn, actualStartOn, actualOn, ...rest } = x; const data = { ...rest, forecastOn: D(forecastOn), actualStartOn: D(actualStartOn), actualOn: D(actualOn) }; await prisma.milestoneUpdateLine.upsert({ where: { id }, create: { id, sourceId: id, ...data }, update: data }); }
  for (const x of alerts) {
    const { id, dueOn, raisedAt, closedAt, ...rest } = x;
    const data = { ...rest, dueOn: D(dueOn), raisedAt: new Date(raisedAt), closedAt: closedAt ? new Date(closedAt) : null, history: [{ at: raisedAt, status: 'NEW', note: 'Nạp từ app của Khối' }, ...(x.status !== 'NEW' ? [{ at: closedAt ?? raisedAt, status: x.status, note: x.note }] : [])] };
    await prisma.alert.upsert({ where: { id }, create: { id, sourceId: id, ...data }, update: data });
  }
  return counts;
}

async function main() {
  const arg = (k: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split('=').slice(1).join('=');
  const write = process.argv.includes('--apply');
  const from = arg('from'); const out = arg('out');
  const b: Bundle = from ? JSON.parse(readFileSync(from, 'utf8')) : await readReference(refUrl());
  console.log(`Nguồn: ${from ?? 'khach_qlda_ref'}`);
  console.log(`Đọc được: ${b.defs.length} mốc thư viện, ${b.constraints.length} ràng buộc, ${b.parameters.length} tham số, ${b.rules.length} quy tắc cảnh báo, ${b.template.length} nút mẫu WBS, ${b.wbs.length} phiên bản WBS (${b.nodes.length} nút), ${b.milestones.length} mốc dự án, ${b.updates.length} lần cập nhật (${b.lines.length} dòng), ${b.alerts.length} cảnh báo`);
  const why = new Map<string, number>();
  for (const s of b.skipped) why.set(`${s.table}: ${s.why}`, (why.get(`${s.table}: ${s.why}`) ?? 0) + 1);
  console.log(`Bỏ qua ${b.skipped.length} dòng${why.size ? ':' : ''}`);
  for (const [k, n] of why) console.log(`  ${k} — ${n}`);
  if (out) { writeFileSync(out, JSON.stringify(b)); console.log(`Đã ghi gói ${out}`); return; }
  const prisma = newPrisma();
  try {
    const counts = await applyBundle(prisma, b, write);
    console.log(write ? 'Đã ghi:' : 'Chạy thử (thêm --apply để ghi):');
    for (const [t, c] of Object.entries(counts)) console.log(`  ${t}: thêm ${c.add}, cập nhật ${c.update}${c.skip ? `, bỏ qua ${c.skip} (dự án chưa có)` : ''}`);
  } finally {
    await prisma.$disconnect();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
