import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { AlertGenerator, type Candidate } from '../alerts/generator';
import { advanceBalance, figuresOf } from '../contracts/figures';
import { PrismaService } from '../prisma.service';
import { vnDay } from '../positions/positions';
import { day } from '../schedule/schedule.service';
import { WorkCalendar } from '../schedule/calendar';
import { costControl, levelOf, packagePrices, param } from './control';

const big = (v: { toFixed(n: number): string } | null | undefined) => BigInt(v?.toFixed(0) ?? '0');
const vnd = (v: bigint) => `${v.toLocaleString('vi-VN')} đ`;
const pct = (a: bigint, b: bigint) => (b > 0n ? `${Number((a * 10000n) / b) / 100}%` : '—');

/**
 * SCR-T3-09 rules on the alert registry: each evaluator says which alerts should be open today, the generator raises,
 * keeps and closes them, so the cost alerts live with every other alert of the project.
 */
@Injectable()
export class CostAlerts implements OnModuleInit {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AlertGenerator) private readonly generator: AlertGenerator,
  ) {}

  onModuleInit() {
    Object.assign(this.generator.evaluators, {
      'BR-307': (p: string) => this.br307(p), 'BR-310': (p: string) => this.br310(p), 'BR-312': (p: string) => this.br312(p), 'BR-313': (p: string) => this.br313(p),
      'BR-326': (p: string) => this.br326(p), 'BR-329': (p: string) => this.br329(p), 'BR-334': (p: string) => this.br334(p),
      'BR-318': (p: string) => this.br318(p), 'BR-328': (p: string) => this.br328(p), 'BR-331': (p: string) => this.br331(p),
      'BR-338': (p: string, today: string) => this.br338(p, today), 'BR-340': (p: string) => this.br340(p),
    });
  }

  async br307(p: string): Promise<Candidate[]> {
    const c = await costControl(this.prisma, p);
    return c.rows.filter((r) => r.level === 1 && r.tmdt !== null && r.packagePrice > r.tmdt).map((r) => ({
      key: r.code, objectKind: 'cost-code', objectId: r.code, objectLabel: r.code, content: `${r.code} ${r.name}: Σ giá gói kiểm soát vượt TMĐT kiểm soát`,
      compareValue: `${vnd(r.packagePrice)} / ${vnd(r.tmdt!)}`, link: `/kiem-soat-chi-phi?project=${p}`,
    }));
  }

  async br310(p: string): Promise<Candidate[]> {
    const [c, yellow, red] = await Promise.all([costControl(this.prisma, p), param(this.prisma, 'TS-CB-CAMKET-VANG', 90), param(this.prisma, 'TS-CB-CAMKET-DO', 100)]);
    const contracts = await this.prisma.contract.findMany({ where: { projectCode: p, status: { not: 'DRAFT' }, packageId: { not: null } } });
    const f = await figuresOf(this.prisma, contracts);
    const out: Candidate[] = [];
    for (const pkg of c.packages) {
      if (pkg.control === null) continue;
      const committed = contracts.filter((x) => x.packageId === pkg.id).reduce((t, x) => t + f.get(x.id)!.effective, 0n);
      const level = levelOf(committed, pkg.control, yellow, red);
      if (level) out.push({ key: `${pkg.id}:${level}`, level, objectKind: 'package', objectId: pkg.id, objectLabel: pkg.code, content: `${pkg.code}: cam kết lũy kế ${pct(committed, pkg.control)} giá gói kiểm soát`, compareValue: `${vnd(committed)} / ${vnd(pkg.control)}`, link: `/goi-thau-nha-thau?project=${p}&id=${pkg.id}` });
    }
    return out;
  }

  async br312(p: string): Promise<Candidate[]> {
    const [c, yellow, red] = await Promise.all([costControl(this.prisma, p), param(this.prisma, 'TS-T3-CB-TMDT-VANG', 90), param(this.prisma, 'TS-T3-CB-TMDT-DO', 100)]);
    return c.rows.filter((r) => r.level === 1 && r.code !== 'CP7' && r.tmdt !== null).flatMap((r) => {
      const level = levelOf(r.committed, r.tmdt!, yellow, red);
      return level ? [{ key: `${r.code}:${level}`, level, objectKind: 'cost-code', objectId: r.code, objectLabel: r.code, content: `${r.code} ${r.name}: cam kết ${pct(r.committed, r.tmdt!)} TMĐT kiểm soát`, compareValue: `${vnd(r.committed)} / ${vnd(r.tmdt!)}`, link: `/kiem-soat-chi-phi?project=${p}` }] : [];
    });
  }

  async br313(p: string): Promise<Candidate[]> {
    const c = await costControl(this.prisma, p);
    if (!c.version) return [];
    const tops = c.rows.filter((r) => r.level === 1);
    const tmdt = tops.reduce((t, r) => t + (r.tmdt ?? 0n), 0n), forecast = tops.filter((r) => r.code !== 'CP7').reduce((t, r) => t + r.forecast, 0n);
    const out: Candidate[] = forecast > tmdt ? [{ key: 'TOTAL', level: 'RED', objectKind: 'project', objectId: p, objectLabel: p, content: 'Dự báo chi phí hoàn thành vượt TMĐT kiểm soát (gồm dự phòng)', compareValue: `${vnd(forecast)} / ${vnd(tmdt)}`, link: `/kiem-soat-chi-phi?project=${p}&tab=du-bao` }] : [];
    for (const r of tops.filter((x) => x.code !== 'CP7' && x.tmdt !== null && x.forecast > x.tmdt!)) {
      out.push({ key: r.code, level: 'YELLOW', objectKind: 'cost-code', objectId: r.code, objectLabel: r.code, content: `${r.code} ${r.name}: dự báo vượt TMĐT kiểm soát`, compareValue: `${vnd(r.forecast)} / ${vnd(r.tmdt!)}`, link: `/kiem-soat-chi-phi?project=${p}&tab=du-bao` });
    }
    return out;
  }

  async br326(p: string): Promise<Candidate[]> {
    const threshold = await param(this.prisma, 'TS-CB-TAMUNG-THUHOI', 80);
    const contracts = await this.prisma.contract.findMany({ where: { projectCode: p, status: { not: 'DRAFT' } } });
    const f = await figuresOf(this.prisma, contracts);
    return contracts.flatMap((c) => {
      const x = f.get(c.id)!, left = advanceBalance(x);
      if (left <= 0n) return [];
      // Closing a contract with advance still out is red; nearly paid out with advance still out is yellow.
      if (c.status === 'CLOSED' || c.status === 'SUSPENDED') return [{ key: `${c.id}:closed`, level: 'RED' as const, objectKind: 'contract', objectId: c.id, objectLabel: c.number ?? c.name, content: `${c.number ?? c.name}: đã dừng, thanh lý nhưng còn tạm ứng chưa thu hồi`, compareValue: vnd(left), link: `/so-hop-dong/${c.id}?tab=tam-ung` }];
      const paid = x.approvedSpend ?? 0n;
      return x.effective > 0n && paid * 100n >= x.effective * BigInt(threshold) ? [{ key: c.id, objectKind: 'contract', objectId: c.id, objectLabel: c.number ?? c.name, content: `${c.number ?? c.name}: đã duyệt chi ${pct(paid, x.effective)} giá HĐ, còn dư tạm ứng`, compareValue: `${vnd(left)} dư tạm ứng`, link: `/so-hop-dong/${c.id}?tab=tam-ung` }] : [];
    });
  }

  async br329(p: string): Promise<Candidate[]> {
    const contracts = await this.prisma.contract.findMany({ where: { projectCode: p, status: { not: 'DRAFT' } } });
    const f = await figuresOf(this.prisma, contracts);
    return contracts.flatMap((c) => {
      const x = f.get(c.id)!, paid = x.approvedSpend ?? 0n;
      return paid > x.effective ? [{ key: c.id, objectKind: 'contract', objectId: c.id, objectLabel: c.number ?? c.name, content: `${c.number ?? c.name}: trả vượt ${vnd(paid - x.effective)}`, compareValue: `${vnd(paid)} / ${vnd(x.effective)}`, link: `/so-hop-dong/${c.id}?tab=cong-no` }] : [];
    });
  }

  async br334(p: string): Promise<Candidate[]> {
    const [plans, payments] = await Promise.all([
      this.prisma.compensationPlan.findMany({ where: { projectCode: p, status: 'APPROVED' }, include: { lines: true } }),
      this.prisma.compensationPayment.findMany({ where: { projectCode: p, status: 'APPROVED' }, include: { lines: true } }),
    ]);
    const plan = plans.filter((x) => !plans.some((q) => q.replacesId === x.id))[0];
    const paid = payments.flatMap((x) => x.lines).reduce((t, l) => t + big(l.amount), 0n), over = payments.flatMap((x) => x.lines).filter((l) => l.costCode === 'CP1.10').reduce((t, l) => t + big(l.amount), 0n);
    const approved = plan?.lines.reduce((t, l) => t + big(l.amount), 0n) ?? 0n;
    return over > 0n || (plan && paid > approved) ? [{ key: plan?.id ?? p, objectKind: 'compensation-plan', objectId: plan?.id ?? null, objectLabel: plan?.code ?? p, content: 'Chi bồi thường, hỗ trợ vượt phương án đã duyệt', compareValue: `${vnd(paid)} / ${vnd(approved)}`, link: `/btht?project=${p}` }] : [];
  }
  /** BR-318: extra work accepted before the appendix that covers it was signed, or with no appendix at all. */
  async br318(p: string): Promise<Candidate[]> {
    const rows = await this.prisma.contractAcceptance.findMany({ where: { contract: { projectCode: p }, extraValue: { gt: 0 } }, include: { contract: { select: { id: true, number: true, name: true } } } });
    const appendices = new Map((await this.prisma.contractAppendix.findMany({ where: { id: { in: rows.map((r) => r.appendixId).filter((x): x is string => !!x) } }, select: { id: true, number: true, signedOn: true } })).map((a) => [a.id, a]));
    return rows.flatMap((r) => {
      const a = r.appendixId ? appendices.get(r.appendixId) : undefined;
      if (a?.signedOn && a.signedOn <= r.minutesOn) return [];
      const label = r.contract.number ?? r.contract.name;
      return [{ key: r.id, objectKind: 'contract', objectId: r.contract.id, objectLabel: label, content: `${label} nghiệm thu đợt ${r.number}: phát sinh làm trước khi có PLHĐ`,
        compareValue: a ? `PLHĐ ${a.number} ${a.signedOn ? `ký ${day(a.signedOn)}` : 'chưa ký'} / BB ${day(r.minutesOn)}` : `${vnd(big(r.extraValue))} phát sinh chưa gắn PLHĐ`, link: `/so-hop-dong/${r.contract.id}?tab=nghiem-thu` }];
    });
  }

  /** BR-328 (e), (f): tax off its rate by more than TS-T3-VAT-LECH-TOI-DA, or invoices above the effective price. */
  async br328(p: string): Promise<Candidate[]> {
    const [slack, contracts] = await Promise.all([param(this.prisma, 'TS-T3-VAT-LECH-TOI-DA', 1000), this.prisma.contract.findMany({ where: { projectCode: p, status: { not: 'DRAFT' } }, include: { invoices: true } })]);
    const f = await figuresOf(this.prisma, contracts);
    const out: Candidate[] = [];
    for (const c of contracts) {
      const label = c.number ?? c.name;
      for (const i of c.invoices) {
        if (i.vatRate === null) continue;
        const expected = (big(i.beforeTax) * BigInt(Math.round(Number(i.vatRate) * 100))) / 10000n, gap = big(i.tax) - expected;
        if (gap > BigInt(slack) || -gap > BigInt(slack)) out.push({ key: `${i.id}:vat`, objectKind: 'contract', objectId: c.id, objectLabel: label, content: `${label} hóa đơn ${i.symbol}${i.number}: tiền thuế lệch thuế suất ${i.vatRate.toString()}%`, compareValue: `${vnd(big(i.tax))} / ${vnd(expected)}`, link: `/so-hop-dong/${c.id}?tab=hoa-don` });
      }
      const total = c.invoices.reduce((t, i) => t + big(i.total), 0n), eff = f.get(c.id)!.effective;
      if (eff > 0n && total > eff) out.push({ key: `${c.id}:total`, objectKind: 'contract', objectId: c.id, objectLabel: label, content: `${label}: Σ hóa đơn vượt giá HĐ hiệu lực`, compareValue: `${vnd(total)} / ${vnd(eff)}`, link: `/so-hop-dong/${c.id}?tab=hoa-don` });
    }
    return out;
  }

  /** BR-331: a contract stopped or liquidated before its completion acceptance carries «chi phí chìm». */
  async br331(p: string): Promise<Candidate[]> {
    const contracts = await this.prisma.contract.findMany({ where: { projectCode: p, status: { in: ['SUSPENDED', 'CLOSED'] }, acceptances: { none: { kind: 'COMPLETION' } } }, select: { id: true, number: true, name: true, status: true, costCode: true } });
    return contracts.map((c) => ({ key: c.id, level: 'INFO' as const, objectKind: 'contract', objectId: c.id, objectLabel: c.number ?? c.name, content: `${c.number ?? c.name}: ${c.status === 'CLOSED' ? 'thanh lý' : 'tạm dừng'} trước khi hoàn thành — chi phí chìm`, compareValue: c.costCode ?? 'chưa có mã chi phí', link: `/so-hop-dong/${c.id}` }));
  }

  /** BR-338 (b): an approved advance or claim still not paid in full once its payment term (working days) has run out. */
  async br338(p: string, today: string): Promise<Candidate[]> {
    const [fallback, holidays, contracts] = await Promise.all([
      param(this.prisma, 'TS-T3-THANHTOAN-HAN-NGAY-LV', 14), this.prisma.holiday.findMany({ select: { day: true } }),
      this.prisma.contract.findMany({ where: { projectCode: p, status: { not: 'DRAFT' } }, select: { id: true, number: true, name: true, paymentTermDays: true, payments: { where: { status: 'APPROVED' }, select: { id: true, number: true, approvedAt: true, requested: true } } } }),
    ]);
    const cal = new WorkCalendar([1, 2, 3, 4, 5], new Set(holidays.map((h) => day(h.day)!)));
    const claims = contracts.flatMap((c) => c.payments.map((x) => ({ c, x })));
    const spends = await this.prisma.spendRequest.findMany({ where: { paymentClaimId: { in: claims.map((k) => k.x.id) }, status: 'PAID' }, select: { paymentClaimId: true } });
    const paid = new Set(spends.map((s) => s.paymentClaimId));
    return claims.flatMap(({ c, x }) => {
      if (!x.approvedAt || paid.has(x.id)) return [];
      const due = cal.add(vnDay(x.approvedAt), c.paymentTermDays ?? fallback);
      return due < today ? [{ key: x.id, objectKind: 'contract', objectId: c.id, objectLabel: c.number ?? c.name, content: `${c.number ?? c.name} đợt ${x.number}: quá hạn thanh toán, chưa chi đủ`, compareValue: `${vnd(big(x.requested))} · hạn ${due.split('-').reverse().join('/')}`, link: `/thanh-toan?project=${p}&contract=${c.id}&claim=${x.id}`, dueOn: due }] : [];
    });
  }

  /** BR-340: records loaded from the old books, dated before TS-T3-NGAY-BAT-DAU-KIEM-SOAT, that break a rule now blocking. */
  async br340(p: string): Promise<Candidate[]> {
    const start = (await this.prisma.parameter.findUnique({ where: { code: 'TS-T3-NGAY-BAT-DAU-KIEM-SOAT' } }))?.value;
    if (!start) return [];
    const contracts = await this.prisma.contract.findMany({ where: { projectCode: p, status: { not: 'DRAFT' }, sourceKey: { not: null }, OR: [{ signedOn: null }, { signedOn: { lt: new Date(start) } }] } });
    const prices = new Map((await packagePrices(this.prisma, p)).map((x) => [x.id, x]));
    return contracts.flatMap((c) => {
      const broken: string[] = [];
      const pkg = c.packageId ? prices.get(c.packageId) : undefined;
      if (pkg && pkg.control !== null && big(c.value) > pkg.control) broken.push(`giá vượt giá gói ${pkg.code}`);
      if (!c.number) broken.push('thiếu số HĐ');
      if (!c.signedOn) broken.push('thiếu ngày ký');
      return broken.length ? [{ key: c.id, objectKind: 'contract', objectId: c.id, objectLabel: c.number ?? c.name, content: `${c.number ?? c.name}: dữ liệu lịch sử vi phạm quy tắc — ${broken.join(', ')}`, compareValue: `trước ${start.split('-').reverse().join('/')}`, link: `/so-hop-dong/${c.id}` }] : [];
    });
  }
}
