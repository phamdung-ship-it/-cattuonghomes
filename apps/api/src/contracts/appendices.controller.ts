import { BadRequestException, Body, ConflictException, Controller, Delete, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, Req } from '@nestjs/common';
import { body, fold, trim, lines } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsDateString, IsOptional, IsString, IsUUID, Length, Matches } from 'class-validator';
import { Need } from '../access/need';
import type { AuthedRequest } from '../auth/auth.guard';
import { ApprovalsService } from '../approvals/approvals.service';
import { lapsed } from '../approvals/lapsed';
import { friendlyWriteError } from '../common/list';
import type { ContractAppendix, Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma.service';
import { day } from '../schedule/schedule.service';
import { blockers, moneyOf } from './money';

/** Quy chế tài chính Điều 4's line for variations and price changes of a construction contract. */
export const APPENDIX_RULE = 'VARIATION';
const SIGNED_MONEY = /^-?\d{1,16}$/;

class AppendixFields {
  @IsOptional() @Transform(trim) @IsString() @Length(1, 60) number?: string;
  @IsOptional() @Matches(SIGNED_MONEY) value?: string;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 4000) content?: string;
}

class CreateAppendix extends AppendixFields {
  @IsUUID() contractId!: string;
  @IsOptional() @IsUUID() designChangeId?: string | null;
  @Transform(trim) @IsString() @Length(1, 60) declare number: string;
  @Matches(SIGNED_MONEY) declare value: string;
}

class SignDto {
  @IsDateString({ strict: true }) signedOn!: string;
}

const view = (a: ContractAppendix) => ({ ...a, value: a.value.toFixed(0), signedOn: day(a.signedOn) });
const link = (c: { id: string; projectCode: string }) => `/so-hop-dong?project=${c.projectCode}&tab=thi-cong&contract=${c.id}`;

