import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Post, Query, Req, UseGuards } from '@nestjs/common';
import { can } from '@home/auth';
import { body, fold, trim, lines } from '@home/server-kit';
import { randomUUID } from 'node:crypto';
import { buffer } from 'node:stream/consumers';
import { openFile, saveFile } from '../files/storage';
import { Transform } from 'class-transformer';
import { IsBoolean, IsIn, IsNumberString, IsOptional, IsString, IsUUID, Length } from 'class-validator';
import { Need } from '../access/need';
import { AccessTokenGuard, type AuthedRequest } from '../auth/auth.guard';
import { friendlyWriteError } from '../common/list';
import type { InspectionKind, PrismaClient } from '../generated/prisma/client';
import { vnDay } from '../positions/positions';
import { ApprovalsService } from '../approvals/approvals.service';
import type { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { SIGNER } from './site-logs.controller';
import { PapersService } from '../schedule/papers.service';
import { addDays } from '../schedule/plan';
import { day } from '../schedule/schedule.service';
import { ceilingState, fromMilli, milli, NCR_DAYS, NCR_SEVERE_DAYS, requestBlockers } from './rules';

/** Spec 8.1 / mock-up «Xin ngoại lệ»: an inspection past gate C-02, asked by the site and approved by Trưởng phòng QLDA. */
const OVERRIDE_RULE = 'INSPECTION_OVERRIDE';
interface Asked { dto: CreateInspection & { activity: string }; by: string; blockers: string[] }

class CreateInspection {
  @IsString() @Length(1, 20) projectCode!: string;
  @IsString() @Length(1, 20) lotCode!: string;
  @Transform(trim) @IsString() @Length(1, 200) location!: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 300) activity?: string;
  @IsOptional() @IsUUID() itemId?: string | null;
  @IsOptional() @IsNumberString() quantity?: string | null;
  @IsOptional() @IsUUID() drawingId?: string | null;
  @IsOptional() @IsIn(['HOLD', 'WITNESS']) kind?: InspectionKind;
  /** Gate C-02 passed by exception: the reason, kept on the record. */
  @IsOptional() @Transform(trim) @IsString() @Length(0, 1000) override?: string;
}

class ResultDto {
  @IsIn(['PASSED', 'FAILED']) status!: 'PASSED' | 'FAILED';
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) result?: string;
  @IsOptional() @IsBoolean() severe?: boolean;
}

class CloseDto {
  @Transform(lines) @IsString() @Length(1, 2000) note!: string;
}

type Db = Pick<PrismaClient, 'inspection'>;

/** «Móng trục 1–5», «móng  truc 1-5» and «Móng trục 1 - 5» are one place: a typed dash or accent must not slip past an open nonconformity. */
export const placeKey = (s: string) => fold(s).replace(/[‐-―−]/g, '-').replace(/\s*-\s*/g, '-').replace(/\s+/g, ' ').trim();

/** Gate C-02 at one place of one lot, from what is already recorded there. */
export async function placeBlockers(db: Db, project: string, lot: string, location: string): Promise<string[]> {
  const all = await db.inspection.findMany({
    where: { projectCode: project, lotCode: lot },
    select: { number: true, activity: true, status: true, signedAt: true, ncrNumber: true, ncrClosedAt: true, location: true },
    orderBy: { number: 'asc' },
  });
  return requestBlockers(all.filter((r) => placeKey(r.location) === placeKey(location)));
}

/** Signed acceptances of a bill line: what counts toward quantity and payment (gates C-03, C-04). */
export async function acceptedOf(db: Db, itemIds: string[]): Promise<Map<string, bigint>> {
  const rows = await db.inspection.findMany({ where: { itemId: { in: itemIds }, status: 'PASSED', signedAt: { not: null } }, select: { itemId: true, quantity: true } });
  const out = new Map<string, bigint>();
  for (const r of rows) out.set(r.itemId!, (out.get(r.itemId!) ?? 0n) + milli(r.quantity));
  return out;
}

