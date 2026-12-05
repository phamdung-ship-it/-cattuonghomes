import { randomBytes } from 'node:crypto';
import { fold, searchText } from '@home/server-kit';
import * as bcrypt from 'bcryptjs';
import type { AssetKind, ContractKind, ContractPrice, LabourContractKind, ContractStatus, GuaranteeKind, PackageStatus, Prisma, ProjectStage } from '../generated/prisma/client';
import { vnDay } from '../positions/positions';
import { nextEmployeeCode } from '../accounts/accounts.controller';
import { CODE as ASSET_CODE } from '../ops/assets.controller';
import { changesOf, CONTRACT_KIND, recordValues } from '../ops/staff.controller';
import type { PrismaService } from '../prisma.service';
import type { ScheduleService } from '../schedule/schedule.service';
import { ALIASES, codeOf, dayOf, LISTS, moneyOf, OPEN_END, percentOf, type Cell, type SheetRow, type TemplateSpec } from './data-templates';
import { nextNumber } from '../common/codes';

type Tx = Prisma.TransactionClient;
type Json = Record<string, string>;
export interface Issue { row: number; message: string }
export interface Ctx { prisma: PrismaService; plans: ScheduleService; by: string }
/** A checked row; `missing` lists the required cells left blank, which only a new row must fill. */
export type Row = SheetRow & { missing: string[] };

/** What loading a file would do: nothing is written until every row is right. */
export class Plan {
  errors: Issue[] = [];
  warnings: Issue[] = [];
  created = 0;
  updated = 0;
  unchanged = 0;
  readonly writes: ((tx: Tx) => Promise<unknown>)[] = [];
  readonly projects = new Set<string>();
  err(row: number, message: string) { this.errors.push({ row, message }); }
  warn(row: number, message: string) { this.warnings.push({ row, message }); }
  create(fn: (tx: Tx) => Promise<unknown>) { this.created++; this.writes.push(fn); }
  update(fn: (tx: Tx) => Promise<unknown>) { this.updated++; this.writes.push(fn); }
}

export interface Loader {
  perm: string[];
  /** Rows the template describes that the app holds now. */
  count(prisma: PrismaService): Promise<number>;
  /** Those rows in the template's column order, so a downloaded file can be edited and loaded back. */
  dump(prisma: PrismaService): Promise<Cell[][]>;
  plan(rows: Row[], ctx: Ctx, plan: Plan): Promise<void>;
  /** Some rows only skip: «13 Nhân sự» comes with every seat listed and no one in it yet. */
  skip?(r: SheetRow): boolean;
}

const invert = <K extends string>(m: Record<string, K>) => Object.fromEntries(Object.entries(m).map(([k, v]) => [v, k])) as Record<K, string>;
const STAGE: Record<string, ProjectStage> = { 'Đang chuẩn bị': 'PREPARING', 'Đang thực hiện': 'IN_PROGRESS', 'Đã hoàn thành': 'COMPLETED' };
const PACKAGE: Record<string, PackageStatus> = { 'Kế hoạch': 'PLANNED', 'Mời thầu': 'TENDERING', 'Đã ký': 'SIGNED', 'Thực hiện': 'IN_PROGRESS', 'Quyết toán': 'SETTLING', 'Đóng': 'CLOSED' };
const KIND: Record<string, ContractKind> = { 'Thi công': 'CONSTRUCTION', 'Tư vấn': 'CONSULTING', 'Kiểm định': 'INSPECTION', 'Khác': 'OTHER' };
const PRICE: Record<string, ContractPrice> = { 'Trọn gói': 'LUMP_SUM', 'Đơn giá cố định': 'FIXED_UNIT', 'Đơn giá điều chỉnh': 'ADJUSTED_UNIT', 'Theo thời gian': 'TIME_BASED' };
const CSTATUS: Record<string, ContractStatus> = { 'Đang thực hiện': 'ACTIVE', 'Dừng': 'SUSPENDED', 'Quyết toán': 'CLOSED' };
const GUARANTEE: Record<string, GuaranteeKind> = { 'Tạm ứng': 'ADVANCE', 'Thực hiện hợp đồng': 'PERFORMANCE', 'Bảo hành': 'WARRANTY', 'Bảo lãnh người mua nhà': 'BUYER', 'Khác': 'OTHER' };
const [STAGE_OF, PACKAGE_OF, KIND_OF, PRICE_OF, CSTATUS_OF, GUARANTEE_OF] = [invert(STAGE), invert(PACKAGE), invert(KIND), invert(PRICE), invert(CSTATUS), invert(GUARANTEE)];
const label = (list: string, code: string | null | undefined) => (code ? LISTS[list]!.find((v) => codeOf(v) === code) ?? code : null);

const d = (s: string | null) => (s ? new Date(`${s}T00:00:00Z`) : null);
const iso = (v: Date | null | undefined) => (v ? v.toISOString().slice(0, 10) : null);
const num = (v: { toFixed(n: number): string } | null | undefined) => (v === null || v === undefined ? null : Number(v.toFixed(0)));
const pct = (v: { toString(): string } | null | undefined) => (v === null || v === undefined ? null : Number(v.toString()) / 100);
const extraOf = (r: SheetRow, headers: string[]): Json => Object.fromEntries(headers.map((h) => [h, r.get(h)]).filter(([, v]) => v));
const x = (extra: unknown, h: string): Cell => {
  const v = (extra as Json | null)?.[h];
  return v === undefined || v === '' ? null : /^\d+(\.\d+)?$/.test(v) && !/^0\d/.test(v) ? Number(v) : v;
};
const same = (a: string, b: string) => fold(a) === fold(b);

/** A new row needs every required cell. */
const fresh = (plan: Plan, r: Row) => (r.missing.length ? (plan.err(r.at, r.missing.map((h) => `thiếu «${h}»`).join('; ')), false) : true);
/** On a row the app already holds, a blank cell keeps what is there: a downloaded file reloads even where old data is thin. */
function keep<T extends object>(r: Row, data: T, from: Partial<Record<keyof T, string>>): Partial<T> {
  const out: Partial<T> = { ...data };
  for (const [k, h] of Object.entries(from) as [keyof T, string][]) if (!r.get(h)) delete out[k];
  return out;
}
const merged = (cur: unknown, add: Json) => ({ ...((cur as Json | null) ?? {}), ...add });

/** The seat code at the front of «HOME-PMO-02 – Chuyên viên…». */
const seatOf = (s: string) => codeOf(s).toUpperCase();

async function projectCodes(prisma: PrismaService) {
  return new Set((await prisma.project.findMany({ select: { code: true } })).map((p) => p.code));
}
async function entities(prisma: PrismaService) {
  const all = await prisma.legalEntity.findMany({ select: { code: true, name: true } });
  return (v: string) => all.find((e) => e.code === codeOf(v) || same(e.name, v) || same(e.name, codeOf(v))) ?? null;
}
const entityLabel = (e: { code: string; name: string } | null | undefined) => (e ? `${e.code} – ${e.name}` : null);

export async function dynamicLists(prisma: PrismaService): Promise<Record<string, string[]>> {
  const [seats, ents] = await Promise.all([
    prisma.position.findMany({ where: { active: true }, orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }], select: { code: true, title: true } }),
    prisma.legalEntity.findMany({ where: { active: true }, orderBy: { code: 'asc' }, select: { code: true, name: true } }),
  ]);
  return { 'Vị trí': seats.map((s) => `${s.code} – ${s.title}`), 'Pháp nhân': ents.map((e) => `${e.code} – ${e.name}`) };
}

const projects: Loader = {
  perm: ['catalog.projects'],
  count: (p) => p.project.count(),
  async dump(prisma) {
    const rows = await prisma.project.findMany({ orderBy: { code: 'asc' }, include: { investor: { select: { code: true, name: true } } } });
    return rows.map((p) => [p.code, p.name, p.displayName, entityLabel(p.investor), p.location, label('Loại dự án', p.kind), p.grade, p.fundingSource, p.decisionBy, p.scale,
      num(p.totalInvestment), x(p.extra, 'Số quyết định phê duyệt tổng mức'), x(p.extra, 'Tình trạng pháp lý hiện tại'), iso(p.startsOn), iso(p.endsOn), STAGE_OF[p.stage], x(p.extra, 'Ghi chú')]);
  },
  async plan(rows, { prisma }, plan) {
    const entity = await entities(prisma);
    const have = await projectCodes(prisma);
    for (const r of rows) {
      const code = r.get('Mã dự án');
      if (!/^\d{2}$/.test(code)) { plan.err(r.at, 'Mã dự án phải là 2 chữ số, ví dụ 08'); continue; }
      const cur = have.has(code);
      if (!cur && !fresh(plan, r)) continue;
      const investor = r.get('Pháp nhân chủ đầu tư') ? entity(r.get('Pháp nhân chủ đầu tư')) : null;
      if (r.get('Pháp nhân chủ đầu tư') && !investor) { plan.err(r.at, `không có pháp nhân «${r.get('Pháp nhân chủ đầu tư')}»: chọn trong danh sách hoặc thêm ở màn Pháp nhân`); continue; }
      const data = {
        name: r.get('Tên dự án'), displayName: r.get('Tên gọi ngắn'), investorCode: investor?.code ?? null, location: r.get('Địa điểm'), kind: codeOf(r.get('Loại hình')) || null,
        grade: r.get('Cấp công trình') || null, fundingSource: r.get('Nguồn vốn') || null, decisionBy: r.get('Cấp quyết định đầu tư') || null, scale: r.get('Quy mô'),
        totalInvestment: moneyOf(r.get('Tổng mức đầu tư (đồng)')), startsOn: d(dayOf(r.get('Ngày bắt đầu'))), endsOn: d(dayOf(r.get('Ngày kết thúc dự kiến'))),
        stage: STAGE[r.get('Tình trạng')]!, search: searchText(code, r.get('Tên dự án'), r.get('Tên gọi ngắn')),
      };
      const extra = extraOf(r, ['Số quyết định phê duyệt tổng mức', 'Tình trạng pháp lý hiện tại', 'Ghi chú']);
      if (cur) {
        const kept = keep(r, data, { name: 'Tên dự án', displayName: 'Tên gọi ngắn', investorCode: 'Pháp nhân chủ đầu tư', location: 'Địa điểm', kind: 'Loại hình', grade: 'Cấp công trình', fundingSource: 'Nguồn vốn', decisionBy: 'Cấp quyết định đầu tư', scale: 'Quy mô', totalInvestment: 'Tổng mức đầu tư (đồng)', startsOn: 'Ngày bắt đầu', endsOn: 'Ngày kết thúc dự kiến', stage: 'Tình trạng', search: 'Tên dự án' });
        plan.update(async (tx) => tx.project.update({ where: { code }, data: { ...kept, extra: merged((await tx.project.findUnique({ where: { code }, select: { extra: true } }))?.extra, extra) } }));
      } else { have.add(code); plan.create((tx) => tx.project.create({ data: { code, ...data, name: data.name, extra } })); }
    }
  },
};

