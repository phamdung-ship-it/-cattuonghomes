import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, HttpCode, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { body, fold, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsBoolean, IsIn, IsOptional, IsString, Length } from 'class-validator';
import { Need } from '../access/need';
import { AccessTokenGuard, type AuthedRequest } from '../auth/auth.guard';
import { listParam, paged, pageArgs, type ListQuery } from '../common/list';
import { validityOn, VALIDITY_LABEL } from '../legal/laws';
import { vnDay } from '../positions/positions';
import { PrismaService } from '../prisma.service';
import { day } from '../schedule/schedule.service';

/** «217/2026/NĐ-CP», «05/2024/TT-BXD», «24/2026/QH16»: a law number as the texts cite it. */
export const LAW_NUMBER = /\b\d{1,4}\/(?:\d{4}\/)?[A-ZĐ][A-ZĐ0-9]*(?:-[A-ZĐ0-9]+)*\b/gu;
export const lawNumbers = (text: string) => [...new Set(text.match(LAW_NUMBER) ?? [])];

const MARK = ['', 'OK', 'WRONG'] as const;
const QUEUE = ['QUEUED', 'READING', 'WAITING', 'FAILED', 'UNCLASSIFIED', 'DRAFT', 'DUPLICATE', 'FILED'] as const;
/** «Ưu tiên» of the digitisation queue: what waits on a person first. */
const PRIORITY: Record<string, number> = { WAITING: 1, FAILED: 2, UNCLASSIFIED: 2, DRAFT: 3, QUEUED: 4, READING: 4, DUPLICATE: 5, FILED: 9 };
/** The GPMB milestones the customer's summary shows next to the money. */
const GPMB_MILESTONES = ['MOC-03', 'MOC-04', 'MOC-11', 'MOC-12'];

class LineDto {
  @IsOptional() @IsIn(MARK) partyA?: string;
  @IsOptional() @IsIn(MARK) taxCode?: string;
  @IsOptional() @IsIn(MARK) signedOn?: string;
  @IsOptional() @IsIn(MARK) signer?: string;
  @IsOptional() @IsBoolean() recheck?: boolean;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 300) original?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 1000) note?: string;
}
class NewAudit {
  @IsString() @Length(1, 20) project!: string;
}

/** Mulberry32: the same seed draws the same sample, so an audit can be shown again exactly as it was drawn. */
export function draw<T>(rows: T[], n: number, seed: number): T[] {
  let a = seed >>> 0;
  const rnd = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const pool = [...rows];
  for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [pool[i], pool[j]] = [pool[j]!, pool[i]!]; }
  return pool.slice(0, n);
}
/** Sample size for a population of D contracts: all of a small set, else √D rounded up with at least five. */
export const sampleSize = (d: number) => (d <= 5 ? d : Math.min(d, Math.max(5, Math.ceil(Math.sqrt(d)))));

