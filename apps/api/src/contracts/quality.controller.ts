import { Controller, Get, Inject, Query } from '@nestjs/common';
import { fold } from '@home/server-kit';
import { Need } from '../access/need';
import { PrismaService } from '../prisma.service';
import { day } from '../schedule/schedule.service';
import { STEP_LABEL } from './vouchers';
import { issues, moneyOf } from './money';

interface Failing { indicator: string; record: { kind: string; id: string; label: string; link: string }; missing: string }

/** SCR-T3-11 «Chất lượng dữ liệu hợp đồng»: eight completeness figures, the records that fail them, old-book flags and original checks. Read only. */
@Controller('contract-quality')
export class QualityController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get()
  @Need('pm.contracts.view')
  async get(@Query('project') project: string) {
    const [p, contracts, lots, files, lines, costs] = await Promise.all([
      this.prisma.project.findUnique({ where: { code: project ?? '' }, select: { investor: { select: { name: true } } } }),
      this.prisma.contract.findMany({ where: { projectCode: project ?? '' }, orderBy: { number: 'asc' } }),
      this.prisma.lot.findMany({ where: { projectCode: project ?? '' }, select: { code: true, name: true, budget: true } }),
      this.prisma.storedFile.findMany({ where: { ownerType: 'contract' }, select: { ownerId: true } }),
      this.prisma.documentCheckLine.findMany({ where: { check: { projectCode: project ?? '' } }, select: { voucherCode: true, fileId: true, documentRef: true, originalCheck: true, check: { select: { contractId: true, step: true } } } }),
      this.prisma.costCode.findMany({ where: { level: 2, active: true }, select: { code: true } }),
    ]);
    const signed = contracts.filter((c) => c.status !== 'DRAFT');
    const works = signed.filter((c) => c.kind === 'CONSTRUCTION');
    const level2 = new Set(costs.map((c) => c.code));
    const filed = new Set([...files.map((f) => f.ownerId), ...lines.filter((l) => l.voucherCode === 'CT-HD' && (l.fileId || l.documentRef)).map((l) => l.check.contractId)]);
    const investor = p?.investor?.name ? fold(p.investor.name) : null;
    const loaded = contracts.filter((c) => c.sourceKey);
    const ref = (c: (typeof contracts)[number]) => ({ kind: 'Hợp đồng', id: c.id, label: c.number ?? c.name, link: `/so-hop-dong/${c.id}` });
    const failing: Failing[] = [];
    const indicator = <T,>(code: string, label: string, rows: T[], ok: (r: T) => boolean, toFail: (r: T) => Failing['record'], missing: string, lowerIsBetter = false) => {
      const met = rows.filter(ok);
      for (const r of rows.filter((x) => (lowerIsBetter ? ok(x) : !ok(x)))) failing.push({ indicator: label, record: toFail(r), missing });
      return { code, label, numerator: met.length, denominator: rows.length, percent: rows.length ? Math.round((met.length * 1000) / rows.length) / 10 : null, lowerIsBetter };
    };
    const indicators = [
      indicator('SIGNED', 'HĐ đã ký, hiệu lực', contracts, (c) => c.status !== 'DRAFT', ref, 'Chưa ký: còn dự kiến'),
      indicator('HAS_LOT', 'HĐ thi công có gói thầu', works, (c) => !!c.lotCode, ref, 'Chưa gắn gói thầu'),
      indicator('HAS_COST_CODE', 'HĐ có mã chi phí cấp 2 hợp lệ', signed, (c) => !!c.costCode && level2.has(c.costCode), ref, 'Chưa có mã chi phí cấp 2'),
      indicator('PARTY_A', 'HĐ có bên A đúng', signed, (c) => !c.partyA || !investor || fold(c.partyA) === investor, ref, 'Bên A khác chủ đầu tư của dự án'),
      indicator('SIGNED_ON', 'HĐ có ngày ký', signed, (c) => !!c.signedOn, ref, 'Chưa có ngày ký'),
      indicator('HAS_PAPER', 'HĐ có văn bản HĐ', signed, (c) => filed.has(c.id), ref, 'Chưa có tệp hợp đồng hay văn bản «Hợp đồng đã ký»'),
      indicator('LOT_BUDGET', 'Gói có giá gói kiểm soát', lots, (l) => l.budget !== null, (l) => ({ kind: 'Gói thầu', id: l.code, label: `${l.code} · ${l.name}`, link: '/so-hop-dong?tab=thi-cong' }), 'Chưa có giá gói'),
      indicator('HISTORY_FLAGS', 'Dòng nạp ban đầu còn cờ «dữ liệu lịch sử vi phạm quy tắc»', loaded, (c) => c.flags.includes('HISTORY') || issues(moneyOf(c)).length > 0, ref, 'Còn cờ lịch sử cần làm sạch', true),
    ];
    const history = contracts
      .map((c) => ({ c, flags: [...(c.flags.includes('HISTORY') ? ['Lịch sử'] : []), ...(c.flags.includes('NEEDS_CONFIRMATION') ? ['Cần xác nhận'] : []), ...issues(moneyOf(c))] }))
      .filter((x) => x.flags.length)
      .map((x) => ({ record: ref(x.c), flags: x.flags, batch: x.c.sourceKey ? 'Nạp từ app quản lý dự án của Khối' : 'Nhập trên ERP' }));
    const checked = lines.filter((l) => l.originalCheck);
    const originals = Object.entries(STEP_LABEL).map(([step, label]) => {
      const rows = checked.filter((l) => l.check.step === step);
      const match = rows.filter((l) => l.originalCheck === 'MATCH').length;
      return { step, label, checked: rows.length, match, percent: rows.length ? Math.round((match * 1000) / rows.length) / 10 : null };
    }).filter((x) => x.checked);
    // «Biên bản kiểm thử cảnh báo» (QĐ-106, 114): the register's minutes whose summary names an alert test run.
    const tests = await this.prisma.projectDocument.findMany({ where: { projectCode: project ?? '', current: true, docType: 'LVB-BB', summary: { contains: 'kiểm thử cảnh báo', mode: 'insensitive' } }, orderBy: { issuedOn: 'desc' }, take: 50, select: { id: true, number: true, issuedOn: true, summary: true } });
    const testRuns = tests.map((d) => ({ id: d.id, number: d.number, issuedOn: day(d.issuedOn), summary: d.summary, link: `/van-ban?project=${project}&id=${d.id}` }));
    return { indicators, failing, history, originals, testRuns };
  }
}