const works: Loader = {
  perm: ['catalog.projects'],
  count: (p) => p.work.count(),
  async dump(prisma) {
    return (await prisma.work.findMany({ orderBy: { code: 'asc' } })).map((w) => [w.code, w.name, w.projectCode, label('Loại công trình', w.kind), x(w.extra, 'Quy mô'), iso(w.startsOn), iso(w.endsOn), x(w.extra, 'Ghi chú')]);
  },
  async plan(rows, { prisma }, plan) {
    const have = await projectCodes(prisma);
    const existing = new Set((await prisma.work.findMany({ select: { code: true } })).map((w) => w.code));
    for (const r of rows) {
      const code = r.get('Mã công trình'), project = r.get('Mã dự án');
      if (!have.has(project)) { plan.err(r.at, `chưa có dự án ${project}: nạp tệp «01 Dự án» trước`); continue; }
      if (!code.startsWith(`${project}.`)) { plan.err(r.at, `mã công trình phải bắt đầu bằng ${project}.`); continue; }
      const cur = existing.has(code);
      if (!cur && !fresh(plan, r)) continue;
      const data = { name: r.get('Tên công trình'), projectCode: project, kind: codeOf(r.get('Loại công trình')) || null, startsOn: d(dayOf(r.get('Ngày bắt đầu'))), endsOn: d(dayOf(r.get('Ngày kết thúc'))), search: searchText(code, r.get('Tên công trình')) };
      const extra = extraOf(r, ['Quy mô', 'Ghi chú']);
      if (cur) {
        const kept = keep(r, data, { name: 'Tên công trình', kind: 'Loại công trình', startsOn: 'Ngày bắt đầu', endsOn: 'Ngày kết thúc', search: 'Tên công trình' });
        plan.update(async (tx) => tx.work.update({ where: { code }, data: { ...kept, extra: merged((await tx.work.findUnique({ where: { code }, select: { extra: true } }))?.extra, extra) } }));
      } else { existing.add(code); plan.create((tx) => tx.work.create({ data: { code, ...data, extra } })); }
    }
  },
};

const items: Loader = {
  perm: ['catalog.items'],
  count: (p) => p.standardItem.count(),
  async dump(prisma) {
    return (await prisma.standardItem.findMany({ orderBy: { code: 'asc' } })).map((i) => [i.code, i.name, i.active ? 'Có' : 'Không', x(i.extra, 'Thay bằng mã'), x(i.extra, 'Ghi chú')]);
  },
  async plan(rows, { prisma }, plan) {
    const existing = new Set((await prisma.standardItem.findMany({ select: { code: true } })).map((i) => i.code));
    const inFile = new Set(rows.map((r) => r.get('Mã hạng mục').toUpperCase()));
    for (const r of rows) {
      const code = r.get('Mã hạng mục').toUpperCase(), to = r.get('Thay bằng mã').toUpperCase();
      if (!/^[A-Z0-9]{2,6}$/.test(code)) { plan.err(r.at, 'Mã hạng mục là 2–6 chữ cái hoặc số, ví dụ EC'); continue; }
      if (to && !existing.has(to) && !inFile.has(to)) { plan.err(r.at, `«Thay bằng mã» ${to} không có trong bộ hạng mục`); continue; }
      const cur = existing.has(code);
      if (!cur && !fresh(plan, r)) continue;
      const data = { name: r.get('Tên hạng mục'), active: r.get('Giữ trong bộ chuẩn') === 'Có', search: searchText(code, r.get('Tên hạng mục')) };
      const extra = extraOf(r, ['Thay bằng mã', 'Ghi chú']);
      if (cur) {
        const kept = keep(r, data, { name: 'Tên hạng mục', active: 'Giữ trong bộ chuẩn', search: 'Tên hạng mục' });
        plan.update(async (tx) => tx.standardItem.update({ where: { code }, data: { ...kept, extra: merged((await tx.standardItem.findUnique({ where: { code }, select: { extra: true } }))?.extra, extra) } }));
      } else { existing.add(code); plan.create((tx) => tx.standardItem.create({ data: { code, ...data, extra } })); }
    }
  },
};

const PACKAGE_EXTRA = ['Nhóm chi phí', 'Thuế GTGT (đồng)', 'Hình thức lựa chọn nhà thầu', 'Loại giá hợp đồng', 'Thời gian bắt đầu lựa chọn nhà thầu', 'Thời gian thực hiện hợp đồng (ngày)', 'Khối lượng chính', 'Số quyết định kế hoạch lựa chọn nhà thầu', 'Ghi chú'];
const packages: Loader = {
  perm: ['catalog.packages'],
  count: (p) => p.package.count(),
  async dump(prisma) {
    const rows = await prisma.package.findMany({ orderBy: { code: 'asc' }, include: { work: { select: { projectCode: true } } } });
    return rows.map((p) => [p.code, p.name, p.work.projectCode, p.workCode, p.itemCode, x(p.extra, 'Nhóm chi phí'), p.budget === null ? null : Number(p.budget.toString()), x(p.extra, 'Thuế GTGT (đồng)'), x(p.extra, 'Hình thức lựa chọn nhà thầu'),
      x(p.extra, 'Loại giá hợp đồng'), x(p.extra, 'Thời gian bắt đầu lựa chọn nhà thầu'), x(p.extra, 'Thời gian thực hiện hợp đồng (ngày)'), x(p.extra, 'Khối lượng chính'), PACKAGE_OF[p.status], x(p.extra, 'Số quyết định kế hoạch lựa chọn nhà thầu'), x(p.extra, 'Ghi chú')]);
  },
  async plan(rows, { prisma }, plan) {
    const workOf = new Map((await prisma.work.findMany({ select: { code: true, projectCode: true } })).map((w) => [w.code, w.projectCode]));
    const itemSet = new Set((await prisma.standardItem.findMany({ select: { code: true } })).map((i) => i.code));
    const existing = new Set((await prisma.package.findMany({ select: { code: true } })).map((p) => p.code));
    for (const r of rows) {
      const code = r.get('Mã gói thầu').replace(/\.$/, ''), work = r.get('Mã công trình'), item = r.get('Mã hạng mục').toUpperCase();
      const problems = [
        !workOf.has(work) && `chưa có công trình ${work}: nạp tệp «02 Công trình» trước`,
        workOf.has(work) && workOf.get(work) !== r.get('Mã dự án') && `công trình ${work} không thuộc dự án ${r.get('Mã dự án')}`,
        !itemSet.has(item) && `chưa có hạng mục ${item}: nạp tệp «03 Hạng mục chuẩn» trước`,
        !code.startsWith(`${work}.`) && `mã gói phải bắt đầu bằng ${work}.`,
      ].filter(Boolean) as string[];
      if (problems.length) { plan.err(r.at, problems.join('; ')); continue; }
      const cur = existing.has(code);
      if (!cur && !fresh(plan, r)) continue;
      const extra = extraOf(r, PACKAGE_EXTRA);
      if (extra['Thời gian bắt đầu lựa chọn nhà thầu']) extra['Thời gian bắt đầu lựa chọn nhà thầu'] = dayOf(extra['Thời gian bắt đầu lựa chọn nhà thầu'])!;
      const data = { name: r.get('Tên gói thầu'), workCode: work, itemCode: item, budget: moneyOf(r.get('Giá gói thầu trước thuế (đồng)')), status: PACKAGE[r.get('Trạng thái')]!, search: searchText(code, r.get('Tên gói thầu')) };
      if (cur) {
        const kept = keep(r, data, { name: 'Tên gói thầu', budget: 'Giá gói thầu trước thuế (đồng)', status: 'Trạng thái', search: 'Tên gói thầu' });
        plan.update(async (tx) => tx.package.update({ where: { code }, data: { ...kept, extra: merged((await tx.package.findUnique({ where: { code }, select: { extra: true } }))?.extra, extra) } }));
      } else { existing.add(code); plan.create((tx) => tx.package.create({ data: { code, ...data, extra } })); }
    }
  },
};

const partners: Loader = {
  perm: ['pm.contracts'],
  count: (p) => p.partner.count(),
  async dump(prisma) {
    return (await prisma.partner.findMany({ orderBy: { name: 'asc' } })).map((p) => [p.taxCode, p.name, p.shortName || null, p.role, p.address || null, p.representative || null, p.phone || null, p.email || null, p.bank, p.accountNo, p.branch || null, p.profile || null, p.note || null]);
  },
  async plan(rows, { prisma }, plan) {
    const existing = new Set((await prisma.partner.findMany({ select: { taxCode: true } })).map((p) => p.taxCode));
    const seen = new Set<string>();
    for (const r of rows) {
      const taxCode = r.get('Mã số thuế').replace(/\s/g, '');
      if (!taxCode) { plan.err(r.at, 'thiếu «Mã số thuế»'); continue; }
      if (!/^\d{10}(-\d{3})?$/.test(taxCode)) { plan.err(r.at, 'mã số thuế phải là 10 số, hoặc 10 số-3 số cho chi nhánh'); continue; }
      if (seen.has(taxCode)) { plan.err(r.at, `mã số thuế ${taxCode} lặp lại trong tệp`); continue; }
      seen.add(taxCode);
      const cur = existing.has(taxCode);
      if (!cur && !fresh(plan, r)) continue;
      // The files sent back on 21/11 wrote a request («Đề nghị bỏ không ghi…») in these cells; it must not become a bank name.
      const noAccount = !!r.get('Số tài khoản') && !/^[\d\s.-]+$/.test(r.get('Số tài khoản'));
      if (noAccount) plan.warn(r.at, `«Số tài khoản» = «${r.get('Số tài khoản')}» không phải số tài khoản: để trống ngân hàng và số tài khoản`);
      const data = {
        name: r.get('Tên đối tác'), shortName: r.get('Tên viết tắt'), role: r.get('Vai trò'), address: r.get('Địa chỉ'), representative: r.get('Người đại diện'),
        phone: r.get('Điện thoại'), email: r.get('Email'), bank: noAccount ? '' : r.get('Ngân hàng'), accountNo: noAccount ? '' : r.get('Số tài khoản').replace(/\s/g, ''), branch: r.get('Chi nhánh'),
        profile: r.get('Hồ sơ năng lực (tên tệp gửi kèm)'), note: r.get('Ghi chú'), search: searchText(taxCode, r.get('Tên đối tác'), r.get('Tên viết tắt')),
      };
      if (cur) {
        const kept = keep(r, data, { name: 'Tên đối tác', role: 'Vai trò', bank: 'Ngân hàng', accountNo: 'Số tài khoản', search: 'Tên đối tác' });
        if (noAccount) { delete kept.bank; delete kept.accountNo; }
        plan.update((tx) => tx.partner.update({ where: { taxCode }, data: kept }));
      }
      else plan.create((tx) => tx.partner.create({ data: { taxCode, ...data } }));
    }
  },
};

