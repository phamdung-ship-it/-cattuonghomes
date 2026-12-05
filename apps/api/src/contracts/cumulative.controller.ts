import { BadRequestException, Controller, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { Need } from '../access/need';
import { paged, pageArgs, searchWhere, type ListQuery } from '../common/list';
import type { PaymentClaim } from '../generated/prisma/client';
import { PrismaService } from '../prisma.service';
import { day } from '../schedule/schedule.service';
import { claimHash } from '../site/payments.controller';
import { advanceBalance, figuresOf } from './figures';

const big = (v: { toFixed(n: number): string } | null | undefined) => BigInt(v?.toFixed(0) ?? '0');
const QUANTITIES = [['current', 'Giá trị nghiệm thu đưa vào thanh toán'], ['recovery', 'Thu hồi tạm ứng'], ['retention', 'Giữ lại'], ['penalty', 'Phạt, khấu trừ'], ['requested', 'Số đề nghị (net)']] as const;

/** SCR-T3-13 «Lũy kế thanh toán», from the claims as they were approved; nothing is stored twice. */
@Controller('payment-cumulative')
export class CumulativeController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  /** Project mode: one row per contract that has claims or advances. */
  @Get()
  @Need('pm.contracts.view')
  async list(@Query() q: ListQuery) {
    if (!q.project) return { items: [], total: 0 };
    const where = { projectCode: q.project, status: { not: 'DRAFT' as const }, OR: [{ payments: { some: {} } }, { advances: { some: {} } }], ...searchWhere(q.q) };
    const page = await paged(this.prisma.contract.findMany({ where, include: { payments: { orderBy: { number: 'asc' } } }, ...pageArgs(q, ['number', 'contractor'], 'number:asc') }), this.prisma.contract.count({ where }));
    const figures = await figuresOf(this.prisma, page.items);
    return {
      ...page,
      items: page.items.map((c) => {
        const f = figures.get(c.id)!;
        const approved = c.payments.filter((p) => p.status === 'APPROVED');
        const last = c.payments.filter((p) => p.status !== 'REJECTED').at(-1);
        return {
          id: c.id, number: c.number, name: c.name, contractor: c.contractor, claims: approved.length,
          latest: last ? { number: last.number, periodTo: day(last.periodTo), status: last.status } : null,
          accepted: f.accepted.toString(), net: approved.reduce((s, p) => s + big(p.requested), 0n).toString(), retained: f.retained.toString(),
        };
      }),
    };
  }

  /**
   * «Kiểm tra bản PDF»: a 64-hex code is either the content code printed on an approved request (the claim's hash when it
   * was approved) or the SHA-256 of a stored file. A content code matches only while the claim still hashes to it.
   */
  @Get('verify')
  @Need('pm.contracts.view')
  async verify(@Query('project') project: string, @Query('code') raw: string) {
    const code = (raw ?? '').replace(/\s+/g, '').toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(code)) throw new BadRequestException('Mã phải gồm 64 ký tự 0–9, a–f.');
    const claim = await this.prisma.paymentClaim.findFirst({ where: { contentHash: code, contract: { projectCode: project ?? '' } }, include: { contract: { select: { id: true, number: true, name: true } } } });
    if (claim) {
      return { kind: 'CONTENT', intact: claimHash(claim) === code && claim.status === 'APPROVED', claim: { id: claim.id, number: claim.number, periodTo: day(claim.periodTo), approvedAt: claim.approvedAt, contract: claim.contract } };
    }
    const file = await this.prisma.storedFile.findFirst({ where: { sha256: code, deletedAt: null }, select: { id: true, name: true, createdAt: true, latest: true } });
    if (file) return { kind: 'FILE', intact: file.latest, file };
    return { kind: null, intact: false };
  }

  /** Contract mode: the five quantities before, in and up to one claim, and the reference lines under them. */
  @Get(':id')
  @Need('pm.contracts.view')
  async one(@Param('id', ParseUUIDPipe) id: string, @Query('claim') claimId?: string) {
    const c = await this.prisma.contract.findUnique({ where: { id }, include: { payments: { where: { status: { not: 'REJECTED' } }, orderBy: { number: 'asc' } } } });
    if (!c) throw new NotFoundException('Không tìm thấy hợp đồng.');
    const f = (await figuresOf(this.prisma, [c])).get(id)!;
    const claim = c.payments.find((p) => p.id === claimId) ?? c.payments.at(-1) ?? null;
    const sum = (rows: PaymentClaim[], k: (typeof QUANTITIES)[number][0]) => rows.reduce((s, p) => s + big(p[k]), 0n);
    const before = claim ? c.payments.filter((p) => p.number < claim.number && p.status === 'APPROVED') : [];
    let running = 0n;
    const periods = c.payments.map((p) => {
      if (p.status === 'APPROVED') running += big(p.requested);
      return { id: p.id, number: p.number, periodTo: day(p.periodTo), status: p.status, requested: p.requested.toFixed(0), toDate: (running + (p.status === 'APPROVED' ? 0n : big(p.requested))).toString() };
    });
    const netToDate = claim ? sum(before, 'requested') + big(claim.requested) : 0n;
    const left = f.effective - f.advanced - netToDate;
    return {
      contract: { id: c.id, number: c.number, name: c.name, contractor: c.contractor },
      claim: claim ? { id: claim.id, number: claim.number, periodTo: day(claim.periodTo), status: claim.status, approved: claim.status === 'APPROVED' } : null,
      matrix: claim ? QUANTITIES.map(([k, label]) => {
        const prev = sum(before, k), now = big(claim[k]);
        return { key: k, label, previous: prev.toString(), current: now.toString(), toDate: (prev + now).toString() };
      }) : [],
      reference: {
        effective: f.effective.toString(), accepted: f.accepted.toString(), advanced: f.advanced.toString(), advanceBalance: advanceBalance(f).toString(),
        remaining: (left > 0n ? left : 0n).toString(), overpaid: (left < 0n ? -left : 0n).toString(),
      },
      periods,
    };
  }
}
