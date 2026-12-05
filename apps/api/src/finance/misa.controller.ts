import { BadRequestException, Body, Controller, Get, HttpCode, Inject, Param, Post, Query, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { body } from '@home/server-kit';
import { ArrayMaxSize, IsArray, IsUUID } from 'class-validator';
import type { Response } from 'express';
import ExcelJS from 'exceljs';
import { Need } from '../access/need';
import type { SpendKind } from '../generated/prisma/client';
import { vnDay } from '../positions/positions';
import { PrismaService } from '../prisma.service';
import { day } from '../schedule/schedule.service';
import { amountOf, dateOf, monthOf, readRows, writeSheet } from './sheets';

type Kind = 'actuals' | 'debts' | 'balances';
/** The columns of each file MISA hands back; the template download writes exactly these headers. */
const TEMPLATES: Record<Kind, { name: string; columns: string[]; optional?: string[] }> = {
  // «Mã chi phí» came later (FI-06): files made from the older template still import.
  actuals: { name: 'Phát sinh chi phí', columns: ['Tháng', 'Mã dự án', 'Nhóm chi phí', 'Phòng ban', 'Khoản mục', 'Số tiền', 'Mã chi phí'], optional: ['Mã chi phí'] },
  debts: { name: 'Công nợ phải trả', columns: ['Ngày', 'Số hợp đồng', 'Đối tượng', 'Số tiền'] },
  balances: { name: 'Số dư tài khoản', columns: ['Ngày', 'Tài khoản', 'Số tiền'] },
};
/** Suggested accounts for the voucher file; the chief accountant may change them in MISA. */
const DEBIT: Record<SpendKind, string> = { CONTRACT_PAYMENT: '331', ADVANCE: '141', SETTLEMENT: '642', EXPENSE: '642' };
const BANK = '1121';
const MAX_BYTES = 10 * 1024 * 1024;

class MarkDto {
  @IsArray() @ArrayMaxSize(500) @IsUUID('all', { each: true }) ids!: string[];
}

const kindOf = (k: string): Kind => {
  if (!(k in TEMPLATES)) throw new BadRequestException('Không có loại tệp này.');
  return k as Kind;
};
const col = (r: Record<string, string>, label: string) => r[label.toLowerCase()] ?? '';

/** The unified cost code DA.CT.HM.NCP.STT: project, work (DA.CT) and cost group (NCP). */
export function costCodeOf(s: string): { projectCode: string; workCode: string; costGroupCode: string } | null {
  const p = s.trim().split('.');
  return p.length === 5 && p.every(Boolean) ? { projectCode: p[0]!, workCode: `${p[0]}.${p[1]}`, costGroupCode: p[3]! } : null;
}

/** FI-07: files to and from MISA until its API is bought: approved requests out as vouchers; actuals, debts and balances in. */
@Controller('finance/misa')
export class MisaController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get('templates/:kind')
  @Need('fin.pay', 'fin.cash')
  async template(@Param('kind') k: string, @Res() res: Response) {
    const t = TEMPLATES[kindOf(k)];
    this.send(res, `mau-${k}.xlsx`, await writeSheet(t.name, t.columns.map((c) => ({ header: c, key: c })), []));
  }

  /**
   * FI-07 «đồng bộ danh mục»: projects with their works (the DA.CT part of the cost code), partners and cost groups,
   * one sheet each in the columns of MISA's catalogue import, so both books use the same codes.
   */
  @Get('catalogs.xlsx')
  @Need('fin.pay', 'fin.cash')
  async catalogs(@Res() res: Response) {
    const [projects, partners, groups] = await Promise.all([
      this.prisma.project.findMany({ where: { active: true }, orderBy: { code: 'asc' }, select: { code: true, name: true, displayName: true, works: { orderBy: { code: 'asc' }, select: { code: true, name: true } } } }),
      this.prisma.partner.findMany({ orderBy: { name: 'asc' } }),
      this.prisma.costGroup.findMany({ where: { active: true }, orderBy: { sortOrder: 'asc' } }),
    ]);
    const wb = new ExcelJS.Workbook();
    const sheet = (name: string, headers: string[], rows: (string | null)[][]) => {
      const ws = wb.addWorksheet(name);
      ws.columns = headers.map((h) => ({ header: h, width: Math.max(14, h.length + 4) }));
      for (const r of rows) ws.addRow(r);
      ws.getRow(1).font = { bold: true };
      ws.views = [{ state: 'frozen', ySplit: 1 }];
      ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: headers.length } };
      ws.eachRow((row) => row.eachCell((c) => { c.numFmt = '@'; }));
    };
    sheet('Cong trinh', ['Mã công trình', 'Tên công trình', 'Thuộc công trình'], projects.flatMap((p) => [
      [p.code, p.displayName ?? p.name, null],
      ...p.works.map((w) => [w.code.startsWith(`${p.code}.`) ? w.code : `${p.code}.${w.code}`, w.name, p.code]),
    ]));
    sheet('Doi tuong', ['Mã đối tượng', 'Tên đối tượng', 'Mã số thuế', 'Địa chỉ', 'Số tài khoản', 'Tên ngân hàng', 'Chi nhánh', 'Điện thoại', 'Email'], partners.map((p) => [p.taxCode, p.name, p.taxCode, p.address, p.accountNo, p.bank, p.branch, p.phone, p.email]));
    sheet('Khoan muc chi phi', ['Mã khoản mục chi phí', 'Tên khoản mục chi phí'], groups.map((g) => [g.code, g.name]));
    this.send(res, `danh-muc-misa-${vnDay(new Date())}.xlsx`, Buffer.from(await wb.xlsx.writeBuffer()));
  }

  /** Rows with a fault are listed and left out; the rest go in. Actuals of a month replace that month's earlier import. */
  @Post('import/:kind')
  @HttpCode(200)
  @Need('fin.pay', 'fin.cash')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_BYTES } }))
  async import(@Param('kind') k: string, @UploadedFile() upload: Express.Multer.File | undefined) {
    const kind = kindOf(k);
    if (!upload || !upload.originalname.toLowerCase().endsWith('.xlsx')) throw new BadRequestException('Chọn tệp .xlsx theo mẫu.');
    let rows: Record<string, string>[];
    try { rows = await readRows(upload.buffer); } catch { throw new BadRequestException('Không đọc được tệp Excel.'); }
    const missing = TEMPLATES[kind].columns.filter((c) => !TEMPLATES[kind].optional?.includes(c) && (!rows[0] || !(c.toLowerCase() in rows[0])));
    if (rows.length && missing.length) throw new BadRequestException(`Tệp thiếu cột: ${missing.join(', ')}. Hãy tải mẫu.`);
    const errors: { row: number; message: string }[] = [];
    const good: Record<string, string | null>[] = [];
    rows.forEach((r, i) => {
      const amount = amountOf(col(r, 'Số tiền'));
      if (!amount) return errors.push({ row: i + 2, message: 'Số tiền không đọc được' });
      if (kind === 'actuals') {
        const month = monthOf(col(r, 'Tháng'));
        if (!month) return errors.push({ row: i + 2, message: 'Tháng phải dạng mm/yyyy' });
        const code = costCodeOf(col(r, 'Mã chi phí'));
        if (col(r, 'Mã chi phí') && !code) return errors.push({ row: i + 2, message: 'Mã chi phí phải dạng DA.CT.HM.NCP.STT' });
        const projectCode = col(r, 'Mã dự án') || code?.projectCode || null;
        if (code && projectCode !== code.projectCode) return errors.push({ row: i + 2, message: 'Mã chi phí không thuộc mã dự án của dòng' });
        if (!projectCode && !col(r, 'Phòng ban')) return errors.push({ row: i + 2, message: 'Cần mã dự án hoặc phòng ban' });
        good.push({ month, projectCode, workCode: code?.workCode ?? null, costGroupCode: col(r, 'Nhóm chi phí') || code?.costGroupCode || null, departmentCode: col(r, 'Phòng ban') || null, category: col(r, 'Khoản mục') || null, amount });
      } else {
        const on = dateOf(col(r, 'Ngày'));
        const key = col(r, kind === 'debts' ? 'Số hợp đồng' : 'Tài khoản');
        if (!on || !key) return errors.push({ row: i + 2, message: `Thiếu ngày hoặc ${kind === 'debts' ? 'số hợp đồng' : 'tài khoản'}` });
        good.push({ on, key, partner: kind === 'debts' ? col(r, 'Đối tượng') : null, amount });
      }
    });
    if (kind === 'actuals') {
      const months = [...new Set(good.map((g) => g.month!))];
      await this.prisma.$transaction([
        this.prisma.ledgerActual.deleteMany({ where: { month: { in: months } } }),
        this.prisma.ledgerActual.createMany({ data: good.map((g) => ({ month: g.month!, projectCode: g.projectCode, workCode: g.workCode, costGroupCode: g.costGroupCode, departmentCode: g.departmentCode, category: g.category, amount: g.amount! })) }),
      ]);
    } else if (kind === 'debts') {
      await this.prisma.$transaction(good.map((g) => this.prisma.ledgerDebt.upsert({
        where: { asOf_contractNumber: { asOf: new Date(g.on!), contractNumber: g.key! } },
        create: { asOf: new Date(g.on!), contractNumber: g.key!, partner: g.partner ?? '', amount: g.amount! },
        update: { partner: g.partner ?? '', amount: g.amount!, importedAt: new Date(), confirmedAt: null, confirmedById: null },
      })));
    } else {
      await this.prisma.$transaction(good.map((g) => this.prisma.cashBalance.upsert({
        where: { on_account: { on: new Date(g.on!), account: g.key! } },
        create: { on: new Date(g.on!), account: g.key!, amount: g.amount!, source: 'MISA' },
        update: { amount: g.amount!, source: 'MISA' },
      })));
    }
    return { imported: good.length, errors };
  }

  /** Approved requests not yet sent to MISA. */
  @Get('vouchers')
  @Need('fin.pay')
  async vouchers() {
    const rows = await this.prisma.spendRequest.findMany({ where: { exportedAt: null, status: { in: ['APPROVED', 'PAID_PART', 'PAID'] } }, orderBy: { code: 'asc' } });
    return rows.map((r) => ({ id: r.id, code: r.code, kind: r.kind, projectCode: r.projectCode, payee: r.payee, purpose: r.purpose, amount: r.amount.toFixed(0), dueOn: day(r.dueOn), status: r.status }));
  }

  @Get('vouchers.xlsx')
  @Need('fin.pay')
  async voucherFile(@Query('ids') ids: string | undefined, @Res() res: Response) {
    const list = (ids ?? '').split(',').filter(Boolean);
    if (!list.length) throw new BadRequestException('Chọn đề nghị cần xuất.');
    const rows = await this.prisma.spendRequest.findMany({ where: { id: { in: list }, status: { in: ['APPROVED', 'EXPORTED', 'PAID_PART', 'PAID'] } }, orderBy: { code: 'asc' } });
    const today = vnDay(new Date()).split('-').reverse().join('/');
    const buffer = await writeSheet('Chứng từ chi', [
      { header: 'Ngày hạch toán', key: 'date' }, { header: 'Ngày chứng từ', key: 'docDate' }, { header: 'Số chứng từ', key: 'code' },
      { header: 'Diễn giải', key: 'purpose', width: 50 }, { header: 'Đối tượng', key: 'payee', width: 30 }, { header: 'Tài khoản nhận', key: 'bank', width: 24 },
      { header: 'TK Nợ', key: 'debit', width: 10 }, { header: 'TK Có', key: 'credit', width: 10 }, { header: 'Số tiền', key: 'amount' }, { header: 'Công trình', key: 'project', width: 12 },
    ], rows.map((r) => ({ date: today, docDate: today, code: r.code, purpose: r.purpose, payee: r.payee, bank: r.bankAccount, debit: DEBIT[r.kind], credit: BANK, amount: Number(r.amount), project: r.projectCode })));
    this.send(res, `chung-tu-chi-${vnDay(new Date())}.xlsx`, buffer);
  }

  /** Marked once MISA has taken the file, so nothing goes in twice. */
  @Post('vouchers/mark')
  @HttpCode(200)
  @Need('fin.pay')
  async mark(@Body(body(MarkDto)) dto: MarkDto) {
    const now = new Date();
    const [a, b] = await this.prisma.$transaction([
      this.prisma.spendRequest.updateMany({ where: { id: { in: dto.ids }, exportedAt: null, status: 'APPROVED' }, data: { exportedAt: now, status: 'EXPORTED' } }),
      this.prisma.spendRequest.updateMany({ where: { id: { in: dto.ids }, exportedAt: null, status: { in: ['PAID_PART', 'PAID'] } }, data: { exportedAt: now } }),
    ]);
    return { marked: a.count + b.count };
  }

  private send(res: Response, file: string, buffer: Buffer) {
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${file}"`);
    res.end(buffer);
  }
}