const CONTRACT_EXTRA = ['Mã số thuế đối tác', 'Mã chi phí', 'Mã gói thầu', 'Nghiệm thu luỹ kế (đồng)', 'Được thanh toán luỹ kế (đồng)', 'Tạm ứng (đồng)', 'Đã khấu trừ tạm ứng (đồng)', 'Bảo hành giữ lại (đồng)'];
const contracts: Loader = {
  perm: ['pm.contracts'],
  count: (p) => p.contract.count(),
  async dump(prisma) {
    const rows = await prisma.contract.findMany({ orderBy: [{ projectCode: 'asc' }, { signedOn: 'asc' }] });
    return rows.map((c) => [c.projectCode, c.number, iso(c.signedOn), KIND_OF[c.kind], c.contractor, x(c.extra, 'Mã số thuế đối tác'), c.name, x(c.extra, 'Mã chi phí'), x(c.extra, 'Mã gói thầu'), PRICE_OF[c.priceType],
      num(c.value), num(c.appendixValue), x(c.extra, 'Nghiệm thu luỹ kế (đồng)'), x(c.extra, 'Được thanh toán luỹ kế (đồng)'), x(c.extra, 'Tạm ứng (đồng)'), x(c.extra, 'Đã khấu trừ tạm ứng (đồng)'), num(c.paid), x(c.extra, 'Bảo hành giữ lại (đồng)'),
      c.status === 'DRAFT' ? null : CSTATUS_OF[c.status], pct(c.advanceRate), pct(c.recoveryRate), pct(c.retentionRate), iso(c.startsOn), iso(c.endsOn), c.note || null]);
  },
  async plan(rows, { prisma, by }, plan) {
    const have = await projectCodes(prisma);
    const all = await prisma.contract.findMany({ select: { id: true, projectCode: true, number: true, name: true, _count: { select: { payments: true } } } });
    const existing = new Map(all.filter((c) => c.number).map((c) => [`${c.projectCode}/${c.number}`, c]));
    const taxCodes = new Set((await prisma.partner.findMany({ select: { taxCode: true } })).map((p) => p.taxCode));
    const seen = new Set<string>();
    for (const r of rows) {
      const project = r.get('Mã dự án'), number = r.get('Số hợp đồng'), key = `${project}/${number}`;
      if (!have.has(project)) { plan.err(r.at, `chưa có dự án ${project}: nạp tệp «01 Dự án» trước`); continue; }
      if (!number) {
        // A contract the app holds without a number cannot be matched by the file; it is edited on its screen.
        if (all.some((c) => c.projectCode === project && !c.number && same(c.name, r.get('Nội dung hợp đồng')))) { plan.unchanged++; plan.warn(r.at, 'hợp đồng chưa có số: bỏ qua, ghi số ở màn Sổ hợp đồng'); }
        else plan.err(r.at, 'thiếu «Số hợp đồng»');
        continue;
      }
      if (seen.has(key)) { plan.err(r.at, `hợp đồng ${number} lặp lại trong tệp`); continue; }
      seen.add(key);
      const cur = existing.get(key);
      if (!cur && !fresh(plan, r)) continue;
      const rate = (h: string) => percentOf(r.get(h));
      const tax = r.get('Mã số thuế đối tác').replace(/\s/g, '');
      if (tax && !taxCodes.has(tax)) plan.warn(r.at, `mã số thuế ${tax} chưa có trong danh sách đối tác`);
      const extra = extraOf(r, CONTRACT_EXTRA);
      const money = { value: moneyOf(r.get('Giá trị hợp đồng (đồng)')) ?? '0', appendixValue: moneyOf(r.get('Giá trị phụ lục (đồng)')), paid: moneyOf(r.get('Đã thanh toán (đồng)')) ?? '0' };
      const data = {
        signedOn: d(dayOf(r.get('Ngày hợp đồng'))), kind: KIND[r.get('Nhóm hợp đồng')] ?? 'OTHER', contractor: r.get('Đối tác'), name: r.get('Nội dung hợp đồng'),
        priceType: PRICE[r.get('Loại giá hợp đồng')] ?? 'LUMP_SUM', status: CSTATUS[r.get('Tình trạng')] ?? 'ACTIVE',
        advanceRate: rate('Tỷ lệ tạm ứng'), recoveryRate: rate('Tỷ lệ thu hồi tạm ứng mỗi đợt'), retentionRate: rate('Tỷ lệ giữ lại bảo hành'),
        startsOn: d(dayOf(r.get('Ngày bắt đầu'))), endsOn: d(dayOf(r.get('Ngày kết thúc'))), note: r.get('Ghi chú'),
        search: searchText(number, r.get('Nội dung hợp đồng'), r.get('Đối tác')),
      };
      if (!cur) { plan.create((tx) => tx.contract.create({ data: { projectCode: project, number, ...data, ...money, extra, createdById: by } })); continue; }
      const kept = keep(r, { ...data, ...money }, {
        signedOn: 'Ngày hợp đồng', kind: 'Nhóm hợp đồng', contractor: 'Đối tác', name: 'Nội dung hợp đồng', priceType: 'Loại giá hợp đồng', status: 'Tình trạng',
        advanceRate: 'Tỷ lệ tạm ứng', recoveryRate: 'Tỷ lệ thu hồi tạm ứng mỗi đợt', retentionRate: 'Tỷ lệ giữ lại bảo hành', startsOn: 'Ngày bắt đầu', endsOn: 'Ngày kết thúc', note: 'Ghi chú',
        search: 'Nội dung hợp đồng', value: 'Giá trị hợp đồng (đồng)', appendixValue: 'Giá trị phụ lục (đồng)', paid: 'Đã thanh toán (đồng)',
      });
      if (cur._count.payments && (kept.value !== undefined || kept.paid !== undefined || kept.appendixValue !== undefined)) {
        // Its figures now come from the claims made in the app; the opening ones from the file would count twice.
        plan.warn(r.at, `hợp đồng ${number} đã có đợt thanh toán trong hệ thống: giữ nguyên giá trị và số đã thanh toán`);
        delete kept.value; delete kept.paid; delete kept.appendixValue;
      }
      plan.update(async (tx) => tx.contract.update({ where: { id: cur.id }, data: { ...kept, extra: merged((await tx.contract.findUnique({ where: { id: cur.id }, select: { extra: true } }))?.extra, extra) } }));
    }
  },
};

const budgets: Loader = {
  perm: ['fin.budget'],
  count: (p) => p.budgetLine.count({ where: { scope: 'PROJECT' } }),
  async dump(prisma) {
    const rows = await prisma.budgetLine.findMany({ where: { scope: 'PROJECT' }, orderBy: [{ projectCode: 'asc' }, { sortOrder: 'asc' }, { name: 'asc' }] });
    return rows.map((b) => [b.projectCode, x(b.extra, 'Mã gói thầu') ?? b.lotCode, label('Nhóm chi phí', b.costGroupCode), b.name, num(b.amount), x(b.extra, 'Đã chi luỹ kế theo MISA (đồng)'), x(b.extra, 'Căn cứ (số quyết định, tệp G8)'), x(b.extra, 'Ghi chú')]);
  },
  async plan(rows, { prisma }, plan) {
    const have = await projectCodes(prisma);
    const lots = new Set((await prisma.lot.findMany({ select: { projectCode: true, code: true } })).map((l) => `${l.projectCode}/${l.code}`));
    const lines = await prisma.budgetLine.findMany({ where: { scope: 'PROJECT' }, select: { id: true, projectCode: true, costGroupCode: true, name: true, amount: true, pendingAmount: true } });
    for (const r of rows) {
      const project = r.get('Mã dự án'), group = codeOf(r.get('Nhóm chi phí')), name = r.get('Nội dung'), pkg = r.get('Mã gói thầu');
      const amount = moneyOf(r.get('Ngân sách duyệt (đồng)'));
      if (!have.has(project)) { plan.err(r.at, `chưa có dự án ${project}: nạp tệp «01 Dự án» trước`); continue; }
      const cur = lines.find((l) => l.projectCode === project && l.costGroupCode === group && same(l.name, name));
      if (!cur && !fresh(plan, r)) continue;
      const extra = extraOf(r, ['Mã gói thầu', 'Đã chi luỹ kế theo MISA (đồng)', 'Căn cứ (số quyết định, tệp G8)', 'Ghi chú']);
      if (!cur) {
        const lotCode = pkg && lots.has(`${project}/${pkg}`) ? pkg : null;
        plan.create((tx) => tx.budgetLine.create({ data: { scope: 'PROJECT', projectCode: project, lotCode, costGroupCode: group, name, amount: amount!, approvedAt: new Date(), extra } }));
      } else if (amount && cur.amount.toFixed(0) !== amount) {
        // Raising or cutting an approved line goes through «Trình điều chỉnh» and its approval, not a file.
        plan.err(r.at, `dòng «${name}» đã có với ${Number(cur.amount).toLocaleString('vi-VN')} đ; đổi số tiền ở màn Ngân sách (trình điều chỉnh)`);
      } else if (cur.pendingAmount !== null) plan.err(r.at, `dòng «${name}» đang chờ duyệt điều chỉnh`);
      else plan.update(async (tx) => tx.budgetLine.update({ where: { id: cur.id }, data: { extra: merged((await tx.budgetLine.findUnique({ where: { id: cur.id }, select: { extra: true } }))?.extra, extra) } }));
    }
  },
};