/** HD-06: appendices of a contract; a signed one adds its value to the contract's appendix value. */
@Controller('contract-appendices')
export class AppendicesController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(ApprovalsService) private readonly approvals: ApprovalsService,
  ) {
    approvals.onApproved(APPENDIX_RULE, async (r) => {
      const id = (r.payload as { appendixId: string }).appendixId;
      const moved = await this.prisma.contractAppendix.updateMany({ where: { id, status: 'PENDING' }, data: { status: 'APPROVED' } });
      if (!moved.count) throw new ConflictException('Phụ lục này không còn chờ duyệt.');
    });
  }

  @Get()
  @Need('pm.contracts.view')
  async list(@Query('contract') contract: string) {
    const rows = await this.catchUp(await this.prisma.contractAppendix.findMany({ where: { contractId: contract ?? '' }, orderBy: { createdAt: 'asc' } }));
    const changes = new Map((await this.prisma.designChange.findMany({ where: { id: { in: rows.map((r) => r.designChangeId).filter((x): x is string => !!x) } }, select: { id: true, number: true, title: true } })).map((c) => [c.id, c]));
    return rows.map((a) => ({ ...view(a), designChange: a.designChangeId ? changes.get(a.designChangeId) ?? null : null }));
  }

  @Post()
  @Need('pm.contracts')
  async create(@Body(body(CreateAppendix)) dto: CreateAppendix, @Req() req: AuthedRequest) {
    const contract = await this.contract(dto.contractId);
    if (contract.status !== 'ACTIVE' && contract.status !== 'SUSPENDED') throw new ConflictException('Chỉ lập phụ lục cho hợp đồng đã ký, chưa thanh lý.');
    if (dto.designChangeId) {
      const change = await this.prisma.designChange.findUnique({ where: { id: dto.designChangeId }, include: { appendices: { select: { number: true } } } });
      if (!change || change.projectCode !== contract.projectCode) throw new BadRequestException('Thay đổi thiết kế không thuộc dự án của hợp đồng.');
      if (change.status !== 'APPROVED') throw new ConflictException('Thay đổi thiết kế chưa được duyệt.');
      if (change.appendices.length) throw new ConflictException(`Thay đổi này đã có phụ lục ${change.appendices[0]!.number}.`);
    }
    const created = await this.prisma.contractAppendix.create({
      data: { contractId: dto.contractId, designChangeId: dto.designChangeId || null, number: dto.number, value: dto.value, content: dto.content ?? '', createdById: req.auth.sub },
    }).catch((e) => friendlyWriteError(e, { unique: 'Số phụ lục này đã có trong hợp đồng.' }));
    return view(created);
  }

  @Patch(':id')
  @Need('pm.contracts')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body(body(AppendixFields)) dto: AppendixFields) {
    const cur = await this.find(id);
    if (cur.status !== 'DRAFT' && cur.status !== 'REJECTED') throw new ConflictException('Chỉ sửa được phụ lục nháp hoặc bị trả lại; đang chờ duyệt thì rút về trước.');
    return view(await this.prisma.contractAppendix.update({ where: { id }, data: dto }).catch((e) => friendlyWriteError(e, { unique: 'Số phụ lục này đã có trong hợp đồng.' })));
  }

  @Delete(':id')
  @Need('pm.contracts')
  async remove(@Param('id', ParseUUIDPipe) id: string) {
    const cur = await this.find(id);
    if (cur.status !== 'DRAFT' && cur.status !== 'REJECTED') throw new ConflictException('Chỉ xoá được phụ lục nháp hoặc bị trả lại.');
    await this.prisma.contractAppendix.delete({ where: { id } });
    return { ok: true };
  }

  @Post(':id/submit')
  @Need('pm.contracts')
  async submit(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const cur = await this.find(id);
    if (cur.status !== 'DRAFT' && cur.status !== 'REJECTED') throw new ConflictException('Phụ lục này đã trình duyệt.');
    const contract = await this.contract(cur.contractId);
    const amount = Math.abs(Number(cur.value));
    const request = await this.approvals.submit({
      ruleCode: APPENDIX_RULE,
      docRef: `PL-${contract.number ?? contract.id}-${cur.number}`,
      title: `Phụ lục ${cur.number} · hợp đồng ${contract.number ?? contract.name} · ${contract.contractor}`,
      amount,
      // The rule's percent is of the contract value.
      percent: Number(contract.value) > 0 ? Math.round((amount / Number(contract.value)) * 10000) / 100 : null,
      link: link(contract),
      projectCode: contract.projectCode,
      partnerKey: fold(contract.contractor),
      packageCode: contract.lotCode,
      createdById: req.auth.sub,
      payload: { appendixId: id },
    });
    return view(await this.prisma.contractAppendix.update({ where: { id }, data: { status: 'PENDING', requestId: request.id } }));
  }

  @Post(':id/withdraw')
  @Need('pm.contracts')
  async withdraw(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const cur = await this.find(id);
    if (cur.status !== 'PENDING' || !cur.requestId) throw new ConflictException('Phụ lục này không ở bước chờ duyệt.');
    await this.approvals.cancel(cur.requestId, req.auth.sub);
    return view(await this.prisma.contractAppendix.update({ where: { id }, data: { status: 'DRAFT', requestId: null } }));
  }

  /** Signed with the paper attached: from then its value counts toward what the contract may be paid and settled at. */
  @Post(':id/sign')
  @Need('pm.contracts')
  async sign(@Param('id', ParseUUIDPipe) id: string, @Body(body(SignDto)) dto: SignDto) {
    const cur = await this.find(id);
    if (cur.status !== 'APPROVED') throw new ConflictException('Phụ lục cần được duyệt trước khi ghi đã ký.');
    if (!(await this.prisma.storedFile.count({ where: { ownerType: 'appendix', ownerId: id, deletedAt: null } }))) throw new BadRequestException('Tải bản phụ lục đã ký lên trước.');
    return view(await this.moveValue(cur, 1n, { status: 'SIGNED', signedOn: new Date(dto.signedOn) }));
  }

  /** Marked signed by mistake: back to approved, its value taken off the contract again. */
  @Post(':id/unsign')
  @Need('pm.contracts')
  async unsign(@Param('id', ParseUUIDPipe) id: string) {
    const cur = await this.find(id);
    if (cur.status !== 'SIGNED') throw new ConflictException('Phụ lục này chưa ghi đã ký.');
    return view(await this.moveValue(cur, -1n, { status: 'APPROVED', signedOn: null }));
  }

  /** Added to the stored appendix value rather than summed, so appendices read from intake or typed on the book stay counted. */
  private moveValue(cur: ContractAppendix, sign: bigint, data: Prisma.ContractAppendixUpdateInput) {
    return this.prisma.$transaction(async (tx) => {
      const c = (await tx.contract.findUnique({ where: { id: cur.contractId } }))!;
      const next = BigInt(c.appendixValue?.toFixed(0) ?? '0') + sign * BigInt(cur.value.toFixed(0));
      // Old records loaded as they were may already break a rule; only a breach this step causes stops it.
      const before = blockers(moneyOf(c));
      const blocked = blockers({ ...moneyOf(c), appendixValue: next }).filter((b) => !before.includes(b));
      if (blocked.length) throw new ConflictException(blocked.join(' '));
      await tx.contract.update({ where: { id: c.id }, data: { appendixValue: next.toString() } });
      return tx.contractAppendix.update({ where: { id: cur.id }, data });
    });
  }

  private async catchUp(rows: ContractAppendix[]): Promise<ContractAppendix[]> {
    const moved = await lapsed(this.prisma, rows.filter((r) => r.status === 'PENDING').map((r) => r.requestId));
    return Promise.all(rows.map((r) => {
      const status = r.requestId && r.status === 'PENDING' ? moved.get(r.requestId) : undefined;
      return status ? this.prisma.contractAppendix.update({ where: { id: r.id }, data: { status, ...(status === 'DRAFT' && { requestId: null }) } }) : r;
    }));
  }

  private async find(id: string) {
    const found = await this.prisma.contractAppendix.findUnique({ where: { id } });
    if (!found) throw new NotFoundException('Không tìm thấy phụ lục.');
    return (await this.catchUp([found]))[0]!;
  }

  private async contract(id: string) {
    const c = await this.prisma.contract.findUnique({ where: { id } });
    if (!c) throw new NotFoundException('Không tìm thấy hợp đồng.');
    return c;
  }
}
