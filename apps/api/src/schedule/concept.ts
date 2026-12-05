import { BadRequestException, ConflictException } from '@nestjs/common';
import { fold } from '@home/server-kit';
import ExcelJS from 'exceljs';
import type { Prisma, PrismaClient } from '../generated/prisma/client';
import { staffLabel } from '../digital-staff/state';
import { vnDay } from '../positions/positions';
import { weekOf } from './plan';
import type { ScheduleService } from './schedule.service';

export interface Block { code: string; group: string; name: string; sheet: string; from?: number; to?: number }

/** Spec 14.2: phase A as 16 blocks in the five columns of the Concept «Pháp lý dự án» map, with the sheet and codes each comes from. */
export const PHASE_A: Block[] = [
  { code: 'A01', group: 'Chấp thuận đầu tư', name: 'Khảo sát địa điểm', sheet: 'ctdt', from: 1, to: 11 },
  { code: 'A02', group: 'Chấp thuận đầu tư', name: 'Đề xuất dự án đầu tư', sheet: 'ctdt', from: 12, to: 17 },
  { code: 'A03', group: 'Chấp thuận đầu tư', name: 'Quyết định đầu tư, hợp đồng dự án', sheet: 'ctdt', from: 18, to: 31 },
  { code: 'A04', group: 'Chấp thuận đầu tư', name: 'Gia hạn hợp đồng dự án', sheet: 'ctdt', from: 32, to: 46 },
  { code: 'A05', group: 'Khảo sát xây dựng', name: 'Khảo sát địa hình', sheet: 'ksxd', from: 44, to: 64 },
  { code: 'A06', group: 'Khảo sát xây dựng', name: 'Khảo sát địa chất', sheet: 'ksxd', from: 120, to: 133 },
  { code: 'A07', group: 'Quy hoạch', name: 'Quy hoạch 1/500: nhiệm vụ', sheet: 'qh', from: 66, to: 81 },
  { code: 'A08', group: 'Quy hoạch', name: 'Quy hoạch 1/500: đồ án', sheet: 'qh', from: 82, to: 96 },
  { code: 'A09', group: 'Quy hoạch', name: 'Công bố quy hoạch, cắm mốc', sheet: 'qh', from: 97, to: 114 },
  { code: 'A10', group: 'Đất đai', name: 'Đo, kiểm đếm, phương án', sheet: 'gpmb', from: 282, to: 302 },
  { code: 'A11', group: 'Đất đai', name: 'Thu hồi đất', sheet: 'gpmb', from: 303, to: 305 },
  { code: 'A12', group: 'Đất đai', name: 'Giao đất, nghĩa vụ tài chính', sheet: 'gpmb', from: 306, to: 309 },
  { code: 'A13', group: 'Triển khai dự án', name: 'Đánh giá tác động môi trường', sheet: 'dtm' },
  { code: 'A14', group: 'Triển khai dự án', name: 'Nghiên cứu khả thi, thiết kế cơ sở, đấu nối', sheet: 'bcnckt' },
  { code: 'A15', group: 'Triển khai dự án', name: 'Phòng cháy chữa cháy', sheet: 'pccc', from: 215, to: 239 },
  { code: 'A16', group: 'Triển khai dự án', name: 'Thiết kế thi công, cấp phép xây dựng', sheet: 'tktc', from: 244, to: 278 },
];
/** Spec 14.2: the start order (C-01) reads these blocks directly. */
export const GATE_BLOCKS = ['A04', 'A12', 'A15', 'A16'];
export const PHASE_A_CODE = 'A';
const OWNER = 'HOME-PMO-02';
const AI_STAFF = staffLabel('HOME-AI-07');

/** A sheet name as the Concept workbooks write it («QT CT ĐT», «GPXD»…), reduced to the key of PHASE_A. */
export function sheetKey(name: string): string | null {
  const k = fold(name).replace(/[^a-z0-9]/g, '');
  // Longest keys first: «qh» would otherwise match inside other names.
  for (const [key, alias] of [['bcnckt', 'nckt'], ['pccc', 'pccc'], ['gpmb', 'gpmb'], ['ksxd', 'ksxd'], ['ctdt', 'ctdt'], ['tktc', 'tktc'], ['tktc', 'gpxd'], ['dtm', 'dtm'], ['qh', 'qh']] as const) if (k.includes(alias)) return key;
  return null;
}

export interface ConceptStep {
  block: string; sheet: string; row: number;
  code: string; sourceCode: string | null; name: string;
  doer: string; papers: string; template: string; days: number;
  after: string[]; doneOn: string | null; doneRef: string; note: string; planOn: string | null;
}
export interface SheetReport { sheet: string; blocks: string[]; steps: number; renumbered: string[]; relinked: string[]; error?: string }