const milestones: Loader = {
  perm: ['pm.plan.edit'],
  count: (p) => p.scheduleTask.count({ where: { milestone: true } }),
  async dump(prisma) {
    const rows = await prisma.scheduleTask.findMany({ where: { milestone: true }, orderBy: [{ projectCode: 'asc' }, { endsOn: 'asc' }] });
    return rows.map((t) => [t.projectCode, t.packageCode ?? t.workCode, t.name, iso(t.constraintOn ?? t.endsOn), t.actualFinish ? 'Có' : 'Không', iso(t.actualFinish), null, t.stateNote]);
  },
  async plan(rows, { prisma }, plan) {
    const have = await projectCodes(prisma);
    const workSet = new Set((await prisma.work.findMany({ select: { code: true } })).map((w) => w.code));
    const pkgWork = new Map((await prisma.package.findMany({ select: { code: true, workCode: true } })).map((p) => [p.code, p.workCode]));
    const tasks = await prisma.scheduleTask.findMany({ where: { milestone: true }, select: { id: true, projectCode: true, name: true, workCode: true, packageCode: true, endsOn: true, constraintOn: true } });
    for (const r of rows) {
      const project = r.get('Mã dự án'), code = r.get('Mã công trình hoặc gói thầu'), name = r.get('Tên mốc');
      const planned = dayOf(r.get('Ngày kế hoạch')), on = dayOf(r.get('Ngày đạt thực tế'));
      let reached = r.get('Đã đạt') === 'Có';
      if (!have.has(project)) { plan.err(r.at, `chưa có dự án ${project}`); continue; }
      const packageCode = pkgWork.has(code) ? code : null;
      const workCode = packageCode ? pkgWork.get(code)! : workSet.has(code) ? code : null;
      if (code && !workCode) { plan.err(r.at, `không có công trình hay gói thầu ${code}`); continue; }
      if (reached && !on) { plan.warn(r.at, 'mốc ghi «Đã đạt: Có» nhưng chưa có «Ngày đạt thực tế»: lưu là chưa đạt'); reached = false; }
      const share = percentOf(r.get('% hoàn thành hiện tại'));
      const note = [r.get('Ghi chú'), share !== null && !Number.isNaN(share) ? `Hoàn thành ${share}% tại ngày nạp` : ''].filter(Boolean).join(' · ') || null;
      const data = { constraintOn: d(planned), actualStart: reached ? d(on) : null, actualFinish: reached ? d(on) : null, progress: reached ? 100 : 0, stateNote: note };
      const cur = tasks.filter((t) => t.projectCode === project && same(t.name, name)).find((t, _, all) => all.length === 1 || (t.packageCode ?? t.workCode) === (code || null));
      if (!cur && !fresh(plan, r)) continue;
      plan.projects.add(project);
      if (cur) {
        const kept: Partial<typeof data> = keep(r, data, { constraintOn: 'Ngày kế hoạch', stateNote: 'Ghi chú' });
        if (!r.get('Đã đạt')) { delete kept.actualStart; delete kept.actualFinish; delete kept.progress; }
        // The date a download shows for a milestone driven by links is computed; reloading it must not pin it there.
        if (!cur.constraintOn && planned === iso(cur.endsOn)) delete kept.constraintOn;
        if (share !== null && kept.stateNote === undefined) kept.stateNote = note;
        plan.update((tx) => tx.scheduleTask.update({ where: { id: cur.id }, data: kept }));
      }
      else plan.create((tx) => tx.scheduleTask.create({ data: { projectCode: project, track: code ? 'CONSTRUCTION' : 'MANAGEMENT', name, milestone: true, duration: 0, workCode, packageCode, ...data } }));
    }
  },
};

const legal: Loader = {
  perm: ['pm.legal'],
  count: (p) => p.legalDocument.count(),
  async dump(prisma) {
    const rows = await prisma.legalDocument.findMany({ orderBy: [{ projectCode: 'asc' }, { sortOrder: 'asc' }, { issuedOn: 'asc' }] });
    return rows.map((l) => [l.projectCode, l.title, l.issuer || null, l.status || null, iso(l.issuedOn), l.number || null, x(l.extra, 'Hạn dự kiến (thủ tục đang làm)'), x(l.extra, 'Vị trí phụ trách'), x(l.extra, 'Ghi chú')]);
  },
  async plan(rows, { prisma }, plan) {
    const have = await projectCodes(prisma);
    const seats = new Set((await prisma.position.findMany({ select: { code: true } })).map((s) => s.code));
    const docs: { id: string; projectCode: string; title: string; number?: string | null }[] = await prisma.legalDocument.findMany({ select: { id: true, projectCode: true, title: true, number: true } });
    const steps = await prisma.scheduleTask.findMany({ where: { track: 'LEGAL', actualFinish: null, children: { none: {} } }, select: { id: true, projectCode: true, name: true } });
    for (const r of rows) {
      const project = r.get('Mã dự án'), status = r.get('Trạng thái'), done = dayOf(r.get('Ngày xong'));
      if (!have.has(project)) { plan.err(r.at, `chưa có dự án ${project}`); continue; }
      const seat = r.get('Vị trí phụ trách');
      if (seat && !seats.has(seatOf(seat))) { plan.err(r.at, `không có vị trí ${seatOf(seat)}`); continue; }
      if (status === 'Đã xong' && !done) plan.warn(r.at, 'thủ tục đã xong nhưng chưa ghi «Ngày xong»');
      const extra = extraOf(r, ['Hạn dự kiến (thủ tục đang làm)', 'Vị trí phụ trách', 'Ghi chú']);
      if (extra['Hạn dự kiến (thủ tục đang làm)']) extra['Hạn dự kiến (thủ tục đang làm)'] = dayOf(extra['Hạn dự kiến (thủ tục đang làm)'])!;
      const due = extra['Hạn dự kiến (thủ tục đang làm)'];
      const data = { issuer: r.get('Cơ quan giải quyết'), status, issuedOn: d(done), number: r.get('Số văn bản kết quả'), dateText: status === 'Đang làm' && due ? `Hạn ${due.split('-').reverse().join('/')}` : '' };
      let title = r.get('Thủ tục');
      // The same procedure done again (another round, another result number) is a separate document, told apart by its number.
      const again = docs.find((x) => x.projectCode === project && same(x.title, title));
      if (again?.number && data.number && again.number !== data.number) title = `${title} (${data.number})`;
      const cur = docs.find((x) => x.projectCode === project && same(x.title, title));
      if (!cur && !fresh(plan, r)) continue;
      if (cur?.id) {
        const kept = keep(r, data, { issuer: 'Cơ quan giải quyết', status: 'Trạng thái', issuedOn: 'Ngày xong', number: 'Số văn bản kết quả', dateText: 'Hạn dự kiến (thủ tục đang làm)' });
        plan.update(async (tx) => tx.legalDocument.update({ where: { id: cur.id }, data: { ...kept, extra: merged((await tx.legalDocument.findUnique({ where: { id: cur.id }, select: { extra: true } }))?.extra, extra) } }));
      } else if (cur) { plan.err(r.at, `thủ tục «${title}» lặp lại trong tệp`); continue; }
      else { docs.push({ id: '', projectCode: project, title, number: data.number }); plan.create((tx) => tx.legalDocument.create({ data: { projectCode: project, title, ...data, extra } })); }
      // The step of the legal roadmap with the same name is marked done, so the plan stops waiting on it.
      const step = status === 'Đã xong' && done ? steps.find((s) => s.projectCode === project && same(s.name, title)) : null;
      if (step) { plan.projects.add(project); plan.writes.push((tx) => tx.scheduleTask.update({ where: { id: step.id }, data: { actualFinish: d(done), progress: 100 } })); }
    }
  },
};

const loans: Loader = {
  perm: ['fin.cash'],
  count: (p) => p.termLoan.count(),
  async dump(prisma) {
    const [rows, ents] = await Promise.all([prisma.termLoan.findMany({ orderBy: { maturesOn: 'asc' } }), prisma.legalEntity.findMany({ select: { code: true, name: true } })]);
    return rows.map((l) => [entityLabel(ents.find((e) => e.code === l.entityCode)) ?? l.entityCode, l.bank, l.number, iso(l.signedOn), iso(l.drawnOn), iso(l.maturesOn), num(l.credit), num(l.principal), pct(l.rate), l.projectCode, l.note || null]);
  },
  async plan(rows, { prisma }, plan) {
    const entity = await entities(prisma);
    const have = await projectCodes(prisma);
    const existing = new Map((await prisma.termLoan.findMany({ select: { id: true, number: true, _count: { select: { installments: true } } } })).map((l) => [l.number, l]));
    for (const r of rows) {
      const number = r.get('Số hợp đồng vay'), project = r.get('Mã dự án') || null;
      const e = entity(r.get('Pháp nhân vay'));
      const credit = moneyOf(r.get('Hạn mức (đồng)')), principal = moneyOf(r.get('Dư nợ tại ngày chốt (đồng)'));
      const cur = existing.get(number);
      if (!cur && !fresh(plan, r)) continue;
      const problems = [r.get('Pháp nhân vay') && !e && `không có pháp nhân «${r.get('Pháp nhân vay')}»`, project && !have.has(project) && `chưa có dự án ${project}`, credit && principal && BigInt(principal) > BigInt(credit) && 'dư nợ lớn hơn hạn mức'].filter(Boolean) as string[];
      if (problems.length) { plan.err(r.at, problems.join('; ')); continue; }
      const rate = percentOf(r.get('Lãi suất (%/năm)'));
      const data = { entityCode: e?.code ?? null, bank: r.get('Ngân hàng'), signedOn: d(dayOf(r.get('Ngày ký'))), drawnOn: d(dayOf(r.get('Ngày giải ngân'))), maturesOn: d(dayOf(r.get('Ngày đáo hạn'))), credit, rate: rate === null ? null : String(rate), projectCode: project, note: r.get('Ghi chú') };
      if (!cur) { plan.create((tx) => tx.termLoan.create({ data: { number, ...data, credit: credit!, principal: principal! } })); continue; }
      const kept = keep(r, { ...data, principal }, { entityCode: 'Pháp nhân vay', bank: 'Ngân hàng', signedOn: 'Ngày ký', drawnOn: 'Ngày giải ngân', maturesOn: 'Ngày đáo hạn', credit: 'Hạn mức (đồng)', rate: 'Lãi suất (%/năm)', projectCode: 'Mã dự án', note: 'Ghi chú', principal: 'Dư nợ tại ngày chốt (đồng)' });
      if (cur._count.installments && kept.principal !== undefined) {
        plan.warn(r.at, `hợp đồng vay ${number} đã có lịch trả nợ: giữ nguyên số tiền vay`);
        delete kept.principal;
      }
      plan.update((tx) => tx.termLoan.update({ where: { id: cur.id }, data: { ...kept, credit: kept.credit ?? undefined, principal: kept.principal ?? undefined } }));
    }
  },
};

