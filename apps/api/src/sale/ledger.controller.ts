import { BadRequestException, ConflictException, Controller, NotFoundException, Param, ParseUUIDPipe, Get, HttpCode, Inject, Post, Query, Req, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Need } from '../access/need';
import type { AuthedRequest } from '../auth/auth.guard';
import { vnDay } from '../positions/positions';
import { PrismaService } from '../prisma.service';
import { day } from '../schedule/schedule.service';
import { finishOwed, houseOf, LEDGER_PROJECT, readLedger, readStock, SheetError, wholeProject, type FinishFigure, type Money, type Section } from './ledger';
import { unitSearch } from './products.controller';
import { scheduleRows } from './receipts.controller';
import { banProjects } from './ban-rules';
import { LIVE_LEASE } from './lease';
import { contractIn, khoiScope, asSource, unitIn, type Scope } from './khoi-scope';

const MAX_BYTES = 10 * 1024 * 1024;
const STOCK = ['AVAILABLE', 'NOT_LAUNCHED', 'LEASED'] as const;
const SOLD_SECTIONS: Section[] = ['SPA', 'AGREEMENT', 'SUSPENDED'];
const MONEY: (keyof Money)[] = ['total', 'dueToDate', 'paid', 'overdue', 'remaining'];

export const BANDS = [
  { label: 'Dưới 50 triệu', max: 50e6 }, { label: '50 – 200 triệu', max: 200e6 }, { label: '200 triệu – 1 tỷ', max: 1e9 }, { label: 'Trên 1 tỷ', max: Infinity },
];

export interface Receivable extends Money {
  project: string; source: 'FILE' | 'APP'; section: Section; house: string; unitCode: string; customer: string; contractNo: string;
  signedOn: string | null; titleStatus: string; flags: string[];
}

/** The middle value; with an even count, the mean of the two middle ones. */
export const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b), m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : Math.round((s[m - 1]! + s[m]!) / 2);
};

/**
 * A price for an unsold unit the stock list gives none for: its list price, else the median contract value of the same
 * building, recent sales (from 2025) when there are at least three of them, else the project's median. A size estimate,
 * not a price list.
 */
export function estimate(listPrice: number | null, house: number[], houseRecent: number[], project: number[]) {
  if (listPrice) return { price: listPrice, basis: 'Giá niêm yết' };
  if (houseRecent.length >= 3) return { price: median(houseRecent), basis: `Trung vị ${houseRecent.length} căn cùng nhà (từ 2025)` };
  if (house.length) return { price: median(house), basis: `Trung vị ${house.length} căn cùng nhà (mọi năm)` };
  if (project.length) return { price: median(project), basis: `Trung vị ${project.length} căn cả dự án` };
  return { price: null, basis: 'Chưa có giá' };
}

const firstDate = (a: string | null, b: string | null) => (a && b ? (a < b ? a : b) : a ?? b);
const n = (v: { toString(): string }) => Number(v);