/** «Hợp đồng thu, pháp lý»: laws cited across our records (E3), the digitisation queue (L2), contract sample audits (L4) and the GPMB summary (L5). */
@Controller()
@UseGuards(AccessTokenGuard)
export class LegalRegisterController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  /** E3 «Đang được dẫn»: every law number our records cite, where, and whether it still applies today. */
  @Get('law-citations')
  async citations(@Query() q: ListQuery) {
    const today = vnDay(new Date());
    const [laws, procedures, items, bases, forms, refs] = await Promise.all([
      this.prisma.lawDocument.findMany({ select: { id: true, number: true, title: true, validFrom: true, validTo: true } }),
      this.prisma.legalProcedure.findMany({ where: { basis: { not: '' } }, select: { code: true, name: true, basis: true } }),
      this.prisma.legalPlanItem.findMany({ where: { basis: { not: '' } }, select: { name: true, basis: true, step: { select: { projectCode: true, name: true } } } }),
      this.prisma.projectDocumentBasis.findMany({ select: { lawNumber: true, article: true, exception: true, document: { select: { id: true, code: true, number: true, projectCode: true } } } }),
      this.prisma.formTemplate.findMany({ where: { issuingCode: { not: '' }, status: 'APPROVED' }, select: { code: true, name: true, issuingCode: true } }),
      this.prisma.stdEntry.findMany({ where: { kind: 'REFERENCE' }, select: { code: true, name: true, detail: true, page: true } }),
    ]);
    const rows: { number: string; article: string; where: string; place: string; href: string; exception: boolean }[] = [
      ...procedures.flatMap((p) => lawNumbers(p.basis).map((n) => ({ number: n, article: '', where: 'Thư viện thủ tục pháp lý', place: `${p.code} ${p.name}`, href: `/thu-tuc-phap-ly?q=${encodeURIComponent(p.code)}`, exception: false }))),
      ...items.flatMap((i) => lawNumbers(i.basis).map((n) => ({ number: n, article: '', where: `Kế hoạch pháp lý dự án ${i.step.projectCode}`, place: `${i.step.name} › ${i.name}`, href: `/phap-ly/checklist?project=${i.step.projectCode}`, exception: false }))),
      ...bases.map((b) => ({ number: b.lawNumber, article: b.article, where: `Sổ văn bản dự án ${b.document.projectCode}`, place: b.document.number || b.document.code, href: `/van-ban/${b.document.id}?project=${b.document.projectCode}`, exception: b.exception })),
      ...forms.map((f) => ({ number: f.issuingCode, article: '', where: 'Kho mẫu biểu', place: `${f.code} ${f.name}`, href: `/mau-bieu?q=${encodeURIComponent(f.code)}`, exception: false })),
      ...refs.flatMap((r) => lawNumbers(String((r.detail as { number?: string }).number ?? r.name)).map((n) => ({ number: n, article: '', where: 'Sổ tay Tiêu chuẩn Cát Tường', place: `${r.code} ${r.name} (trang ${r.page})`, href: '/tieu-chuan-cat-tuong?tab=entries', exception: false }))),
    ];
    const law = new Map(laws.map((l) => [l.number, l]));
    const all = rows.map((r) => {
      const l = law.get(r.number);
      const state = l ? validityOn({ validFrom: day(l.validFrom), validTo: day(l.validTo) }, today) : 'UNKNOWN';
      return { ...r, lawId: l?.id ?? null, title: l?.title ?? null, state, stateLabel: l ? VALIDITY_LABEL[state] : 'Chưa có trong danh mục' };
    });
    const states = listParam(q.state, ['IN_FORCE', 'NOT_YET', 'ENDED', 'UNKNOWN'] as const);
    const needle = q.q?.trim() ? fold(q.q.trim()) : null;
    const shown = all.filter((r) => (!states || states.includes(r.state as never)) && (!needle || fold(`${r.number} ${r.title ?? ''} ${r.place} ${r.where}`).includes(needle)))
      .sort((a, b) => Number(b.state === 'ENDED') - Number(a.state === 'ENDED') || a.number.localeCompare(b.number));
    const page = Math.max(0, Number(q.page) || 0), size = Math.min(100, Math.max(1, Number(q.size) || 20));
    return { total: shown.length, items: shown.slice(page * size, page * size + size), ended: all.filter((r) => r.state === 'ENDED' && !r.exception).length, missing: new Set(all.filter((r) => !r.lawId).map((r) => r.number)).size };
  }

  /** L2 «Hàng đợi số hóa»: the intake items as a queue, oldest waiting first, with how long each has waited. */
  @Get('digitization-queue')
  async queue(@Query() q: ListQuery) {
    const statuses = listParam(q.status, QUEUE);
    const where = { ...(statuses ? { status: { in: statuses } } : { status: { not: 'FILED' as const } }), ...(q.project && { projectCode: { in: q.project.split(',') } }) };
    const [page, counts] = await Promise.all([
      paged(this.prisma.intakeItem.findMany({ where, select: { id: true, projectCode: true, documentId: true, status: true, docType: true, confidence: true, reasons: true, createdAt: true, updatedAt: true, hint: true }, ...pageArgs(q, ['createdAt', 'updatedAt', 'confidence?'], 'createdAt:asc') }), this.prisma.intakeItem.count({ where })),
      this.prisma.intakeItem.groupBy({ by: ['status'], _count: true }),
    ]);
    const files = new Map((await this.prisma.storedFile.findMany({ where: { documentId: { in: page.items.map((i) => i.documentId) }, latest: true }, select: { documentId: true, name: true } })).map((f) => [f.documentId, f.name]));
    const now = Date.now();
    return {
      ...page,
      items: page.items.map((i) => ({ ...i, code: `SH-${i.id.slice(0, 8).toUpperCase()}`, file: files.get(i.documentId) ?? i.hint, waitingDays: i.status === 'FILED' ? 0 : Math.floor((now - i.createdAt.getTime()) / 86_400_000), priority: PRIORITY[i.status] ?? 5 })),
      counts: Object.fromEntries(counts.map((c) => [c.status, c._count])),
    };
  }

  @Get('contract-sample-audits')
  async audits(@Query() q: ListQuery) {
    const where = { ...(q.project && { projectCode: { in: q.project.split(',') } }), ...(q.status && { status: { in: q.status.split(',') } }) };
    const page = await paged(this.prisma.contractSampleAudit.findMany({ where, include: { lines: { select: { partyA: true, taxCode: true, signedOn: true, signer: true } } }, ...pageArgs(q, ['createdAt', 'code'], 'createdAt:desc') }), this.prisma.contractSampleAudit.count({ where }));
    return { ...page, items: page.items.map(({ lines, ...a }) => ({ ...a, actual: lines.length, checked: lines.filter(done).length, wrong: lines.filter(wrong).length })) };
  }

  @Get('contract-sample-audits/:id')
  async audit(@Param('id', ParseUUIDPipe) id: string) {
    const a = await this.prisma.contractSampleAudit.findUnique({ where: { id }, include: { lines: { orderBy: [{ mandatory: 'desc' }, { contractId: 'asc' }] } } });
    if (!a) throw new NotFoundException('Không tìm thấy đợt kiểm mẫu.');
    const contracts = new Map((await this.prisma.contract.findMany({ where: { id: { in: a.lines.map((l) => l.contractId) } }, select: { id: true, number: true, name: true, kind: true, contractor: true, signedOn: true, value: true } })).map((c) => [c.id, c]));
    return { ...a, lines: a.lines.map((l) => { const c = contracts.get(l.contractId); return { ...l, contract: c && { ...c, signedOn: day(c.signedOn), value: c.value.toString() } }; }) };
  }

  /** «Tạo đợt kiểm»: draws the sample from the project's signed contracts; the largest three are always in it. */
  @Post('contract-sample-audits')
  @Need('pm.vouchers.confirm')
  async createAudit(@Body(body(NewAudit)) dto: NewAudit, @Req() req: AuthedRequest) {
    const all = await this.prisma.contract.findMany({ where: { projectCode: dto.project, status: { not: 'DRAFT' } }, select: { id: true, value: true }, orderBy: { value: 'desc' } });
    if (!all.length) throw new BadRequestException('Dự án chưa có hợp đồng đã ký để kiểm mẫu.');
    const n = sampleSize(all.length);
    const mandatory = all.slice(0, Math.min(3, n));
    const seed = Math.floor(Math.random() * 2 ** 31);
    const rest = draw(all.slice(mandatory.length), n - mandatory.length, seed);
    const year = new Date().getFullYear();
    const code = `KM-${dto.project}-${year}-${String((await this.prisma.contractSampleAudit.count({ where: { code: { startsWith: `KM-${dto.project}-${year}-` } } })) + 1).padStart(2, '0')}`;
    const a = await this.prisma.contractSampleAudit.create({
      data: { code, projectCode: dto.project, population: all.length, required: n, seed, createdById: req.auth.sub, lines: { create: [...mandatory.map((c) => ({ contractId: c.id, mandatory: true })), ...rest.map((c) => ({ contractId: c.id }))] } },
    });
    return { id: a.id, code };
  }

  @Patch('contract-sample-audits/:id/lines/:lineId')
  @Need('pm.vouchers.confirm')
  async check(@Param('id', ParseUUIDPipe) id: string, @Param('lineId', ParseUUIDPipe) lineId: string, @Body(body(LineDto)) dto: LineDto, @Req() req: AuthedRequest) {
    const l = await this.prisma.contractSampleAuditLine.findFirst({ where: { id: lineId, auditId: id }, include: { audit: { select: { status: true, createdById: true } } } });
    if (!l) throw new NotFoundException('Không tìm thấy dòng kiểm.');
    if (l.audit.status !== 'OPEN') throw new ConflictException('Đợt kiểm đã chốt, không sửa được.');
    // BR-544f: whoever drew the sample does not mark it.
    if (l.audit.createdById === req.auth.sub) throw new ForbiddenException('Người tạo đợt kiểm không tự kiểm mẫu của đợt.');
    const next = { ...l, ...dto };
    if (wrong(next) && (next.note ?? '').trim().length < 10) throw new BadRequestException('Dòng sai cần ghi chú ít nhất 10 ký tự.');
    await this.prisma.contractSampleAuditLine.update({ where: { id: lineId }, data: { ...dto, checkedById: req.auth.sub, checkedAt: new Date() } });
    return { ok: true };
  }

  @Post('contract-sample-audits/:id/close')
  @HttpCode(200)
  @Need('pm.vouchers.confirm')
  async close(@Param('id', ParseUUIDPipe) id: string) {
    const a = await this.prisma.contractSampleAudit.findUnique({ where: { id }, include: { lines: true } });
    if (!a) throw new NotFoundException('Không tìm thấy đợt kiểm mẫu.');
    if (a.status !== 'OPEN') throw new ConflictException('Đợt kiểm đã chốt.');
    if (!a.lines.every(done)) throw new BadRequestException('Còn hợp đồng chưa kiểm đủ bốn trường.');
    await this.prisma.contractSampleAudit.update({ where: { id }, data: { status: 'CLOSED', closedAt: new Date() } });
    return { ok: true };
  }

  /** L5 «GPMB tổng hợp»: area by land type, approved against paid by cost item, per batch. Counts only, never households. */
  @Get('projects/:project/clearance-summary')
  @Need('pm.legal', 'pm.contracts.view', 'fin.view', 'pm.legal.view')
  async clearance(@Param('project') project: string) {
    const [plans, milestones] = await Promise.all([
      this.prisma.compensationPlan.findMany({ where: { projectCode: project, status: { not: 'REJECTED' } }, include: { lines: { orderBy: { sortOrder: 'asc' } }, lands: { orderBy: { sortOrder: 'asc' } }, payments: { where: { status: 'APPROVED' }, include: { lines: true } } }, orderBy: { code: 'asc' } }),
      this.prisma.projectMilestone.findMany({ where: { projectCode: project, defCode: { in: GPMB_MILESTONES } }, select: { id: true, code: true, displayName: true, status: true, actualOn: true, forecastOn: true }, orderBy: { code: 'asc' } }),
    ]);
    const n = (v: { toString(): string } | null | undefined) => Number(v?.toString() ?? 0);
    const batches = plans.map((p) => {
      const paidBy = new Map<string, number>();
      for (const pay of p.payments) for (const l of pay.lines) paidBy.set(l.costCode, (paidBy.get(l.costCode) ?? 0) + n(l.amount));
      const lines = p.lines.map((l) => ({ costCode: l.costCode, description: l.description, approved: n(l.amount), paid: paidBy.get(l.costCode) ?? 0 })).map((l) => ({ ...l, difference: l.approved - l.paid }));
      return {
        id: p.id, code: p.code, batch: p.batch, decisionRef: p.decisionRef, decidedOn: day(p.decidedOn), status: p.status, area: n(p.areaM2), households: p.households, organizations: p.organizations, parcels: p.parcels,
        lands: p.lands.map((l) => ({ code: l.landCode, name: l.landName, group: l.landGroup, area: n(l.areaM2) })),
        lines, approved: lines.reduce((s, l) => s + l.approved, 0), paid: lines.reduce((s, l) => s + l.paid, 0), payments: p.payments.length,
        householdList: (p.households ?? 0) > 0,
      };
    });
    return {
      kpi: { area: batches.reduce((s, b) => s + b.area, 0), households: batches.reduce((s, b) => s + (b.households ?? 0), 0), organizations: batches.reduce((s, b) => s + (b.organizations ?? 0), 0), approved: batches.reduce((s, b) => s + b.approved, 0), paid: batches.reduce((s, b) => s + b.paid, 0) },
      batches, milestones: milestones.map((m) => ({ ...m, actualOn: day(m.actualOn), forecastOn: day(m.forecastOn) })),
    };
  }
}

const marks = (l: { partyA: string; taxCode: string; signedOn: string; signer: string }) => [l.partyA, l.taxCode, l.signedOn, l.signer];
const done = (l: { partyA: string; taxCode: string; signedOn: string; signer: string }) => marks(l).every(Boolean);
const wrong = (l: { partyA: string; taxCode: string; signedOn: string; signer: string }) => marks(l).includes('WRONG');