const guarantees: Loader = {
  perm: ['fin.cash'],
  count: (p) => p.guarantee.count(),
  async dump(prisma) {
    const rows = await prisma.guarantee.findMany({ orderBy: { expiresOn: 'asc' } });
    const numbers = new Map((await prisma.contract.findMany({ where: { id: { in: rows.flatMap((g) => g.contractId ?? []) } }, select: { id: true, number: true } })).map((c) => [c.id, c.number]));
    return rows.map((g) => [GUARANTEE_OF[g.kind], g.number, g.bank, g.party, num(g.amount), iso(g.issuedOn), iso(g.expiresOn), (g.contractId && numbers.get(g.contractId)) || x(g.extra, 'Số hợp đồng liên quan'), g.projectCode, g.note || null]);
  },
  async plan(rows, { prisma }, plan) {
    const have = await projectCodes(prisma);
    const contractsList = await prisma.contract.findMany({ select: { id: true, projectCode: true, number: true } });
    const existing = new Map((await prisma.guarantee.findMany({ select: { id: true, bank: true, number: true } })).map((g) => [`${g.bank}/${g.number}`, g.id]));
    for (const r of rows) {
      const project = r.get('Mã dự án') || null, ref = r.get('Số hợp đồng liên quan');
      if (project && !have.has(project)) { plan.err(r.at, `chưa có dự án ${project}`); continue; }
      const contract = ref ? contractsList.find((c) => c.number === ref && (!project || c.projectCode === project)) : null;
      if (ref && !contract) plan.warn(r.at, `không thấy hợp đồng ${ref} trong sổ hợp đồng; vẫn lưu số hợp đồng`);
      const data = { kind: GUARANTEE[r.get('Loại bảo lãnh')]!, party: r.get('Bên liên quan'), amount: moneyOf(r.get('Số tiền (đồng)'))!, issuedOn: d(dayOf(r.get('Ngày phát hành'))), expiresOn: d(dayOf(r.get('Ngày hết hạn')))!, contractId: contract?.id ?? null, projectCode: project ?? contract?.projectCode ?? null, note: r.get('Ghi chú'), extra: extraOf(r, ['Số hợp đồng liên quan']) };
      const bank = r.get('Ngân hàng phát hành'), number = r.get('Số bảo lãnh'), id = existing.get(`${bank}/${number}`);
      if (!id && !fresh(plan, r)) continue;
      if (id) plan.update((tx) => tx.guarantee.update({ where: { id }, data: keep(r, data, { kind: 'Loại bảo lãnh', party: 'Bên liên quan', amount: 'Số tiền (đồng)', issuedOn: 'Ngày phát hành', expiresOn: 'Ngày hết hạn', contractId: 'Số hợp đồng liên quan', projectCode: 'Mã dự án', note: 'Ghi chú', extra: 'Số hợp đồng liên quan' }) }));
      else { existing.set(`${bank}/${number}`, 'new'); plan.create((tx) => tx.guarantee.create({ data: { bank, number, ...data } })); }
    }
  },
};

/** Advances the accountant carries over are paid and waiting to be settled; they are marked by this voucher. */
export const OPENING_VOUCHER = 'Số dư đầu kỳ';
const advances: Loader = {
  perm: ['fin.pay'],
  count: (p) => p.spendRequest.count({ where: { kind: 'ADVANCE', status: { in: ['PAID', 'PAID_PART'] }, settlements: { none: {} } } }),
  async dump(prisma) {
    const rows = await prisma.spendRequest.findMany({ where: { kind: 'ADVANCE', status: { in: ['PAID', 'PAID_PART'] }, settlements: { none: {} } }, orderBy: { dueOn: 'asc' } });
    return rows.map((s) => [s.payee, null, s.projectCode, s.purpose, iso(s.dueOn), num(s.paidAmount), iso(s.settleBy), null]);
  },
  async plan(rows, { prisma, by }, plan) {
    const have = await projectCodes(prisma);
    const seats = new Set((await prisma.position.findMany({ select: { code: true } })).map((s) => s.code));
    const open = await prisma.spendRequest.findMany({ where: { kind: 'ADVANCE' }, select: { payee: true, purpose: true, amount: true, dueOn: true } });
    const year = vnDay(new Date()).slice(0, 4);
    let next = nextNumber(await prisma.spendRequest.findFirst({ where: { code: { startsWith: `DNC-${year}-` } }, orderBy: { code: 'desc' }, select: { code: true } }), `DNC-${year}-`);
    for (const r of rows) {
      if (!fresh(plan, r)) continue;
      const project = r.get('Mã dự án') || null, seat = r.get('Vị trí');
      if (project && !have.has(project)) { plan.err(r.at, `chưa có dự án ${project}`); continue; }
      if (seat && !seats.has(seatOf(seat))) { plan.err(r.at, `không có vị trí ${seatOf(seat)}`); continue; }
      const payee = r.get('Họ tên'), purpose = [r.get('Nội dung tạm ứng'), r.get('Ghi chú')].filter(Boolean).join(' · ');
      const amount = moneyOf(r.get('Số tiền còn treo (đồng)'))!, on = dayOf(r.get('Ngày tạm ứng'))!;
      if (open.some((s) => same(s.payee, payee) && same(s.purpose, purpose) && s.amount.toFixed(0) === amount && iso(s.dueOn) === on)) { plan.unchanged++; continue; }
      const code = `DNC-${year}-${String(next++).padStart(4, '0')}`;
      plan.create((tx) => tx.spendRequest.create({ data: {
        code, kind: 'ADVANCE', projectCode: project, payee, purpose, amount, dueOn: d(on)!, settleBy: d(dayOf(r.get('Hạn hoàn ứng'))), status: 'PAID', paidAmount: amount, createdById: by,
        search: searchText(code, payee, purpose), payments: { create: { paidOn: d(on)!, amount, voucherNo: OPENING_VOUCHER, createdById: by } },
      } }));
    }
  },
};

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const usernameOf = (email: string) => email.toLowerCase().split('@')[0]!.replace(/[^a-z0-9._-]/g, '').slice(0, 50);
const people: Loader = {
  perm: ['system.positions', 'system.accounts'],
  skip: (r) => !r.get('Họ tên') && !r.get('Email'),
  count: (p) => p.positionHolder.count({ where: { OR: [{ endsOn: null }, { endsOn: { gte: new Date(vnDay(new Date())) } }] } }),
  async dump(prisma) {
    const today = new Date(vnDay(new Date()));
    const [seats, holders] = await Promise.all([
      prisma.position.findMany({ where: { active: true }, orderBy: [{ sortOrder: 'asc' }, { code: 'asc' }], select: { code: true, title: true } }),
      prisma.positionHolder.findMany({ where: { OR: [{ endsOn: null }, { endsOn: { gte: today } }] }, include: { user: { select: { id: true, fullName: true, email: true, phone: true } } }, orderBy: { startsOn: 'asc' } }),
    ]);
    const seatsPerUser = new Map<string, number>();
    for (const h of holders) seatsPerUser.set(h.userId, (seatsPerUser.get(h.userId) ?? 0) + 1);
    return seats.flatMap((s) => {
      const mine = holders.filter((h) => h.positionCode === s.code);
      const seat = `${s.code} – ${s.title}`;
      return mine.length ? mine.map((h): Cell[] => [seat, h.user.fullName, h.user.email, h.user.phone, iso(h.startsOn), h.projectCode, (seatsPerUser.get(h.userId) ?? 0) > 1 ? 'Có' : 'Không', null]) : [[seat]];
    });
  },
  async plan(rows, { prisma }, plan) {
    const today = new Date(vnDay(new Date()));
    const have = await projectCodes(prisma);
    const seats = new Set((await prisma.position.findMany({ select: { code: true } })).map((s) => s.code));
    const users = await prisma.user.findMany({ select: { id: true, username: true, email: true, fullName: true } });
    const holders = await prisma.positionHolder.findMany({ where: { OR: [{ endsOn: null }, { endsOn: { gte: today } }] }, select: { positionCode: true, userId: true, projectCode: true, user: { select: { fullName: true } } } });
    // One person on several rows (kiêm nhiệm) gets one account: the first row's write creates it, the others reuse it.
    const made = new Map<string, Promise<string>>();
    for (const r of rows) {
      const seat = seatOf(r.get('Vị trí')), email = r.get('Email').toLowerCase(), name = r.get('Họ tên');
      // A holder whose account has no email yet comes back from a download that way; matched by name, left alone.
      if (!email && holders.some((h) => h.positionCode === seat && same(h.user.fullName, name))) { plan.unchanged++; continue; }
      if (!fresh(plan, r)) continue;
      if (!seats.has(seat)) { plan.err(r.at, `không có vị trí ${seat}`); continue; }
      if (!EMAIL.test(email)) { plan.err(r.at, `email «${r.get('Email')}» không đúng dạng`); continue; }
      const scopes = r.get('Dự án phụ trách') ? r.get('Dự án phụ trách').split(/[\s,;]+/).filter(Boolean) : [null];
      const unknown = scopes.filter((s) => s && !have.has(s));
      if (unknown.length) { plan.err(r.at, `chưa có dự án ${unknown.join(', ')}`); continue; }
      const user = users.find((u) => u.email?.toLowerCase() === email);
      const username = usernameOf(email);
      if (!user && users.some((u) => u.username === username)) { plan.err(r.at, `tên đăng nhập ${username} đã thuộc người khác; sửa email hoặc tạo tài khoản ở màn Tài khoản`); continue; }
      if (!user && !made.has(email)) plan.warn(r.at, `tạo tài khoản mới «${username}» cho ${name}; đặt mật khẩu ở màn Tài khoản rồi gửi cho người dùng`);
      const userId = (tx: Tx) => {
        if (user) return Promise.resolve(user.id);
        if (!made.has(email)) made.set(email, (async () => {
          const employeeCode = await nextEmployeeCode(tx);
          return (await tx.user.create({ data: { username, fullName: name, email, employeeCode, phone: r.get('Điện thoại') || null, passwordHash: await bcrypt.hash(randomBytes(24).toString('base64url'), 10), mustChangePassword: true, search: searchText(username, name, employeeCode) } })).id;
        })());
        return made.get(email)!;
      };
      for (const projectCode of scopes) {
        const held = holders.filter((h) => h.positionCode === seat && (h.projectCode ?? null) === projectCode);
        if (user && held.some((h) => h.userId === user.id)) { plan.unchanged++; continue; }
        const others = held.filter((h) => h.userId !== user?.id);
        if (others.length) plan.warn(r.at, `${seat}${projectCode ? ` dự án ${projectCode}` : ''} đang do ${others.map((h) => h.user.fullName).join(', ')} giữ; thêm ${name} cùng giữ, người cũ thôi giữ thì kết thúc ở màn Vị trí`);
        plan.create(async (tx) => tx.positionHolder.create({ data: { positionCode: seat, userId: await userId(tx), startsOn: d(dayOf(r.get('Từ ngày')))!, projectCode } }));
      }
    }
  },
};