/** The Khối's own workbooks: the debt summary of each project and the stock lists, and the debt, stock and 2027 views built on them. */
@Controller('sale')
export class SaleLedgerController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  private async projectOf(prefix: string) {
    const code = LEDGER_PROJECT[prefix];
    if (!code) throw new BadRequestException(`Không biết mã căn «${prefix}» thuộc dự án nào.`);
    const p = await this.prisma.project.findUnique({ where: { code }, select: { code: true, name: true } });
    if (!p) throw new BadRequestException(`Chưa có dự án ${code} trong danh mục dự án.`);
    return p;
  }

  /** «Bảng tổng hợp công nợ» of one project; replaces the one loaded before for that project. */
  @Post('ledger')
  @HttpCode(200)
  @Need('sale.products')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_BYTES } }))
  async loadLedger(@UploadedFile() upload: Express.Multer.File | undefined, @Req() req: AuthedRequest) {
    if (!upload?.originalname.toLowerCase().endsWith('.xlsx')) throw new BadRequestException('Chọn tệp công nợ .xlsx.');
    const ledger = await readLedger(upload.buffer).catch((e: unknown) => { throw e instanceof SheetError ? new BadRequestException(e.message) : e; });
    const p = await this.projectOf(ledger.prefix);
    const sums = Object.fromEntries(MONEY.map((k) => [k, ledger.rows.reduce((s, r) => s + r[k], 0)])) as unknown as Money;
    await this.prisma.$transaction(async (tx) => {
      await tx.saleLedgerImport.deleteMany({ where: { projectCode: p.code } });
      const imp = await tx.saleLedgerImport.create({ data: { projectCode: p.code, fileName: upload.originalname.slice(0, 200), stated: (ledger.stated ?? sums) as never, importedById: req.auth.sub } });
      await tx.saleLedgerLine.createMany({
        data: ledger.rows.map((r) => ({
          importId: imp.id, projectCode: p.code, section: r.section, house: r.house, unitCode: r.unitCode, customerCode: r.customerCode, customerName: r.customerName,
          signedOn: r.signedOn ? new Date(r.signedOn) : null, agreementOn: r.agreementOn ? new Date(r.agreementOn) : null, contractNo: r.contractNo,
          total: r.total, dueToDate: r.dueToDate, paid: r.paid, overdue: r.overdue, remaining: r.remaining, titleStatus: r.titleStatus,
        })),
      });
    });
    const off = ledger.stated ? MONEY.filter((k) => Math.abs(ledger.stated![k] - sums[k]) >= 1000) : [];
    return { project: p.code, projectName: p.name, lines: ledger.rows.length, stated: ledger.stated, sums, mismatched: off };
  }

  /** «Danh sách hàng tồn kho»: adds the units the product list lacks; a unit a lease in the debt file covers becomes LEASED. */
  @Post('stock')
  @HttpCode(200)
  @Need('sale.products')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_BYTES } }))
  async loadStock(@UploadedFile() upload: Express.Multer.File | undefined) {
    if (!upload?.originalname.toLowerCase().endsWith('.xlsx')) throw new BadRequestException('Chọn tệp hàng tồn .xlsx.');
    const rows = await readStock(upload.buffer).catch((e: unknown) => { throw e instanceof SheetError ? new BadRequestException(e.message) : e; });
    const projects = new Map<string, string>();
    for (const prefix of new Set(rows.map((r) => r.prefix))) projects.set(prefix, (await this.projectOf(prefix)).code);
    const codes = [...projects.values()];
    const [units, leases] = await Promise.all([
      this.prisma.saleUnit.findMany({ where: { projectCode: { in: codes }, code: { in: rows.map((r) => r.code) } }, select: { id: true, projectCode: true, code: true, status: true, block: true } }),
      this.prisma.saleLedgerLine.findMany({ where: { projectCode: { in: codes }, section: 'LEASE' }, select: { projectCode: true, unitCode: true, customerName: true } }),
    ]);
    const unitOf = new Map(units.map((u) => [`${u.projectCode}|${u.code}`, u]));
    const tenant = new Map(leases.map((l) => [`${l.projectCode}|${l.unitCode}`, l.customerName]));
    let created = 0, updated = 0, leased = 0;
    const kept: { code: string; status: string }[] = [];
    for (const r of rows) {
      const projectCode = projects.get(r.prefix)!, key = `${projectCode}|${r.code}`;
      const leasedTo = tenant.get(key) ?? '';
      const status = leasedTo ? 'LEASED' : 'AVAILABLE';
      if (leasedTo) leased++;
      const u = unitOf.get(key);
      if (!u) {
        const block = houseOf(r.code);
        await this.prisma.saleUnit.create({ data: { projectCode, fromLedger: true, code: r.code, block, kind: r.kind, status, leasedTo, search: unitSearch({ code: r.code, block, kind: r.kind, direction: '' }) } });
        created++;
      } else if ((STOCK as readonly string[]).includes(u.status)) {
        await this.prisma.saleUnit.update({ where: { id: u.id }, data: { status, leasedTo } });
        updated++;
      } else kept.push({ code: r.code, status: u.status });
    }
    return { units: rows.length, created, updated, leased, kept };
  }

  /** A leased unit put on sale: the lease ends with the sale, so the unit becomes AVAILABLE and the tenant is cleared. */
  @Post('units/:id/release')
  @HttpCode(200)
  @Need('sale.products')
  async release(@Param('id', ParseUUIDPipe) id: string) {
    const u = await this.prisma.saleUnit.findUnique({ where: { id }, select: { status: true } });
    if (!u) throw new NotFoundException('Không tìm thấy căn.');
    if (u.status !== 'LEASED') throw new ConflictException('Căn này không ở trạng thái đang cho thuê.');
    if (await this.prisma.saleLeaseLine.count({ where: { unitId: id, endedOn: null, lease: { status: { in: LIVE_LEASE } } } })) throw new ConflictException('Căn đang có hợp đồng thuê: bán theo hồ sơ bán căn đang thuê (Cho thuê › Bán căn đang thuê).');
    await this.prisma.saleUnit.update({ where: { id }, data: { status: 'AVAILABLE', leasedTo: '' } });
    return { ok: true };
  }

  /**
   * Debt per unit: the loaded workbooks plus the contracts signed in the app (those win for a unit both carry). A scope
   * with `legacy` false keeps the contracts drawn up in the app only; `legacy` true the workbook history only.
   */
  async receivables(scope: Partial<Scope> = {}, schedule$?: ReturnType<typeof scheduleRows>): Promise<Receivable[]> {
    const today = vnDay(new Date());
    const project = scope.projectCode;
    const inScope = (code: string) => !project || (typeof project === 'string' ? code === project : project.in.includes(code));
    const [lines, schedule, stock] = await Promise.all([
      scope.legacy === false ? [] : this.prisma.saleLedgerLine.findMany({ where: project ? { projectCode: project } : {}, orderBy: [{ projectCode: 'asc' }, { unitCode: 'asc' }] }),
      schedule$ ?? scheduleRows(this.prisma, today, scope),
      this.prisma.saleUnit.findMany({ where: { status: { in: ['AVAILABLE', 'NOT_LAUNCHED'] }, ...(project && { projectCode: project }) }, select: { projectCode: true, code: true } }),
    ]);
    const inStock = new Set(stock.map((u) => `${u.projectCode}|${u.code}`));
    const titles = new Map(lines.filter((l) => l.section !== 'LEASE').map((l) => [`${l.projectCode}|${l.unitCode}`, l.titleStatus]));
    const live = new Map<string, Receivable>();
    const leasedInApp = new Set<string>();
    for (const i of schedule) {
      const c = i.contract;
      const r: Receivable = live.get(c.id) ?? {
        project: c.projectCode, source: 'APP', section: c.kind === 'AGREEMENT' ? 'AGREEMENT' : 'SPA', house: houseOf(c.unit.code), unitCode: c.unit.code, customer: c.customer.name, contractNo: c.contractNo ?? c.code,
        signedOn: day(c.signedOn), titleStatus: titles.get(`${c.projectCode}|${c.unit.code}`) ?? '', flags: [], total: 0, dueToDate: 0, paid: 0, overdue: 0, remaining: 0,
      };
      r.total += Number(i.amount); r.paid += Number(i.paidAmount);
      if (i.dueOn <= today) r.dueToDate += Number(i.amount);
      live.set(c.id, r);
    }
    // Rent of the Ban's leases kept in the app (QT-09), one row per lease, for every unit it covers.
    const banCodes = scope.legacy === true ? [] : (await banProjects(this.prisma)).map((x) => x.projectCode).filter(inScope);
    const leases = banCodes.length ? await this.prisma.saleLease.findMany({
      where: { projectCode: { in: banCodes }, status: { in: ['SIGNED', 'ACTIVE', 'ENDING'] } },
      include: { periods: { select: { amount: true, paidAmount: true, dueOn: true } }, lines: { where: { endedOn: null }, select: { unit: { select: { code: true } } } } },
    }) : [];
    for (const l of leases) {
      if (!l.periods.length) continue;
      const codes = l.lines.map((x) => x.unit.code);
      const r: Receivable = { project: l.projectCode, source: 'APP', section: 'LEASE', house: houseOf(codes[0] ?? ''), unitCode: codes.length > 3 ? `${codes.slice(0, 3).join(', ')} và ${codes.length - 3} căn` : codes.join(', '), customer: l.tenantName, contractNo: l.code, signedOn: day(l.signedOn), titleStatus: '', flags: [], total: 0, dueToDate: 0, paid: 0, overdue: 0, remaining: 0 };
      for (const p of l.periods) {
        r.total += Number(p.amount); r.paid += Number(p.paidAmount);
        if (day(p.dueOn)! <= today) r.dueToDate += Number(p.amount);
      }
      live.set(`lease:${l.id}`, r);
      for (const c of codes) leasedInApp.add(`${l.projectCode}|${c}`);
    }
    const appUnits = new Set([...live.values()].filter((r) => r.section !== 'LEASE').map((r) => `${r.project}|${r.unitCode}`));
    const out: Receivable[] = [...live.values()].map((r) => ({ ...r, overdue: Math.max(0, r.dueToDate - r.paid), remaining: r.total - r.paid }));
    for (const l of lines) {
      if (appUnits.has(`${l.projectCode}|${l.unitCode}`) || (l.section === 'LEASE' && leasedInApp.has(`${l.projectCode}|${l.unitCode}`))) continue;
      out.push({
        project: l.projectCode, source: 'FILE', section: l.section as Section, house: l.house, unitCode: l.unitCode, customer: l.customerName, contractNo: l.contractNo,
        signedOn: firstDate(day(l.signedOn), day(l.agreementOn)), titleStatus: l.titleStatus, flags: [],
        total: n(l.total), dueToDate: n(l.dueToDate), paid: n(l.paid), overdue: n(l.overdue), remaining: n(l.remaining),
      });
    }
    for (const r of out) {
      if (r.total === 0) r.flags.push('Giá trị hợp đồng bằng 0');
      else if (r.paid > r.total) r.flags.push('Thu vượt giá trị hợp đồng');
      if (r.section !== 'LEASE' && inStock.has(`${r.project}|${r.unitCode}`)) r.flags.push('Vẫn nằm trong bảng hàng tồn');
    }
    return out;
  }

  @Get('receivables')
  @Need('sale.view')
  async receivableView(@Query('project') project: string | undefined, @Query('source') source?: string) {
    const p = project || undefined;
    // The Khối's screen (`source`): its projects, the app's contracts or the workbook history, with the other one counted.
    const scope: Partial<Scope> = source ? await khoiScope(this.prisma, p, asSource(source)) : p ? { projectCode: p } : {};
    const [rows, imports, names, other] = await Promise.all([
      this.receivables(scope),
      scope.legacy === false ? [] : this.prisma.saleLedgerImport.findMany({ where: scope.projectCode ? { projectCode: scope.projectCode } : {}, orderBy: { projectCode: 'asc' } }),
      this.prisma.project.findMany({ select: { code: true, name: true } }),
      scope.legacy === false ? this.receivables({ ...scope, legacy: true }) : [],
    ]);
    // Their row is the unit's whole debt to the investor: a finishing contract (HĐ hoàn thiện) adds to its sale contract.
    const today = vnDay(new Date());
    if (scope.legacy !== true) for (const f of await this.finishFigures(scope)) {
      const r = rows.find((x) => x.source === 'APP' && x.section !== 'LEASE' && x.project === f.project && x.unitCode === f.unitCode);
      if (!r) continue;
      r.total += f.value; r.paid += f.paid; r.dueToDate += f.rows.filter((x) => x.dueOn && x.dueOn <= today).reduce((t, x) => t + x.amount, 0);
      r.overdue = Math.max(0, r.dueToDate - r.paid); r.remaining = r.total - r.paid;
    }
    const nameOf = new Map(names.map((x) => [x.code, x.name]));
    const sum = (xs: Receivable[]) => Object.fromEntries(MONEY.map((k) => [k, xs.reduce((s, r) => s + r[k], 0)])) as unknown as Money;
    const group = (key: (r: Receivable) => string) => { const m = new Map<string, Receivable[]>(); for (const r of rows) { const k = key(r); if (!m.has(k)) m.set(k, []); m.get(k)!.push(r); } return m; };

    const projects = [...group((r) => r.project)].map(([code, xs]) => ({ code, name: nameOf.get(code) ?? code, contracts: xs.length, overdueUnits: xs.filter((r) => r.overdue > 0).length, ...sum(xs) }));
    const houses = [...group((r) => `${r.project}|${r.house}`)].map(([k, xs]) => ({ project: k.split('|')[0]!, house: k.split('|')[1]!, units: xs.filter((r) => r.overdue > 0).length, overdue: sum(xs).overdue, remaining: sum(xs).remaining }))
      .filter((h) => h.overdue > 0).sort((a, b) => b.overdue - a.overdue).slice(0, 15);
    const late = rows.filter((r) => r.overdue > 0);
    const bands = BANDS.map((b, i) => { const xs = late.filter((r) => r.overdue < b.max && r.overdue >= (BANDS[i - 1]?.max ?? 0)); return { band: b.label, units: xs.length, amount: sum(xs).overdue }; });
    const owing = rows.filter((r) => r.remaining > 0 && r.section !== 'LEASE');
    const titles = [...new Map(owing.map((r) => [r.titleStatus || 'Chưa có thông tin sổ', 0])).keys()].map((status) => {
      const xs = owing.filter((r) => (r.titleStatus || 'Chưa có thông tin sổ') === status);
      return { status, units: xs.length, remaining: sum(xs).remaining };
    }).sort((a, b) => b.remaining - a.remaining);
    const checks = imports.map((i) => {
      const xs = rows.filter((r) => r.project === i.projectCode && r.source === 'FILE');
      return { project: i.projectCode, name: nameOf.get(i.projectCode) ?? i.projectCode, fileName: i.fileName, loadedAt: i.createdAt, stated: i.stated as unknown as Money, computed: sum(xs) };
    });
    return { projects, houses, bands, titles, checks, rows, total: sum(rows), ledgerCount: other.length };
  }

  /**
   * «Tổng quan điều hành» of the Khối's sales app, in its five parts: revenue of the whole project (sold at contract
   * value, unsold at list or estimated price), the next 12 months of collection, the board by building, this month's
   * collection against what fell due, and the debt left. Workbook lines carry no dates, so their undue part counts as
   * «sau 12 tháng / chưa có ngày».
   */
  @Get('overview')
  @Need('sale.reports')
  async overview(@Query('project') project: string | undefined, @Query('block') block?: string) {
    const p = project || undefined;
    const today = vnDay(new Date());
    const ym = today.slice(0, 7), year = today.slice(0, 4);
    // Every part stands at today, as theirs: «Kỳ từ – đến» of their screen changes none of the five parts.
    const months = Array.from({ length: 12 }, (_, i) => { const d = new Date(`${ym}-01T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() + i); return d.toISOString().slice(0, 7); });
    const in7 = new Date(`${today}T00:00:00Z`); in7.setUTCDate(in7.getUTCDate() + 7);
    const week = in7.toISOString().slice(0, 10);
    // «Tất cả dự án» is the Khối's projects; their figures count what was drawn up in the app, the workbook history apart.
    const scope = await khoiScope(this.prisma, p);
    const split = scope.legacy === false;
    // The schedule and the debt are each the heaviest read here: build them once and share them with the stock part.
    const schedule$ = scheduleRows(this.prisma, today, scope);
    const debt$ = this.receivables(scope, schedule$);
    const [allDebt, allSchedule, allUnits, allReceipts, names, finishRows, plans, ledgerDebt, ledgerSales] = await Promise.all([
      debt$,
      schedule$,
      this.prisma.saleUnit.findMany({ where: unitIn(scope), select: { id: true, projectCode: true, code: true, block: true, status: true, totalPrice: true, listPrice: true } }),
      // Their «thực thu» is every valid receipt, late interest and finishing included.
      this.prisma.saleReceipt.findMany({ where: { paidOn: { gte: new Date(`${year}-01-01`) }, contract: contractIn(scope) }, select: { amount: true, paidOn: true, contract: { select: { unit: { select: { code: true } } } } } }),
      this.prisma.project.findMany({ select: { code: true, name: true, displayName: true } }),
      this.finishFigures(scope),
      // Their «Kế hoạch thu» is the approved collection plan, not what falls due.
      this.prisma.saleCollectPlanLine.findMany({ where: { plan: { status: 'APPROVED' }, projectCode: scope.projectCode }, select: { projectCode: true, unitCode: true, expected: true, expectedOn: true } }),
      split ? this.receivables({ ...scope, legacy: true }) : [],
      split ? this.prisma.saleContract.findMany({ where: { projectCode: scope.projectCode, status: 'SIGNED' }, select: { unitId: true, legacy: true } }) : [],
    ]);
    // A unit sold only in the workbook is unsold in the Khối's app: it stands there at its board price, and its sale is
    // counted in the «theo sổ công nợ» figures instead.
    const appSold = new Set(ledgerSales.filter((c) => !c.legacy).map((c) => c.unitId));
    const ledgerSold = new Set(ledgerSales.filter((c) => c.legacy && !appSold.has(c.unitId)).map((c) => c.unitId));
    const SOLD = ['CONTRACTED', 'HANDED_OVER', 'TITLED'];
    const byLedger = (u: (typeof allUnits)[number]) => ledgerSold.has(u.id) && SOLD.includes(u.status);
    const nameOf = new Map(names.map((x) => [x.code, x.displayName ?? x.name]));
    const blocks = [...new Set(allUnits.map((u) => u.block).filter(Boolean))].sort();
    const inBlock = (code: string) => !block || houseOf(code) === block;
    const debt = block ? allDebt.filter((r) => r.house === block) : allDebt;
    const ledger = (block ? ledgerDebt.filter((r) => r.house === block) : ledgerDebt).filter((r) => SOLD_SECTIONS.includes(r.section));
    const schedule = allSchedule.filter((i) => inBlock(i.contract.unit.code));
    const units = block ? allUnits.filter((u) => u.block === block) : allUnits;
    const unitRows = units.filter((u) => u.status !== 'BLOCKED');
    const receipts = allReceipts.filter((r) => !block || (r.contract && inBlock(r.contract.unit.code)));
    const sold = debt.filter((r) => SOLD_SECTIONS.includes(r.section));
    const finish = finishRows.filter((f) => inBlock(f.unitCode));
    const owed = (xs: typeof schedule) => xs.reduce((t, i) => t + Number(i.owed), 0);
    const whole = wholeProject(
      unitRows.map((u) => ({ project: u.projectCode, code: u.code, status: byLedger(u) ? 'NOT_LAUNCHED' : u.status, price: Number(u.totalPrice ?? 0) || Number(u.listPrice ?? 0) || null })),
      [...sold.map((r) => ({ project: r.project, unitCode: r.unitCode, total: r.total })), ...finish.map((f) => ({ project: f.project, unitCode: f.unitCode, total: f.value }))],
    );
    const codes = [...new Set([...sold.map((r) => r.project), ...whole.keys(), ...debt.map((r) => r.project), ...ledger.map((r) => r.project)])].sort();
    const projects = codes.map((code) => {
      const mine = sold.filter((r) => r.project === code), all = debt.filter((r) => r.project === code), w = whole.get(code);
      const fin = finish.filter((f) => f.project === code), finOwed = fin.flatMap(finishOwed);
      const sum = (xs: typeof debt, k: 'total' | 'paid' | 'overdue' | 'remaining') => xs.reduce((t, r) => t + r[k], 0);
      const later = schedule.filter((i) => i.contract.projectCode === code && i.dueOn > today);
      const finNext12 = finOwed.filter((r) => r.dueOn && r.dueOn.slice(0, 7) <= months[11]!).reduce((t, r) => t + r.owed, 0);
      const next12 = sum(mine, 'overdue') + owed(later.filter((i) => i.dueOn.slice(0, 7) <= months[11]!)) + finNext12;
      const finValue = fin.reduce((t, f) => t + f.value, 0), finPaid = fin.reduce((t, f) => t + f.paid, 0), finLeft = finOwed.reduce((t, r) => t + r.owed, 0);
      // Their debt part counts each signed contract, the finishing one too: its rows past due are overdue like any other.
      const finLate = fin.filter((f) => finishOwed(f).some((r) => r.dueOn && r.dueOn < today));
      const finOverdue = finOwed.filter((r) => r.dueOn && r.dueOn < today).reduce((t, r) => t + r.owed, 0);
      // Their dashboard counts the finishing contracts (HĐ hoàn thiện) among the signed contracts.
      return {
        code, name: nameOf.get(code) ?? code, units: w?.units ?? 0, sold: w?.sold ?? 0,
        saleValue: w?.saleValue ?? 0, contracts: mine.length + fin.length, contractValue: sum(mine, 'total') + finValue, paid: sum(mine, 'paid') + finPaid, remaining: sum(mine, 'remaining') + finLeft,
        next12, after: Math.max(0, sum(mine, 'remaining') + finLeft - next12),
        debt: sum(all, 'remaining') + finLeft, overdue: sum(all, 'overdue') + finOverdue, late: all.filter((r) => r.overdue > 0).length + finLate.length,
        ledger: ((xs) => ({ contracts: xs.length, units: units.filter((u) => u.projectCode === code && byLedger(u)).length, value: sum(xs, 'total'), paid: sum(xs, 'paid'), remaining: sum(xs, 'remaining'), overdue: sum(xs, 'overdue') }))(ledger.filter((r) => r.project === code)),
      };
    });
    const finRows = finish.flatMap(finishOwed);
    const overdue = sold.reduce((t, r) => t + r.overdue, 0) + finRows.filter((r) => r.dueOn && r.dueOn < today).reduce((t, r) => t + r.owed, 0);
    const finIn = (m: string) => finRows.filter((r) => r.dueOn && r.dueOn >= today && r.dueOn.slice(0, 7) === m).reduce((t, r) => t + r.owed, 0);
    const byMonth = months.map((m, i) => ({ month: m, amount: owed(schedule.filter((x) => x.dueOn > today && x.dueOn.slice(0, 7) === m)) + finIn(m) + (i === 0 ? overdue : 0) }));
    const boards = new Map<string, { project: string; block: string; available: number; holding: number; sold: number; leased: number; other: number; ledger: number }>();
    for (const u of units) {
      const k = `${u.projectCode}|${u.block}`;
      const b = boards.get(k) ?? { project: u.projectCode, block: u.block, available: 0, holding: 0, sold: 0, leased: 0, other: 0, ledger: 0 };
      const slot = byLedger(u) ? 'ledger' : u.status === 'AVAILABLE' ? 'available' : u.status === 'RESERVED' || u.status === 'DEPOSITED' ? 'holding' : u.status === 'LEASED' ? 'leased' : SOLD.includes(u.status) ? 'sold' : 'other';
      b[slot] += 1;
      boards.set(k, b);
    }
    const planIn = (keep: (month: string) => boolean) => plans.filter((l) => inBlock(l.unitCode) && keep(day(l.expectedOn)!.slice(0, 7))).reduce((t, l) => t + Number(l.expected), 0);
    const got = (since: string) => receipts.filter((r) => day(r.paidOn)! >= since && day(r.paidOn)! <= today).reduce((t, r) => t + Number(r.amount), 0);
    return {
      at: new Date().toISOString(), projects, months: byMonth, board: [...boards.values()].sort((a, b) => a.project.localeCompare(b.project) || a.block.localeCompare(b.block)),
      blocks,
      // Their part 4 is always this month, whatever «Kỳ từ – đến» says.
      month: {
        ym, from: ym, to: ym, plan: planIn((m) => m === ym),
        actual: receipts.filter((r) => day(r.paidOn)!.slice(0, 7) === ym && day(r.paidOn)! <= today).reduce((t, r) => t + Number(r.amount), 0),
        yearPlan: planIn((m) => m.startsWith(year)), yearActual: got(`${year}-01-01`),
      },
      due7: owed(schedule.filter((i) => i.dueOn > today && i.dueOn <= week)),
    };
  }

  /** Signed finishing contracts with what came in on them (receipts kind FINISH) and their schedule. */
  private async finishFigures(scope: Partial<Scope>): Promise<FinishFigure[]> {
    const rows = await this.prisma.saleFinishContract.findMany({ where: { status: 'SIGNED' }, select: { contractId: true, value: true, discount: true, schedule: true } });
    const sales = await this.prisma.saleContract.findMany({ where: { id: { in: rows.map((r) => r.contractId) }, ...contractIn(scope) }, select: { id: true, projectCode: true, unit: { select: { code: true } } } });
    const paid = await this.prisma.saleReceipt.groupBy({ by: ['contractId'], where: { kind: 'FINISH', contractId: { in: sales.map((k) => k.id) } }, _sum: { amount: true } });
    return rows.flatMap((r) => {
      const k = sales.find((x) => x.id === r.contractId);
      if (!k) return [];
      const rowsOf = (r.schedule as { amount: number; dueOn: string | null }[]).map((x) => ({ amount: Number(x.amount), dueOn: x.dueOn }));
      return [{ project: k.projectCode, unitCode: k.unit.code, value: Number(r.value) - Number(r.discount), paid: Number(paid.find((x) => x.contractId === k.id)?._sum.amount ?? 0), rows: rowsOf }];
    });
  }

  /** Unsold units with an estimated price, units sold per month (first signature), for the stock screen and the 2027 scenario. */
  @Get('stock-report')
  @Need('sale.view')
  stockReport(@Query('project') project: string | undefined) {
    const p = project || undefined;
    return this.stockOf(p, this.receivables(p ? { projectCode: p } : {}));
  }

  private async stockOf(p: string | undefined, receivables$: Promise<Receivable[]>) {
    const today = vnDay(new Date());
    const [units, sold, names] = await Promise.all([
      this.prisma.saleUnit.findMany({ where: { status: { in: [...STOCK] }, ...(p && { projectCode: p }) }, orderBy: [{ projectCode: 'asc' }, { code: 'asc' }], select: { id: true, projectCode: true, code: true, block: true, kind: true, status: true, leasedTo: true, listPrice: true } }),
      receivables$,
      this.prisma.project.findMany({ select: { code: true, name: true } }),
    ]);
    const nameOf = new Map(names.map((x) => [x.code, x.name]));
    const sales = sold.filter((r) => SOLD_SECTIONS.includes(r.section) && r.total > 0);
    const bucket = new Map<string, number[]>();
    const add = (k: string, v: number) => { if (!bucket.has(k)) bucket.set(k, []); bucket.get(k)!.push(v); };
    for (const r of sales) {
      add(r.project, r.total); add(`${r.project}|${r.house}`, r.total);
      if ((r.signedOn ?? '') >= '2025-01-01') add(`${r.project}|${r.house}|recent`, r.total);
    }
    // A unit under a live lease in the app is sold through the leased-unit sale, not released here (the release refuses it).
    const inLease = new Set((await this.prisma.saleLeaseLine.findMany({ where: { unitId: { in: units.map((u) => u.id) }, endedOn: null, lease: { status: { in: LIVE_LEASE } } }, select: { unitId: true } })).map((l) => l.unitId));
    // estimate() sorts its bucket for the median; units of one building share it, so sort each bucket once.
    const estimates = new Map<string, ReturnType<typeof estimate>>();
    const priced = units.map((u) => {
      const house = houseOf(u.code), k = `${u.projectCode}|${house}`;
      const e = u.listPrice ? estimate(Number(u.listPrice), [], [], []) : estimates.get(k) ?? estimates.set(k, estimate(null, bucket.get(k) ?? [], bucket.get(`${k}|recent`) ?? [], bucket.get(u.projectCode) ?? [])).get(k)!;
      return { id: u.id, project: u.projectCode, code: u.code, house, kind: u.kind, status: u.status, leasedTo: u.leasedTo, inLease: inLease.has(u.id), ...e };
    });

    const months = Array.from({ length: 24 }, (_, i) => { const d = new Date(`${today.slice(0, 7)}-01T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() - 23 + i); return d.toISOString().slice(0, 7); });
    const codes = [...new Set([...priced.map((u) => u.project), ...sales.map((r) => r.project)])].sort();
    const thisYear = today.slice(0, 4);
    const projects = codes.map((code) => {
      const mine = priced.filter((u) => u.project === code);
      const signed = sales.filter((r) => r.project === code && r.signedOn);
      const yearSales = signed.filter((r) => r.signedOn!.startsWith(thisYear)).length;
      const free = mine.filter((u) => u.status !== 'LEASED'), leased = mine.filter((u) => u.status === 'LEASED');
      const value = (xs: typeof mine) => xs.reduce((s, u) => s + (u.price ?? 0), 0);
      return {
        code, name: nameOf.get(code) ?? code, available: free.length, leased: leased.length, value: value(free), leasedValue: value(leased),
        avgPrice: mine.length ? Math.round(value(mine) / Math.max(1, mine.filter((u) => u.price).length)) : 0,
        monthly: months.map((m) => signed.filter((r) => r.signedOn!.startsWith(m)).length),
        // Units a month this year so far: the default sell rate of the scenario.
        pace: Math.round((yearSales / Number(today.slice(5, 7))) * 10) / 10,
      };
    });
    const houses = [...new Set(priced.map((u) => `${u.project}|${u.house}`))].map((k) => {
      const xs = priced.filter((u) => `${u.project}|${u.house}` === k);
      return { project: k.split('|')[0]!, house: k.split('|')[1]!, available: xs.filter((u) => u.status !== 'LEASED').length, leased: xs.filter((u) => u.status === 'LEASED').length, value: xs.reduce((s, u) => s + (u.price ?? 0), 0) };
    }).sort((a, b) => b.available + b.leased - (a.available + a.leased));
    const alsoOwing = new Set(sold.filter((r) => r.flags.includes('Vẫn nằm trong bảng hàng tồn')).map((r) => `${r.project}|${r.unitCode}`));
    return { months, projects, houses, units: priced.map((u) => ({ ...u, alsoOwing: alsoOwing.has(`${u.project}|${u.code}`) })) };
  }
}