/** CL-02..CL-06: acceptance requests, results, signed minutes and the nonconformities they raise. */
@Controller('inspections')
export class InspectionsController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(PapersService) private readonly papers: PapersService,
    @Inject(ApprovalsService) private readonly approvals: ApprovalsService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
  ) {
    approvals.onApproved(OVERRIDE_RULE, async (r) => {
      const p = r.payload as unknown as Asked;
      await this.insert(p.dto, r.createdById, `${p.by}: ${p.dto.override} (vượt: ${p.blockers.join('; ')}; Trưởng phòng QLDA duyệt)`);
    });
  }

  @Get()
  @UseGuards(AccessTokenGuard)
  async list(@Query('project') project: string) {
    const today = vnDay(new Date());
    const rows = await this.prisma.inspection.findMany({
      where: { projectCode: project ?? '' },
      include: { item: { select: { code: true, name: true, unit: true } }, drawing: { select: { code: true, revision: true, status: true } } },
      orderBy: { number: 'desc' },
    });
    const ids = [...new Set(rows.flatMap((r) => [r.requestedById, r.checkedById, r.signedById].filter((x): x is string => !!x)))];
    const people = new Map((await this.prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, fullName: true } })).map((u) => [u.id, u.fullName]));
    const files = await this.prisma.storedFile.groupBy({ by: ['ownerId'], where: { ownerType: 'inspection', ownerId: { in: rows.map((r) => r.id) }, deletedAt: null }, _count: true });
    const count = new Map(files.map((f) => [f.ownerId, f._count]));
    return {
      today,
      rows: rows.map((r) => ({
        ...r, ncrDue: day(r.ncrDue), quantity: r.quantity?.toString() ?? null,
        requestedBy: people.get(r.requestedById) ?? '', checkedBy: r.checkedById ? people.get(r.checkedById) ?? '' : null, signedBy: r.signedById ? people.get(r.signedById) ?? '' : null,
        ncr: r.ncrNumber ? (r.ncrClosedAt ? 'closed' : day(r.ncrDue)! < today ? 'overdue' : 'open') : null,
        files: count.get(r.id) ?? 0,
      })),
    };
  }

  /** What the request form shows before sending: the conditions gate C-02 finds unmet at that place. */
  @Get('check')
  @UseGuards(AccessTokenGuard)
  check(@Query('project') project: string, @Query('lot') lot: string, @Query('location') location: string) {
    return location?.trim() && lot ? placeBlockers(this.prisma, project, lot, location) : [];
  }

  /**
   * The site sends; PMO-01 or BOD-01 may send one past gate C-02 themselves, with the reason. Anyone else asks
   * Trưởng phòng QLDA for the exception, and the request is sent once it is approved.
   */
  @Post()
  @Need('pm.site', 'pm.gate.override')
  async create(@Body(body(CreateInspection)) dto: CreateInspection, @Req() req: AuthedRequest) {
    if (!(await this.prisma.lot.findUnique({ where: { projectCode_code: { projectCode: dto.projectCode, code: dto.lotCode } } }))) throw new BadRequestException('Gói không có trong dự án.');
    let activity = dto.activity ?? '';
    if (dto.itemId) {
      const item = await this.prisma.contractItem.findFirst({ where: { id: dto.itemId, contract: { projectCode: dto.projectCode, lotCode: dto.lotCode } } });
      if (!item) throw new BadRequestException('Công tác không thuộc hợp đồng của gói.');
      activity = item.name;
    }
    if (!activity) throw new BadRequestException('Chọn hoặc ghi công tác cần nghiệm thu.');
    if (dto.quantity && !dto.itemId) throw new BadRequestException('Khối lượng chỉ ghi khi công tác lấy từ bảng khối lượng hợp đồng.');
    // Gate C-06: only a sheet released for construction may be built from.
    if (dto.drawingId && !(await this.prisma.drawing.findFirst({ where: { id: dto.drawingId, projectCode: dto.projectCode, status: 'ISSUED' } }))) throw new BadRequestException('Chỉ chọn được bản vẽ đã phát hành thi công.');
    const blockers = await placeBlockers(this.prisma, dto.projectCode, dto.lotCode, dto.location);
    let override: string | null = null;
    if (blockers.length) {
      if (!dto.override) throw new ConflictException({ message: `Chưa gửi được yêu cầu nghiệm thu: ${blockers.join('; ')}.`, blockers });
      if (!can(req.auth, 'pm.gate.override')) {
        if (!can(req.auth, 'pm.site')) throw new ForbiddenException('Bạn chưa có quyền gửi yêu cầu nghiệm thu.');
        const asked: Asked = { dto: { ...dto, activity }, by: req.auth.name, blockers };
        await this.approvals.submit({
          ruleCode: OVERRIDE_RULE, docRef: `${dto.projectCode}/${dto.lotCode}/${dto.location}`, title: `Ngoại lệ nghiệm thu ${dto.lotCode} · ${dto.location} · ${activity}`,
          link: `/nghiem-thu?project=${dto.projectCode}`, amount: 0, projectCode: dto.projectCode, createdById: req.auth.sub, payload: JSON.parse(JSON.stringify(asked)) as Prisma.InputJsonValue,
        });
        return { pending: true };
      }
      override = `${req.auth.name}: ${dto.override} (vượt: ${blockers.join('; ')})`;
    }
    return this.insert({ ...dto, activity }, req.auth.sub, override);
  }

  private async insert(dto: CreateInspection & { activity: string }, userId: string, override: string | null) {
    const last = await this.prisma.inspection.aggregate({ where: { projectCode: dto.projectCode }, _max: { number: true } });
    const made = await this.prisma.inspection.create({
      data: { projectCode: dto.projectCode, number: (last._max.number ?? 0) + 1, lotCode: dto.lotCode, location: dto.location, activity: dto.activity, itemId: dto.itemId || null, quantity: dto.quantity || null, drawingId: dto.drawingId || null, kind: dto.kind ?? 'HOLD', requestedById: userId, override },
    }).catch((e) => friendlyWriteError(e, { unique: 'Vừa có yêu cầu khác cùng số; gửi lại.' }));
    await this.notifications.notify((await this.notifications.holdersOf(SIGNER)).filter((u) => u !== userId), { title: `Yêu cầu nghiệm thu số ${made.number} · ${dto.lotCode} chờ kiểm tra`, body: `${dto.activity} · ${dto.location}`, link: `/nghiem-thu?project=${dto.projectCode}&open=${made.id}` });
    return made;
  }

  /** Sent by mistake: the requester withdraws it while nobody has checked it. */
  @Delete(':id')
  @Need('pm.site', 'pm.site.sign')
  async withdraw(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const cur = await this.find(id);
    if (cur.status !== 'REQUESTED') throw new ConflictException('Yêu cầu đã có kết quả kiểm tra, không rút được.');
    if (cur.requestedById !== req.auth.sub) throw new ForbiddenException('Chỉ người gửi rút được yêu cầu nghiệm thu.');
    await this.prisma.storedFile.updateMany({ where: { ownerType: 'inspection', ownerId: id, deletedAt: null }, data: { deletedAt: new Date(), deletedById: req.auth.sub } });
    await this.prisma.inspection.delete({ where: { id } });
    return { ok: true };
  }

  /** CL-03: a failed check raises its nonconformity at once, due in 7 days or 3 when severe. */
  @Post(':id/result')
  @Need('pm.site', 'pm.site.sign')
  async result(@Param('id', ParseUUIDPipe) id: string, @Body(body(ResultDto)) dto: ResultDto, @Req() req: AuthedRequest) {
    const cur = await this.find(id);
    if (cur.status !== 'REQUESTED') throw new ConflictException('Yêu cầu này đã có kết quả.');
    const data = { status: dto.status, result: dto.result ?? '', checkedById: req.auth.sub, checkedAt: new Date() };
    if (dto.status === 'PASSED') {
      const saved = await this.prisma.inspection.update({ where: { id }, data });
      await this.tell(saved, [saved.requestedById, ...(await this.notifications.holdersOf(SIGNER))].filter((u) => u !== req.auth.sub), 'đạt, chờ ký biên bản');
      return saved;
    }
    const raised = await this.prisma.inspection.count({ where: { projectCode: cur.projectCode, ncrNumber: { not: null } } });
    const severe = !!dto.severe;
    const saved = await this.prisma.inspection.update({
      where: { id },
      data: { ...data, ncrNumber: `KPH-${String(raised + 1).padStart(3, '0')}`, ncrSevere: severe, ncrDue: new Date(addDays(vnDay(new Date()), severe ? NCR_SEVERE_DAYS : NCR_DAYS)) },
    });
    await this.tell(saved, [saved.requestedById].filter((u) => u !== req.auth.sub), `không đạt, phiếu ${saved.ncrNumber} phải khắc phục`);
    return saved;
  }

  /** The bell names the request and what happened to it, and opens it. */
  private async tell(i: { id: string; number: number; projectCode: string; lotCode: string; activity: string; location: string }, users: string[], what: string) {
    await this.notifications.notify(users, { title: `Nghiệm thu số ${i.number} · ${i.lotCode} ${what}`, body: `${i.activity} · ${i.location}`, link: `/nghiem-thu?project=${i.projectCode}&open=${i.id}` });
  }

  /** CL-04: the minutes count only once signed with their file (C-03), and never past the ceiling (C-04). */
  @Post(':id/sign')
  @Need('pm.site.sign')
  async sign(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const cur = await this.find(id);
    if (cur.status !== 'PASSED') throw new ConflictException('Chỉ ký biên bản của yêu cầu đã đạt.');
    if (cur.signedAt) throw new ConflictException('Biên bản đã ký.');
    if (cur.requestedById === req.auth.sub) throw new ForbiddenException('Người gửi yêu cầu không tự ký nghiệm thu.');
    if (!(await this.prisma.storedFile.count({ where: { ownerType: 'inspection', ownerId: id, deletedAt: null } }))) throw new BadRequestException('Đính kèm biên bản nghiệm thu đã ký trước khi xác nhận.');
    if (cur.itemId && cur.quantity) {
      const item = (await this.prisma.contractItem.findUnique({ where: { id: cur.itemId } }))!;
      const accepted = ((await acceptedOf(this.prisma, [cur.itemId])).get(cur.itemId) ?? 0n) + milli(cur.quantity);
      const cap = milli(item.quantity) + milli(item.extraQuantity);
      if (ceilingState(accepted, milli(item.quantity), milli(item.extraQuantity)).used > 1) {
        throw new ConflictException(`${item.code} ${item.name}: ký lần này thì tổng nghiệm thu lên ${vnQty(fromMilli(accepted))} ${item.unit}, vượt khối lượng hợp đồng ${vnQty(fromMilli(cap))} ${item.unit}. Nếu có phụ lục phát sinh đã ký, ghi khối lượng phát sinh ở Khối lượng, thanh toán rồi ký lại.`);
      }
    }
    const signed = await this.prisma.inspection.update({ where: { id }, data: { signedById: req.auth.sub, signedAt: new Date() } });
    await this.papers.sync(signed.projectCode, req.auth.sub);
    if (signed.itemId) await this.tell(signed, [signed.requestedById, ...(await this.notifications.holdersOf('HOME-PMO-04'))].filter((u) => u !== req.auth.sub), 'đã ký, khối lượng được tính vào thanh toán');
    return signed;
  }

  /** Papers of the lot already in the dossier, acceptance minutes first: the signed minutes are picked from here, not uploaded again. */
  @Get(':id/papers')
  @UseGuards(AccessTokenGuard)
  async papersOf(@Param('id', ParseUUIDPipe) id: string) {
    const cur = await this.find(id);
    const filed = await this.prisma.intakeItem.findMany({ where: { projectCode: cur.projectCode, status: 'FILED', result: { path: ['filed', 'lotCode'], equals: cur.lotCode } }, select: { documentId: true, docType: true, confirmedAt: true, updatedAt: true }, orderBy: { updatedAt: 'desc' } });
    const files = await this.prisma.storedFile.findMany({ where: { documentId: { in: filed.map((f) => f.documentId) }, latest: true, deletedAt: null }, select: { id: true, name: true, documentId: true } });
    const byDoc = new Map(files.map((f) => [f.documentId, f]));
    const minutes = (t: string | null) => (t === 'ACCEPTANCE' ? 0 : 1);
    return filed.filter((f) => byDoc.has(f.documentId)).sort((a, b) => minutes(a.docType) - minutes(b.docType)).map((f) => ({ id: byDoc.get(f.documentId)!.id, name: byDoc.get(f.documentId)!.name }));
  }

  /** Attaches a copy of a dossier file to the request as its minutes, so deleting either one leaves the other whole. */
  @Post(':id/papers/:fileId')
  @Need('pm.site', 'pm.site.sign')
  async attachPaper(@Param('id', ParseUUIDPipe) id: string, @Param('fileId', ParseUUIDPipe) fileId: string, @Req() req: AuthedRequest) {
    const cur = await this.find(id);
    if (cur.signedAt) throw new ConflictException('Biên bản đã ký.');
    const f = await this.prisma.storedFile.findUnique({ where: { id: fileId } });
    const folder = f && !f.deletedAt && f.ownerType === 'dossier' ? await this.prisma.dossierFolder.findUnique({ where: { id: f.ownerId }, select: { projectCode: true } }) : null;
    if (!f || folder?.projectCode !== cur.projectCode) throw new NotFoundException('Không tìm thấy tài liệu trong kho của dự án.');
    const copy = randomUUID(), storageKey = randomUUID();
    await saveFile(storageKey, await buffer(await openFile(f.storageKey)));
    return this.prisma.storedFile.create({
      data: { id: copy, documentId: copy, version: 1, storageKey, name: f.name, mime: f.mime, size: f.size, sha256: f.sha256, ownerType: 'inspection', ownerId: id, uploadedById: req.auth.sub },
      select: { id: true, name: true },
    });
  }

  /** CL-06: the supervisor closes the nonconformity once the fix is shown. */
  @Post(':id/close-ncr')
  @Need('pm.site.sign')
  async closeNcr(@Param('id', ParseUUIDPipe) id: string, @Body(body(CloseDto)) dto: CloseDto, @Req() req: AuthedRequest) {
    const cur = await this.find(id);
    if (!cur.ncrNumber || cur.ncrClosedAt) throw new ConflictException('Không có phiếu không phù hợp đang mở.');
    const saved = await this.prisma.inspection.update({ where: { id }, data: { ncrClosedAt: new Date(), ncrClosedById: req.auth.sub, result: `${cur.result}${cur.result ? '\n' : ''}Khắc phục: ${dto.note}` } });
    await this.tell(saved, [saved.requestedById].filter((u) => u !== req.auth.sub), `đã đóng phiếu ${saved.ncrNumber}`);
    return saved;
  }

  private async find(id: string) {
    const cur = await this.prisma.inspection.findUnique({ where: { id } });
    if (!cur) throw new NotFoundException('Không tìm thấy yêu cầu nghiệm thu.');
    return cur;
  }
}

const vnQty = (v: string) => Number(v).toLocaleString('vi-VN', { maximumFractionDigits: 3 });