const LABOUR = invert(CONTRACT_KIND) as Record<string, LabourContractKind>;
const RECORD_COLS = {
  birthDate: 'Ngày sinh', gender: 'Giới tính', idNumber: 'Số CCCD', idIssuedOn: 'Ngày cấp CCCD', idIssuedBy: 'Nơi cấp CCCD', address: 'Địa chỉ',
  education: 'Trình độ', joinedOn: 'Ngày vào làm', probationUntil: 'Thử việc đến', socialInsuranceNo: 'Số sổ BHXH',
} as const;
const DATES = new Set(['birthDate', 'idIssuedOn', 'joinedOn', 'probationUntil']);

/**
 * «18 Hồ sơ nhân sự»: one row per person, found by employee code or email. A person with no account yet gets one
 * (signing in comes later, from the Accounts screen), because a staff list often holds people who never use the app.
 * Blank cells are skipped, never treated as errors: the file is filled in over time.
 */
const staffFiles: Loader = {
  perm: ['ops.staff'],
  count: (p) => p.employeeRecord.count(),
  async dump(prisma) {
    const [records, contracts] = await Promise.all([prisma.employeeRecord.findMany(), prisma.labourContract.findMany({ orderBy: { startsOn: 'desc' } })]);
    const people = new Map((await prisma.user.findMany({ where: { id: { in: records.map((r) => r.userId) } }, select: { id: true, employeeCode: true, email: true, fullName: true, phone: true } })).map((u) => [u.id, u]));
    const pay = new Map((await prisma.payProfile.findMany({ where: { userId: { in: records.map((r) => r.userId) } } })).map((p) => [p.userId, p]));
    return records.sort((a, b) => (people.get(a.userId)?.employeeCode ?? '').localeCompare(people.get(b.userId)?.employeeCode ?? '')).map((r): Cell[] => {
      const c = contracts.find((k) => k.userId === r.userId), u = people.get(r.userId);
      return [u?.employeeCode ?? null, u?.email ?? null, u?.fullName ?? null, iso(r.birthDate), r.gender || null, r.idNumber || null, iso(r.idIssuedOn), r.idIssuedBy || null, r.address || null, r.education || null,
        iso(r.joinedOn), iso(r.probationUntil), r.socialInsuranceNo || null, c ? CONTRACT_KIND[c.kind] : null, c?.number || null, iso(c?.signedOn), iso(c?.startsOn), iso(c?.endsOn),
        u?.phone || null, pay.get(r.userId)?.taxCode || null, pay.get(r.userId)?.bankName || null, pay.get(r.userId)?.bankAccount || null, pay.has(r.userId) ? String(pay.get(r.userId)!.dependants) : null];
    });
  },
  async plan(rows, { prisma, by }, plan) {
    const users = await prisma.user.findMany({ select: { id: true, employeeCode: true, email: true, fullName: true } });
    const records = new Map((await prisma.employeeRecord.findMany()).map((r) => [r.userId, r]));
    const contracts = await prisma.labourContract.findMany({ select: { userId: true, number: true, startsOn: true } });
    const pay = new Map((await prisma.payProfile.findMany({ select: { userId: true, taxCode: true, bankName: true, bankAccount: true, dependants: true } })).map((p) => [p.userId, p]));
    const taken = new Set(users.flatMap((u) => [u.employeeCode?.toUpperCase()]).filter(Boolean));
    const names = new Set((await prisma.user.findMany({ select: { username: true } })).map((u) => u.username));
    for (const r of rows) {
      const code = r.get('Mã NV').toUpperCase(), email = r.get('Email').toLowerCase(), name = r.get('Họ tên');
      // A staff list may carry another system's codes and no email; a name that only one account has is that person.
      const byName = users.filter((u) => fold(u.fullName) === fold(name));
      const found = users.find((u) => (code && u.employeeCode?.toUpperCase() === code) || (email && u.email?.toLowerCase() === email)) ?? (byName.length === 1 ? byName[0] : undefined);
      if (found && byName[0] === found && !(code && found.employeeCode?.toUpperCase() === code) && !(email && found.email?.toLowerCase() === email)) plan.warn(r.at, `nhận ${name} là tài khoản có sẵn cùng họ tên (mã ${found.employeeCode ?? 'chưa có'})`);
      if (!fresh(plan, r)) continue;
      let user: { id: string } | ((tx: Tx) => Promise<string>);
      if (found) user = found;
      else {
        if (email && !EMAIL.test(email)) { plan.err(r.at, `email «${r.get('Email')}» không đúng dạng`); continue; }
        const username = (email ? usernameOf(email) : code.toLowerCase() || fold(name).replace(/[^a-z0-9]+/g, '.').replace(/^\.|\.$/g, '')).slice(0, 50);
        if (!username || names.has(username)) { plan.err(r.at, `tên đăng nhập «${username}» đã có người dùng; ghi Mã NV hoặc Email khác`); continue; }
        names.add(username);
        if (code) taken.add(code);
        plan.warn(r.at, `tạo tài khoản «${username}» cho ${name}; đặt mật khẩu ở màn Tài khoản khi người này cần đăng nhập`);
        let made: Promise<string> | undefined;
        user = (tx: Tx) => (made ??= (async () => {
          const employeeCode = code || (await nextEmployeeCode(tx));
          return (await tx.user.create({ data: { username, fullName: name, email: email || null, employeeCode, phone: r.get('Điện thoại') || null, passwordHash: await bcrypt.hash(randomBytes(24).toString('base64url'), 10), mustChangePassword: true, search: searchText(username, name, employeeCode) } })).id;
        })());
      }
      const idOf = (tx: Tx) => (typeof user === 'function' ? user(tx) : Promise.resolve(user.id));
      const known = typeof user === 'function' ? null : user.id;
      const cur = known ? records.get(known) ?? null : null;
      const before = recordValues(cur);
      const after = { ...(before ?? Object.fromEntries(Object.keys(RECORD_COLS).map((k) => [k, '']))) } as Record<string, string | null>;
      for (const [f, h] of Object.entries(RECORD_COLS)) if (r.get(h)) after[f] = DATES.has(f) ? dayOf(r.get(h)) : r.get(h);
      const changes = changesOf(before, { ...before!, ...after } as never);
      if (changes.length) {
        const data = Object.fromEntries(Object.keys(RECORD_COLS).map((f) => [f, DATES.has(f) ? d(after[f] || null) : after[f] ?? ''])) as Prisma.EmployeeRecordUncheckedCreateInput;
        const write = async (tx: Tx) => {
          const userId = await idOf(tx);
          await tx.employeeRecord.upsert({ where: { userId }, create: { ...data, userId }, update: data });
          await tx.employeeRevision.create({ data: { userId, byId: by, reason: 'Nạp từ Excel (mẫu 18)', changes } });
        };
        if (cur) plan.update(write); else plan.create(write);
      } else if (!known) plan.create(idOf);
      else plan.unchanged++;
      // Tax code, bank and dependants belong to the pay profile, which needs a grade only HR can choose: filled when the
      // profile exists, otherwise kept for when it is made.
      const money = { taxCode: r.get('Mã số thuế'), bankName: r.get('Ngân hàng'), bankAccount: r.get('Số tài khoản'), dependants: r.get('Số người phụ thuộc') };
      if (Object.values(money).some(Boolean)) {
        const p = known ? pay.get(known) : undefined;
        if (!p) plan.warn(r.at, 'chưa có hồ sơ lương: mã số thuế, ngân hàng, người phụ thuộc điền khi lập hồ sơ lương');
        else {
          const data = { ...(money.taxCode && { taxCode: money.taxCode }), ...(money.bankName && { bankName: money.bankName }), ...(money.bankAccount && { bankAccount: money.bankAccount }), ...(money.dependants && { dependants: Number(money.dependants) || 0 }) };
          if (Object.entries(data).some(([k, v]) => (p as Record<string, unknown>)[k] !== v)) plan.update((tx) => tx.payProfile.update({ where: { userId: p.userId }, data }));
        }
      }
      const kind = r.get('Loại hợp đồng');
      if (!kind) continue;
      const startsOn = dayOf(r.get('Hợp đồng từ ngày')), signedOn = dayOf(r.get('Ngày ký hợp đồng')) ?? startsOn;
      // A contract missing its dates waits for them; the person's file is still loaded.
      if (!startsOn) { plan.warn(r.at, 'chưa nạp hợp đồng: thiếu «Hợp đồng từ ngày»'); continue; }
      const endsOn = LABOUR[kind] === 'INDEFINITE' ? null : dayOf(r.get('Hợp đồng đến ngày'));
      if (LABOUR[kind] !== 'INDEFINITE' && !endsOn) { plan.warn(r.at, `chưa nạp hợp đồng ${kind.toLowerCase()}: thiếu «Hợp đồng đến ngày»`); continue; }
      if (known && contracts.some((c) => c.userId === known && iso(c.startsOn) === startsOn && c.number === r.get('Số hợp đồng'))) continue;
      plan.create(async (tx) => tx.labourContract.create({ data: { userId: await idOf(tx), kind: LABOUR[kind]!, number: r.get('Số hợp đồng'), signedOn: d(signedOn)!, startsOn: d(startsOn)!, endsOn: d(endsOn ?? null) } }));
    }
  },
};