type Key = 'code' | 'name' | 'done' | 'template' | 'papers' | 'days' | 'after' | 'actual' | 'plan' | 'note' | 'doer';
// Order matters: «Tệp đã thực hiện» must be taken before «Đơn vị thực hiện» can claim it.
const HEADERS: [Key, RegExp][] = [
  ['code', /^(ma( buoc)?|stt|tt)\b/],
  ['name', /noi dung|cong viec|ten buoc|mo ta/],
  ['done', /da thuc hien|so van ban|ket qua/],
  ['template', /tep mau|file mau|bieu mau/],
  ['papers', /ho so kem/],
  ['days', /so ngay|thoi gian/],
  ['after', /lien he|buoc truoc|di truoc/],
  ['actual', /thuc te/],
  ['plan', /ke hoach/],
  ['note', /ghi chu|tinh trang/],
  ['doer', /don vi|co quan|thuc hien/],
];

function text(v: ExcelJS.CellValue): string {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === 'object') {
    if ('richText' in v) return v.richText.map((r) => r.text).join('').trim();
    // ExcelJS drops a cached result of 0 and keeps only the formula; read that cell as empty, not «[object Object]».
    if ('result' in v || 'formula' in v || 'sharedFormula' in v) return text(v.result as ExcelJS.CellValue);
    if ('text' in v) return String(v.text).trim();
    return '';
  }
  return String(v).trim();
}