const delegations: Loader = {
  perm: ['system.delegations'],
  count: (p) => p.delegation.count({ where: { revokedAt: null, endsAt: { gte: new Date() } } }),
  async dump(prisma) {
    const rows = await prisma.delegation.findMany({ where: { revokedAt: null, endsAt: { gte: new Date() } }, include: { position: { select: { title: true } }, toUser: { select: { fullName: true, email: true } } }, orderBy: { startsAt: 'asc' } });
    return rows.map((g) => [`${g.positionCode} – ${g.position.title}`, g.toUser.fullName, g.toUser.email, vnDay(g.startsAt), vnDay(g.endsAt) === OPEN_END ? null : vnDay(g.endsAt), num(g.maxAmount), g.reason, null]);
  },
  async plan(rows, { prisma, by }, plan) {
    const seats = new Set((await prisma.position.findMany({ select: { code: true } })).map((s) => s.code));
    const users = await prisma.user.findMany({ where: { email: { not: null } }, select: { id: true, email: true } });
    const current = await prisma.delegation.findMany({ where: { revokedAt: null }, select: { id: true, positionCode: true, toUserId: true, startsAt: true } });
    for (const r of rows) {
      if (!fresh(plan, r)) continue;
      const seat = seatOf(r.get('Vị trí uỷ quyền')), email = r.get('Email người được uỷ quyền').toLowerCase();
      const from = dayOf(r.get('Từ ngày'))!, to = dayOf(r.get('Đến ngày')) ?? OPEN_END;
      const user = users.find((u) => u.email!.toLowerCase() === email);
      const problems = [!seats.has(seat) && `không có vị trí ${seat}`, !user && `chưa có tài khoản email ${email}: nạp tệp «13 Nhân sự» trước`, to < from && '«Đến ngày» trước «Từ ngày»'].filter(Boolean) as string[];
      if (problems.length) { plan.err(r.at, problems.join('; ')); continue; }
      const startsAt = new Date(`${from}T00:00:00+07:00`);
      const data = { endsAt: new Date(`${to}T23:59:59+07:00`), maxAmount: moneyOf(r.get('Hạn mức (đồng)')), reason: [r.get('Phạm vi, số văn bản uỷ quyền'), r.get('Ghi chú')].filter(Boolean).join(' · ') };
      const cur = current.find((g) => g.positionCode === seat && g.toUserId === user!.id && g.startsAt.getTime() === startsAt.getTime());
      if (cur) plan.update((tx) => tx.delegation.update({ where: { id: cur.id }, data }));
      else plan.create((tx) => tx.delegation.create({ data: { positionCode: seat, toUserId: user!.id, startsAt, ...data, createdBy: by } }));
    }
  },
};

const accounts: Loader = {
  perm: ['fin.cash'],
  count: (p) => p.projectAccount.count(),
  async dump(prisma) {
    return (await prisma.projectAccount.findMany({ orderBy: [{ projectCode: 'asc' }, { bank: 'asc' }] })).map((a) => [a.projectCode, a.owner, a.bank, a.number, a.branch || null, a.purpose || null, a.note || null]);
  },
  async plan(rows, { prisma }, plan) {
    const have = await projectCodes(prisma);
    const entities = new Map((await prisma.legalEntity.findMany({ select: { code: true } })).map((e) => [e.code, e.code]));
    const existing = new Map((await prisma.projectAccount.findMany({ select: { id: true, bank: true, number: true } })).map((a) => [`${a.bank}/${a.number}`, a.id]));
    for (const r of rows) {
      const project = r.get('Mã dự án'), bank = r.get('Ngân hàng'), number = r.get('Số tài khoản').replace(/\s/g, '');
      if (project && !have.has(project)) { plan.err(r.at, `chưa có dự án ${project}`); continue; }
      const owner = r.get('Pháp nhân chủ tài khoản');
      const entityCode = entities.get(owner.split(/\s+[–-]\s+/)[0].trim()) ?? null;
      if (!project && !entityCode) { plan.err(r.at, 'cần mã dự án hoặc pháp nhân có trong danh mục'); continue; }
      const data = { projectCode: project || null, entityCode, owner, branch: r.get('Chi nhánh'), purpose: r.get('Mục đích'), note: r.get('Ghi chú') };
      const id = existing.get(`${bank}/${number}`);
      if (!id && !fresh(plan, r)) continue;
      if (id) plan.update((tx) => tx.projectAccount.update({ where: { id }, data: keep(r, data, { owner: 'Pháp nhân chủ tài khoản', branch: 'Chi nhánh', purpose: 'Mục đích', note: 'Ghi chú' }) }));
      else { existing.set(`${bank}/${number}`, 'new'); plan.create((tx) => tx.projectAccount.create({ data: { bank, number, ...data } })); }
    }
  },
};

const debts: Loader = {
  perm: ['fin.pay'],
  count: (p) => p.ledgerDebt.count(),
  async dump(prisma) {
    return (await prisma.ledgerDebt.findMany({ orderBy: [{ asOf: 'desc' }, { contractNumber: 'asc' }] })).map((l) => [iso(l.asOf), l.contractNumber, l.partner, num(l.amount)]);
  },
  async plan(rows, { prisma }, plan) {
    const existing = new Map((await prisma.ledgerDebt.findMany({ select: { id: true, asOf: true, contractNumber: true, amount: true } })).map((l) => [`${iso(l.asOf)}/${l.contractNumber}`, l]));
    const seen = new Map<string, string>();
    for (const r of rows) {
      if (!fresh(plan, r)) continue;
      const on = dayOf(r.get('Ngày'))!, number = r.get('Số hợp đồng'), amount = moneyOf(r.get('Số tiền'))!, partner = r.get('Đối tượng');
      const twice = seen.get(`${on}/${number}`);
      if (twice === amount) { plan.unchanged++; plan.warn(r.at, `hợp đồng ${number} ngày ${on.split('-').reverse().join('/')} ghi hai lần cùng số tiền: bỏ dòng sau`); continue; }
      if (twice !== undefined) { plan.err(r.at, `hợp đồng ${number} ngày ${on.split('-').reverse().join('/')} có hai dòng khác số tiền`); continue; }
      seen.set(`${on}/${number}`, amount);
      const cur = existing.get(`${on}/${number}`);
      if (!cur) { plan.create((tx) => tx.ledgerDebt.create({ data: { asOf: d(on)!, contractNumber: number, partner, amount } })); }
      else if (cur.amount.toFixed(0) === amount) plan.unchanged++;
      // A changed figure has to be confirmed again against the contract book.
      else plan.update((tx) => tx.ledgerDebt.update({ where: { id: cur.id }, data: { partner, amount, confirmedAt: null, confirmedById: null } }));
    }
  },
};

const balances: Loader = {
  perm: ['fin.cash'],
  count: (p) => p.cashBalance.count(),
  async dump(prisma) {
    return (await prisma.cashBalance.findMany({ orderBy: [{ on: 'desc' }, { account: 'asc' }] })).map((b) => [iso(b.on), b.account, num(b.amount)]);
  },
  async plan(rows, { prisma }, plan) {
    const existing = new Set((await prisma.cashBalance.findMany({ select: { on: true, account: true } })).map((b) => `${iso(b.on)}/${b.account}`));
    for (const r of rows) {
      if (!fresh(plan, r)) continue;
      const on = dayOf(r.get('Ngày'))!, account = r.get('Tài khoản'), amount = moneyOf(r.get('Số tiền'))!;
      const write = (tx: Tx) => tx.cashBalance.upsert({ where: { on_account: { on: d(on)!, account } }, create: { on: d(on)!, account, amount, source: 'IMPORT' }, update: { amount, source: 'IMPORT' } });
      if (existing.has(`${on}/${account}`)) plan.update(write);
      else { existing.add(`${on}/${account}`); plan.create(write); }
    }
  },
};

const ASSET_KIND = Object.fromEntries(Object.entries(ASSET_CODE).map(([k, c]) => [c, k])) as Record<string, AssetKind>;
const ASSET_LABEL = (k: AssetKind) => LISTS['Loại tài sản']!.find((v) => codeOf(v) === ASSET_CODE[k]) ?? ASSET_CODE[k];