function dateOf(v: ExcelJS.CellValue): string | null {
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  const s = text(v);
  const m = /(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/.exec(s) ?? null;
  if (m) return `${m[3]}-${m[2]!.padStart(2, '0')}-${m[1]!.padStart(2, '0')}`;
  return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : null;
}

const intOf = (s: string) => (/^\d+(\.0+)?$/.test(s) ? String(Number(s)) : null);

/**
 * BD-04: reads the process sheets of a Concept workbook into steps of phase A. Columns are found by
 * their heading, since the five projects' files do not keep the same order. The three faults spec 14.2
 * names are handled here: a code used twice gets a new one (the old is kept), a predecessor that is not
 * an earlier step of the sheet falls back to the step before it, and every unfinished step is to be reviewed.
 */
export async function readConcept(data: Buffer | ArrayBuffer): Promise<{ steps: ConceptStep[]; sheets: SheetReport[]; ignored: string[] }> {
  const book = new ExcelJS.Workbook();
  try {
    await book.xlsx.load(data as ArrayBuffer);
  } catch {
    throw new BadRequestException('Không đọc được tệp; hãy chọn tệp Excel .xlsx.');
  }
  const steps: ConceptStep[] = [];
  const sheets: SheetReport[] = [];
  const ignored: string[] = [];
  const used = new Set<string>();
  const renames: { step: ConceptStep }[] = [];
  const links = new Map<ConceptStep, ConceptStep[]>();

  for (const ws of book.worksheets) {
    const key = sheetKey(ws.name);
    const blocks = PHASE_A.filter((b) => b.sheet === key);
    if (!key || !blocks.length) {
      ignored.push(ws.name);
      continue;
    }
    const report: SheetReport = { sheet: ws.name, blocks: blocks.map((b) => b.code), steps: 0, renumbered: [], relinked: [] };
    sheets.push(report);
    let head = 0;
    const cols = new Map<Key, number>();
    for (let r = 1; r <= Math.min(15, ws.rowCount) && !head; r++) {
      const row = ws.getRow(r);
      const titles = new Map<number, string>();
      row.eachCell((c, i) => titles.set(i, fold(`${text(c.value)} ${text(ws.getRow(r + 1).getCell(i).value)}`).trim()));
      const found = new Map<Key, number>();
      for (const [k, re] of HEADERS) for (const [i, t] of titles) if (!found.has(k) && ![...found.values()].includes(i) && re.test(t)) found.set(k, i);
      if (found.has('code') && found.has('name')) {
        head = r;
        for (const [k, i] of found) cols.set(k, i);
      }
    }
    if (!head) {
      report.error = 'Không thấy dòng tiêu đề có cột «Mã» và «Nội dung».';
      continue;
    }
    const cell = (row: ExcelJS.Row, k: Key) => (cols.has(k) ? row.getCell(cols.get(k)!).value : null);
    const local = new Map<string, ConceptStep>();
    const inSheet: ConceptStep[] = [];
    ws.eachRow((row, n) => {
      if (n <= head) return;
      const src = intOf(text(cell(row, 'code')));
      const name = text(cell(row, 'name'));
      if (!src || !name) return;
      const num = Number(src);
      const block = (blocks.filter((b) => b.from !== undefined && b.from <= num).at(-1) ?? blocks[0]!).code;
      const done = text(cell(row, 'done'));
      const step: ConceptStep = {
        block, sheet: ws.name, row: n, code: src, sourceCode: null, name: name.slice(0, 500),
        doer: text(cell(row, 'doer')).slice(0, 300), papers: text(cell(row, 'papers')).slice(0, 2000), template: text(cell(row, 'template')).slice(0, 500),
        days: Math.max(1, Math.round(Number(text(cell(row, 'days')).replace(',', '.')) || 1)),
        after: (text(cell(row, 'after')).match(/\d+/g) ?? []).map((x) => String(Number(x))),
        doneOn: dateOf(cell(row, 'actual')), doneRef: done.slice(0, 500), note: text(cell(row, 'note')).slice(0, 1000), planOn: dateOf(cell(row, 'plan')),
      };
      if (used.has(src)) renames.push({ step });
      else used.add(src);
      if (!local.has(src)) local.set(src, step);
      inSheet.push(step);
    });
    // Predecessors are written in the sheet's own codes; resolve them before any renumbering.
    inSheet.forEach((s, i) => {
      const ok = s.after.map((c) => local.get(c)).filter((p): p is ConceptStep => !!p && inSheet.indexOf(p) < i);
      const prev = inSheet.slice(0, i).reverse().find((x) => x.block === s.block);
      if (s.after.length && ok.length !== s.after.length) report.relinked.push(s.code);
      links.set(s, ok.length && ok.length === s.after.length ? ok : prev ? [prev] : []);
    });
    report.steps = inSheet.length;
    steps.push(...inSheet);
  }
  let next = Math.max(0, ...[...used].map(Number)) + 1;
  for (const { step } of renames) {
    step.sourceCode = step.code;
    step.code = String(next++);
    sheets.find((r) => r.sheet === step.sheet)!.renumbered.push(`${step.sourceCode} → ${step.code}`);
  }
  for (const s of steps) s.after = links.get(s)!.map((p) => p.code);
  return { steps, sheets, ignored };
}

/** Writes phase A under one summary line, a summary per block, and each step as a LEGAL plan line, so it reaches «Nhiệm vụ của tôi». */
export async function loadConcept(prisma: PrismaClient, plans: ScheduleService, project: string, steps: ConceptStep[], replace: boolean, userId: string) {
  if (!steps.length) throw new BadRequestException('Tệp không có bước nào đọc được.');
  const current = await prisma.scheduleTask.findFirst({ where: { projectCode: project, code: PHASE_A_CODE, parentId: null }, select: { id: true } });
  if (current && !replace) throw new ConflictException('Dự án đã có giai đoạn A; chọn «Thay toàn bộ» để nạp lại.');
  const today = vnDay(new Date());
  await prisma.$transaction(async (tx) => {
    // Lines cascade from the phase line; their weekly figures go with them.
    if (current) await tx.scheduleTask.delete({ where: { id: current.id } });
    let order = -10_000;
    const line = (data: Omit<Prisma.ScheduleTaskUncheckedCreateInput, 'projectCode' | 'track' | 'ownerPosition' | 'sortOrder'>) => tx.scheduleTask.create({ data: { ...data, projectCode: project, track: 'LEGAL', ownerPosition: OWNER, sortOrder: order++ }, select: { id: true } });
    const phase = await line({ name: 'Giai đoạn A – Chuẩn bị đầu tư', code: PHASE_A_CODE });
    const blockId = new Map<string, string>();
    for (const b of PHASE_A.filter((x) => steps.some((s) => s.block === x.code))) blockId.set(b.code, (await line({ name: b.name, code: b.code, parentId: phase.id })).id);
    const ids = new Map<string, string>();
    for (const b of PHASE_A) {
      for (const s of steps.filter((x) => x.block === b.code)) {
        const done = s.doneOn && s.doneOn <= today ? s.doneOn : null;
        const t = await line({
          name: s.name, code: s.code, sourceCode: s.sourceCode, parentId: blockId.get(b.code)!, doer: s.doer || null, papers: s.papers || null, template: s.template || null,
          aiStaff: AI_STAFF, duration: s.days, review: !done, stateNote: s.note || null,
          ...(done && { actualStart: new Date(done), actualFinish: new Date(done), progress: 100 }),
          ...(!done && !s.after.length && { constraintOn: new Date(s.planOn ?? today) }),
        });
        ids.set(s.code, t.id);
        if (done && s.doneRef) await tx.progressUpdate.create({ data: { taskId: t.id, weekOf: new Date(weekOf(done)), percent: 100, note: s.doneRef.slice(0, 1000), updatedById: userId } });
      }
    }
    for (const s of steps.filter((x) => x.after.length)) {
      await tx.scheduleTask.update({ where: { id: ids.get(s.code)! }, data: { links: s.after.map((c) => ({ id: ids.get(c)!, type: 'FS', lag: 0 })) } });
    }
  }, { timeout: 60_000 });
  await plans.recalc(project);
  return { steps: steps.length, blocks: new Set(steps.map((s) => s.block)).size, review: steps.filter((s) => !s.doneOn).length };
}