/** «19 Tài sản»: the asset book the office already keeps; a row with a code updates that asset, without one is coded on load. */
const assets: Loader = {
  perm: ['ops.assets'],
  count: (p) => p.asset.count(),
  async dump(prisma) {
    const rows = await prisma.asset.findMany({ orderBy: { code: 'asc' } });
    const people = new Map((await prisma.user.findMany({ where: { id: { in: rows.map((a) => a.holderId).filter((x): x is string => !!x) } }, select: { id: true, employeeCode: true, email: true } })).map((u) => [u.id, u.employeeCode || u.email]));
    return rows.map((a): Cell[] => [a.code, ASSET_LABEL(a.kind), a.name, a.spec || null, a.serial || null, a.plate || null, iso(a.purchasedOn), num(a.cost), a.misaCode || null, a.departmentCode, a.holderId ? people.get(a.holderId) ?? null : null,
      a.location || null, a.fuelNorm === null ? null : Number(a.fuelNorm), a.serviceEveryDays, a.note || null]);
  },
  async plan(rows, { prisma, by }, plan) {
    const [existing, users, departments] = await Promise.all([
      prisma.asset.findMany(),
      prisma.user.findMany({ select: { id: true, employeeCode: true, email: true } }),
      prisma.department.findMany({ select: { code: true } }).then((d) => new Set(d.map((x) => x.code))),
    ]);
    const seen = new Set<string>();
    for (const r of rows) {
      const code = r.get('Mã tài sản').toUpperCase();
      const cur = code ? existing.find((a) => a.code === code) : existing.find((a) => (r.get('Mã TSCĐ MISA') && a.misaCode === r.get('Mã TSCĐ MISA')) || (r.get('Số serial') && a.serial === r.get('Số serial')));
      if (code && !cur) { plan.err(r.at, `không có tài sản mã ${code}; bỏ trống mã để thêm mới`); continue; }
      if (!cur && !fresh(plan, r)) continue;
      const key = cur?.id ?? `${r.get('Tên tài sản')}/${r.get('Số serial')}`;
      if (seen.has(key)) { plan.err(r.at, 'trùng với một dòng phía trên'); continue; }
      seen.add(key);
      const kind = r.get('Loại') ? ASSET_KIND[codeOf(r.get('Loại'))] : undefined;
      if (r.get('Loại') && !kind) { plan.err(r.at, `loại «${r.get('Loại')}» không có trong danh mục`); continue; }
      const dept = r.get('Bộ phận').toUpperCase();
      if (dept && !departments.has(dept)) { plan.err(r.at, `không có bộ phận ${dept}`); continue; }
      const who = r.get('Người giữ').toLowerCase();
      const holder = who ? users.find((u) => u.employeeCode?.toLowerCase() === who || u.email?.toLowerCase() === who) : undefined;
      if (who && !holder) { plan.err(r.at, `không có người ${r.get('Người giữ')}; nạp mẫu 13 Nhân sự trước`); continue; }
      const fuel = r.get('Định mức nhiên liệu') ? Number(r.get('Định mức nhiên liệu').replace(',', '.')) : null;
      if (fuel !== null && !(fuel > 0 && fuel < 100)) { plan.err(r.at, '«Định mức nhiên liệu» là số lít/100 km'); continue; }
      const every = r.get('Chu kỳ bảo dưỡng (ngày)') ? Number(r.get('Chu kỳ bảo dưỡng (ngày)')) : null;
      const purchasedOn = dayOf(r.get('Ngày mua'));
      const data = keep(r, {
        kind, name: r.get('Tên tài sản'), spec: r.get('Quy cách'), serial: r.get('Số serial'), plate: r.get('Biển số'), purchasedOn: d(purchasedOn), cost: moneyOf(r.get('Nguyên giá')),
        misaCode: r.get('Mã TSCĐ MISA'), departmentCode: dept || null, location: r.get('Vị trí'), fuelNorm: fuel, serviceEveryDays: every, note: r.get('Ghi chú'),
      }, { kind: 'Loại', name: 'Tên tài sản', spec: 'Quy cách', serial: 'Số serial', plate: 'Biển số', purchasedOn: 'Ngày mua', cost: 'Nguyên giá', misaCode: 'Mã TSCĐ MISA', departmentCode: 'Bộ phận', location: 'Vị trí', fuelNorm: 'Định mức nhiên liệu', serviceEveryDays: 'Chu kỳ bảo dưỡng (ngày)', note: 'Ghi chú' });
      const state = holder ? { holderId: holder.id, state: 'IN_USE' as const } : {};
      if (cur) {
        const norm = (v: unknown) => (v === null || v === undefined || v === '' ? '' : v instanceof Date ? iso(v) : String(Number.isFinite(Number(v)) && typeof v === 'object' ? Number(v) : v));
        const changed = Object.entries(data).some(([k, v]) => norm(cur[k as keyof typeof cur]) !== norm(v)) || (!!holder && cur.holderId !== holder.id);
        if (!changed) { plan.unchanged++; continue; }
        if (holder && cur.holderId && cur.holderId !== holder.id) plan.warn(r.at, 'đổi người giữ qua tệp không ghi biên bản bàn giao; nên bàn giao trên app');
        plan.update(async (tx) => {
          const a = await tx.asset.update({ where: { id: cur.id }, data: { ...data, ...state } });
          await tx.asset.update({ where: { id: a.id }, data: { search: searchText(a.code, a.name, a.serial, a.plate, a.misaCode, a.location) } });
        });
        continue;
      }
      plan.create(async (tx) => {
        const prefix = `TS-${ASSET_CODE[kind!]}-`;
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${prefix}))`;
        const n = await tx.asset.count({ where: { code: { startsWith: prefix } } });
        const newCode = `${prefix}${String(n + 1).padStart(4, '0')}`;
        const a = await tx.asset.create({ data: { ...(data as { kind: AssetKind; name: string }), ...state, code: newCode, createdById: by, search: searchText(newCode, r.get('Tên tài sản'), r.get('Số serial'), r.get('Biển số'), r.get('Mã TSCĐ MISA'), r.get('Vị trí')) } });
        await tx.assetEvent.create({ data: { assetId: a.id, kind: 'RECORD', on: d(purchasedOn ?? vnDay(new Date()))!, cost: a.cost, note: 'Nạp từ Excel (mẫu 19)', byId: by } });
      });
    }
  },
};

const area = (s: string) => (s ? Number(s.replace(',', '.')) : null);

/** «20 Sản phẩm bán hàng» (MD07): units and lots matched by project and code; the sale status stays as the app has it. */
const saleUnits: Loader = {
  perm: ['sale.products'],
  count: (p) => p.saleUnit.count(),
  async dump(prisma) {
    const rows = await prisma.saleUnit.findMany({ orderBy: [{ projectCode: 'asc' }, { code: 'asc' }] });
    return rows.map((u): Cell[] => [u.projectCode, u.code, u.kind, u.block || null, u.workCode, u.floor, u.bedrooms, u.landArea === null ? null : Number(u.landArea), u.floorArea === null ? null : Number(u.floorArea), u.direction || null, u.view || null, num(u.listPrice), u.note || null]);
  },
  async plan(rows, { prisma }, plan) {
    const [codes, works, existing] = await Promise.all([
      projectCodes(prisma),
      prisma.work.findMany({ select: { code: true, projectCode: true } }),
      prisma.saleUnit.findMany(),
    ]);
    const seen = new Set<string>();
    for (const r of rows) {
      if (!fresh(plan, r)) continue;
      const project = r.get('Mã dự án'), code = r.get('Mã sản phẩm').toUpperCase();
      if (!codes.has(project)) { plan.err(r.at, `không có dự án ${project}; nạp mẫu 01 trước`); continue; }
      if (seen.has(`${project}/${code}`)) { plan.err(r.at, 'trùng với một dòng phía trên'); continue; }
      seen.add(`${project}/${code}`);
      const work = r.get('Mã công trình');
      if (work && works.find((w) => w.code === work)?.projectCode !== project) { plan.err(r.at, `công trình ${work} không thuộc dự án ${project}`); continue; }
      const land = area(r.get('Diện tích đất (m²)')), floorArea = area(r.get('Diện tích sàn (m²)'));
      if ((land !== null && !(land > 0)) || (floorArea !== null && !(floorArea > 0))) { plan.err(r.at, 'diện tích là số m²'); continue; }
      const data = {
        kind: r.get('Loại'), block: r.get('Khu / toà'), workCode: work || null, floor: r.get('Tầng') ? Number(r.get('Tầng')) : null, bedrooms: r.get('Số phòng ngủ') ? Number(r.get('Số phòng ngủ')) : null,
        landArea: land, floorArea, direction: r.get('Hướng'), view: r.get('View'), listPrice: moneyOf(r.get('Giá niêm yết')), note: r.get('Ghi chú'),
      };
      const cur = existing.find((u) => u.projectCode === project && u.code === code);
      const search = searchText(code, data.block, data.kind, data.direction);
      if (!cur) { plan.create((tx) => tx.saleUnit.create({ data: { projectCode: project, code, ...data, search } })); continue; }
      const norm = (v: unknown) => (v === null || v === undefined || v === '' ? '' : String(typeof v === 'object' ? Number(v) : v));
      const changed = Object.entries(data).some(([k, v]) => norm(cur[k as keyof typeof cur]) !== norm(v));
      if (!changed) { plan.unchanged++; continue; }
      plan.update((tx) => tx.saleUnit.update({ where: { id: cur.id }, data: { ...data, search } }));
    }
  },
};

export const LOADERS: Record<string, Loader> = {
  '01': projects, '02': works, '03': items, '04': packages, '05': partners, '06': contracts, '07': budgets, '08': milestones, '09': legal,
  '10': loans, '11': guarantees, '12': advances, '13': people, '14': delegations, '15': accounts, '16': debts, '17': balances, '18': staffFiles, '19': assets, '20': saleUnits,
};

/** Lists the app computes with (enums, cost groups); a value outside the others is kept as typed, with a warning. */
const STRICT = new Set(['Có/Không', 'Tình trạng dự án', 'Trạng thái gói thầu', 'Nhóm hợp đồng', 'Loại giá hợp đồng', 'Tình trạng hợp đồng', 'Loại bảo lãnh', 'Nhóm chi phí', 'Trạng thái pháp lý', 'Loại dự án', 'Cấp công trình']);

/**
 * Unreadable dates, amounts or rates and values outside a pick list, the same for every template; blank required
 * cells go to `missing` for the loader to judge. A pick-list value typed in another case or as its bare code comes
 * back spelled as in the list, so loaders compare exactly.
 */
export function checkRow(t: TemplateSpec, r: SheetRow): { row: Row; problems: string[]; notes: string[] } {
  const problems: string[] = [], notes: string[] = [], missing: string[] = [];
  const fixed = new Map<string, string>();
  for (const c of t.cols) {
    const v = r.get(c.h);
    if (!v) { if (c.req) missing.push(c.h); continue; }
    if (t.key === '14' && c.h === 'Đến ngày' && !dayOf(v)) { fixed.set(c.h, ''); notes.push(`«Đến ngày» = «${v}»: lưu là hiệu lực đến khi có quyết định mới`); continue; }
    if (c.kind === 'date' && !dayOf(v)) problems.push(`«${c.h}» phải là ngày dd/mm/yyyy`);
    else if (c.kind === 'money' && !moneyOf(v)) problems.push(`«${c.h}» phải là số tiền (đồng)`);
    else if (c.kind === 'pct' && Number.isNaN(percentOf(v))) problems.push(`«${c.h}» phải là tỷ lệ, ví dụ 10%`);
    else if (c.kind === 'int' && !/^\d+$/.test(v)) problems.push(`«${c.h}» phải là số nguyên`);
    // Positions and legal entities come from the database; their loaders check them and accept the bare code.
    const list = c.list ? LISTS[c.list] : undefined;
    if (!list) continue;
    const alias = Object.entries(ALIASES[c.list!] ?? {}).find(([k]) => same(k, v))?.[1];
    if (alias === 'Đóng') notes.push(`«${c.h}» = «${v}»: lưu là «Đóng»`);
    const hit = list.find((o) => same(o, alias ?? v) || (o.includes(' – ') && same(codeOf(o), codeOf(v))));
    if (hit) fixed.set(c.h, hit);
    else if (STRICT.has(c.list!)) problems.push(`«${c.h}» phải chọn trong danh sách: «${v}» không có`);
    else notes.push(`«${c.h}» = «${v}» không có trong danh sách, vẫn lưu như đã ghi`);
  }
  return { row: { at: r.at, get: (h) => fixed.get(h) ?? r.get(h), missing }, problems, notes };
}

/** Checks every row of a read template and lets its loader plan the writes; nothing is written. */
export async function planRows(t: TemplateSpec, raw: SheetRow[], ctx: Ctx): Promise<Plan> {
  const plan = new Plan();
  const good: Row[] = [];
  for (const r of raw) {
    const { row, problems, notes } = checkRow(t, r);
    if (notes.length) plan.warn(r.at, notes.join('; '));
    if (problems.length) plan.err(r.at, problems.join('; '));
    else good.push(row);
  }
  await LOADERS[t.key]!.plan(good, ctx, plan);
  return plan;
}
