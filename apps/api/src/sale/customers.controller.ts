import { Body, ConflictException, Controller, Delete, ForbiddenException, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, Req } from '@nestjs/common';
import { can } from '@home/auth';
import { body, lines, searchText, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsBoolean, IsDateString, IsEmail, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Max, Min, ValidateIf } from 'class-validator';
import { Need } from '../access/need';
import type { AuthedRequest } from '../auth/auth.guard';
import { boolParam, friendlyWriteError, listParam, paged, pageArgs, searchWhere, type ListQuery } from '../common/list';
import type { Prisma, SaleCustomer, SaleLeadSource } from '../generated/prisma/client';
import { PrismaService } from '../prisma.service';
import { day } from '../schedule/schedule.service';
import { agentOf, big, maskId, nextCode, OTHER_STAFF, ownOnly, phoneKey, seesPii, unmasked } from './common';
import { assertUnit, namesOf } from './leads';
import { INTERACTION_KINDS, SOURCES } from './leads.controller';

const KINDS = ['PERSON', 'ORGANIZATION'] as const;
/** Their «Tình trạng»: the prospect steps, then the stages after a sale; the web holds the labels. */
export const CUSTOMER_STAGES = ['NEW', 'CARING', 'VISIT', 'HOT', 'NO_NEED', 'FILED', 'APPROVED', 'TO_SIGN', 'SIGNED', 'PAY_2', 'PAY_3', 'TO_HAND_OVER', 'HANDED_OVER', 'TO_LIQUIDATE', 'LIQUIDATED', 'TITLE_FILED', 'TITLE_ISSUED'] as const;
export const NOXH_GROUPS = ['LOW_INCOME', 'WORKER', 'CIVIL_SERVANT', 'ARMED_FORCES', 'POOR', 'OTHER'] as const;

class CustomerDto {
  @IsIn(KINDS) kind!: (typeof KINDS)[number];
  /** «Đại lý / CTV giới thiệu»: the partner who brought the customer, for the commission. */
  @IsOptional() @IsUUID() agentId?: string | null;
  @Transform(trim) @IsString() @Length(2, 200) name!: string;
  @Transform(trim) @IsString() @Length(9, 20, { message: 'Số điện thoại không hợp lệ.' }) phone!: string;
  @IsOptional() @Transform(trim) @ValidateIf((o: CustomerDto) => !!o.email) @IsEmail({}, { message: 'Email không hợp lệ.' }) email?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 20) idNo?: string;
  @IsOptional() @IsDateString({ strict: true }) idIssuedOn?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 200) idIssuedBy?: string;
  @IsOptional() @IsDateString({ strict: true }) birthDate?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 500) address?: string;
  @IsOptional() @IsIn(SOURCES) source?: SaleLeadSource;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 20) phone2?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 20) taxCode?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 40) bankAccount?: string;
  @IsBoolean() consent!: boolean;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) note?: string;
  @IsOptional() @IsString() @Length(0, 20) interestProject?: string | null;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) needs?: string;
  @IsOptional() @IsInt() @Min(0) @Max(1_000_000_000_000) budget?: number | null;
  @IsOptional() @ValidateIf((o: CustomerDto) => !!o.noxhGroup) @IsIn(NOXH_GROUPS) noxhGroup?: string;
  @IsOptional() @IsUUID() ownerId?: string | null;
  @IsOptional() @IsIn(CUSTOMER_STAGES) stage?: string;
}

const date = (v: string | null | undefined) => (v ? new Date(v) : null);

class ContactDto {
  @IsIn(INTERACTION_KINDS) kind!: (typeof INTERACTION_KINDS)[number];
  @Transform(lines) @IsString() @Length(2, 2000) content!: string;
  @IsOptional() @IsDateString({ strict: false }) nextAt?: string | null;
  @IsOptional() @IsUUID() unitId?: string | null;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 1000) commitment?: string;
}
// Buyers taken over from the debt workbooks with no phone, ID or email: kept for their contracts, listed in their own group.
const LEDGER_ONLY: Prisma.SaleCustomerWhereInput = { note: { startsWith: 'Nạp từ sổ công nợ' }, phone: '', idNo: '', email: '' };
// The Khối's «Danh mục khách hàng» (`book=sale`) lists customers past the prospect stages, as the Khối's app does (prospects
// are worked in «Nhật ký tư vấn»); buyers known only from the debt workbooks stay at «Mới» and get a group of their own.
const PROSPECT = ['NEW', 'CARING', 'VISIT', 'HOT', 'NO_NEED'];
const AFTER_SALE: Prisma.SaleCustomerWhereInput = { stage: { notIn: PROSPECT } };
const LEDGER_BUYER: Prisma.SaleCustomerWhereInput = { stage: { in: PROSPECT }, contracts: { some: { legacy: true } } };

/** MD08: the customer book behind every booking and contract, with the 360 view the sales staff work from. */
@Controller('sale/customers')
export class SaleCustomersController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get()
  @Need('sale.view')
  async list(@Query() q: ListQuery, @Req() req: AuthedRequest, @Query('book') book?: string) {
    const sale = book === 'sale' && !(q.project && (await this.prisma.saleSetting.count({ where: { projectCode: q.project, owner: 'BAN' } })));
    const kind = listParam(q.kind, KINDS);
    const source = listParam(q.source, SOURCES);
    const consent = boolParam(q.consent);
    const text = q.q?.trim();
    // «Tra cứu hồ sơ 360°» finds a customer by a unit code or a contract number as well as by name, code, phone or ID.
    const deal = text ? [{ contracts: { some: { OR: [{ contractNo: { contains: text, mode: 'insensitive' as const } }, { unit: { code: { contains: text, mode: 'insensitive' as const } } }] } } }, { bookings: { some: { unit: { code: { contains: text, mode: 'insensitive' as const } } } } }] : [];
    const where: Prisma.SaleCustomerWhereInput = {
      ...(text && { OR: [searchWhere(text), ...deal] }),
      ...(kind && { kind: { in: kind } }),
      ...(source && { source: { in: source } }),
      ...(consent !== undefined && { consent }),
      ...(q.agent && { agentId: { in: q.agent.split(',') } }),
      ...(q.stage && { stage: { in: q.stage.split(',') } }),
      AND: [...(q.project ? [{ OR: await this.inProject(q.project) }] : []), this.mine(req)],
      // A search (the 360 lookup too) finds every buyer; browsing hides the ledger-only ones unless their group is open.
      ...(sale ? (q.ledger === '1' ? LEDGER_BUYER : !text && AFTER_SALE) : q.ledger === '1' ? LEDGER_ONLY : !text && { NOT: LEDGER_ONLY }),
    };
    const [page, total, person, organization, consented] = await Promise.all([
      paged(this.prisma.saleCustomer.findMany({ where, include: { agent: { select: { name: true } }, _count: { select: { contracts: true, bookings: true } } }, ...pageArgs(q, ['code', 'name', 'createdAt'], 'createdAt:desc', 'code') }), this.prisma.saleCustomer.count({ where })),
      this.prisma.saleCustomer.count({ where: sale ? AFTER_SALE : { NOT: LEDGER_ONLY } }),
      this.prisma.saleCustomer.count({ where: { kind: 'PERSON' } }),
      this.prisma.saleCustomer.count({ where: { kind: 'ORGANIZATION' } }),
      this.prisma.saleCustomer.count({ where: { consent: true } }),
    ]);
    const full = this.sees(req);
    const owners = await namesOf(this.prisma, page.items.map((c) => c.ownerId));
    return {
      ...page,
      items: page.items.map(({ agent, _count, ...c }) => ({ ...this.view(c, full), agent: agent?.name ?? null, owner: c.ownerId ? owners.get(c.ownerId) ?? null : null, contracts: _count.contracts, bookings: _count.bookings })),
      kpi: { total, person, organization, consent: consented },
      groups: await this.projectGroups(sale ? AFTER_SALE : { NOT: LEDGER_ONLY }),
      ledgerOnly: await this.prisma.saleCustomer.count({ where: sale ? LEDGER_BUYER : LEDGER_ONLY }),
    };
  }

  /**
   * A customer belongs to a project through a lead, a booking, a contract or a NOXH file there, or the project they are
   * interested in: the Khối's «Nhóm dữ liệu».
   */
  private async inProject(code: string): Promise<Prisma.SaleCustomerWhereInput[]> {
    const filed = (await this.prisma.saleNoxhFile.findMany({ where: { projectCode: code, customerId: { not: null } }, select: { customerId: true } })).map((f) => f.customerId!);
    return [{ leads: { some: { projectCode: code } } }, { bookings: { some: { unit: { projectCode: code } } } }, { contracts: { some: { unit: { projectCode: code } } } }, { interestProject: code }, ...(filed.length ? [{ id: { in: filed } }] : [])];
  }

  private async projectGroups(kept: Prisma.SaleCustomerWhereInput) {
    const projects = await this.prisma.project.findMany({ where: { saleUnits: { some: {} } }, select: { code: true, name: true, displayName: true }, orderBy: { code: 'asc' } });
    return Promise.all(projects.map(async (p) => ({ code: p.code, name: p.displayName ?? p.name, customers: await this.prisma.saleCustomer.count({ where: { OR: await this.inProject(p.code), ...kept } }) })));
  }

  /** The customer picker of the booking and ticket forms; a sàn finds only its own customers. */
  @Get('options')
  @Need('sale.view', 'sale.agent')
  async options(@Query('q') text: string | undefined, @Req() req: AuthedRequest) {
    const agent = can(req.auth, 'sale.view') ? null : await agentOf(this.prisma, req.auth.sub);
    if (!agent && !can(req.auth, 'sale.view')) throw new ForbiddenException('Tài khoản chưa gắn với đại lý.');
    const rows = await this.prisma.saleCustomer.findMany({ where: { ...searchWhere(text), ...(agent && { agentId: agent }) }, select: { id: true, code: true, name: true, phone: true }, orderBy: { name: 'asc' }, take: 20 });
    return rows.map((c) => ({ value: c.id, label: `${c.code} · ${c.name} · ${c.phone}` }));
  }

  @Get(':id')
  @Need('sale.view')
  async get(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const c = await this.prisma.saleCustomer.findUnique({
      where: { id },
      include: {
        agent: { select: { name: true } },
        leads: { select: { id: true, code: true, status: true, score: true, projectCode: true, assignedToId: true, createdAt: true }, orderBy: { createdAt: 'desc' } },
        bookings: { select: { id: true, code: true, status: true, netPrice: true, expiresAt: true, createdAt: true, unit: { select: { id: true, code: true, projectCode: true } } }, orderBy: { createdAt: 'desc' } },
        contracts: { select: { id: true, code: true, contractNo: true, status: true, total: true, signedOn: true, unit: { select: { id: true, code: true, projectCode: true } }, installments: { select: { amount: true, paidAmount: true } } }, orderBy: { createdAt: 'desc' } },
        tickets: { select: { id: true, code: true, title: true, kind: true, status: true, resolveBy: true, createdAt: true }, orderBy: { createdAt: 'desc' } },
      },
    });
    if (!c) throw new NotFoundException('Không tìm thấy khách hàng.');
    await this.assertMine(id, req);
    const interactions = await this.prisma.saleInteraction.findMany({ where: { OR: [{ customerId: id }, { leadId: { in: c.leads.map((l) => l.id) } }] }, orderBy: { at: 'desc' }, take: 200 });
    const names = await namesOf(this.prisma, [...interactions.map((i) => i.userId), ...c.leads.map((l) => l.assignedToId), ...(c.ownerId ? [c.ownerId] : [])]);
    const { agent, leads, bookings, contracts, tickets, ...profile } = c;
    return {
      ...this.view(profile, this.sees(req)),
      agent: agent?.name ?? null,
      owner: c.ownerId ? names.get(c.ownerId) ?? null : null,
      interactions: interactions.map((i) => ({ id: i.id, kind: i.kind, content: i.content, outcome: i.outcome, at: i.at, nextAt: i.nextAt, by: names.get(i.userId) ?? '' })),
      leads: leads.map((l) => ({ ...l, assignee: l.assignedToId ? names.get(l.assignedToId) ?? null : null })),
      bookings: bookings.map((b) => ({ id: b.id, code: b.code, status: b.status, unit: b.unit.code, unitId: b.unit.id, projectCode: b.unit.projectCode, netPrice: b.netPrice.toFixed(0), expiresAt: b.expiresAt, createdAt: b.createdAt })),
      contracts: contracts.map((k) => {
        const due = k.installments.reduce((s, i) => s + big(i.amount), 0n);
        const paid = k.installments.reduce((s, i) => s + big(i.paidAmount), 0n);
        return { id: k.id, code: k.code, contractNo: k.contractNo, status: k.status, unit: k.unit.code, unitId: k.unit.id, projectCode: k.unit.projectCode, signedOn: day(k.signedOn), total: k.total.toFixed(0), paid: paid.toString(), outstanding: (due - paid).toString() };
      }),
      tickets,
    };
  }

  @Post()
  @Need('sale.crm')
  async create(@Body(body(CustomerDto)) dto: CustomerDto, @Req() req: AuthedRequest) {
    const phone = phoneKey(dto.phone);
    const warning = await this.unique(phone, dto.idNo ?? '');
    const code = await nextCode(this.prisma.saleCustomer, 'KH');
    const data = this.data(dto, phone);
    const c = await this.prisma.saleCustomer.create({ data: { ...data, code, consentAt: dto.consent ? new Date() : null, createdById: req.auth.sub, search: searchText(code, data.name, phone, data.email, data.idNo) } })
      .catch((e) => friendlyWriteError(e));
    return { ...c, warning };
  }

  @Patch(':id')
  @Need('sale.crm')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body(body(CustomerDto)) dto: CustomerDto, @Req() req: AuthedRequest) {
    const c = await this.prisma.saleCustomer.findUnique({ where: { id } });
    if (!c) throw new NotFoundException('Không tìm thấy khách hàng.');
    await this.assertMine(id, req);
    const phone = phoneKey(dto.phone);
    dto.idNo = unmasked(dto.idNo, c.idNo);
    dto.bankAccount = unmasked(dto.bankAccount, c.bankAccount);
    const warning = await this.unique(phone, dto.idNo, id);
    const data = this.data(dto, phone);
    const saved = await this.prisma.saleCustomer.update({ where: { id }, data: { ...data, consentAt: dto.consent ? c.consentAt ?? new Date() : null, search: searchText(c.code, data.name, phone, data.email, data.idNo) } })
      .catch((e) => friendlyWriteError(e));
    return { ...saved, warning };
  }

  /** A contact with a customer who has no lead, with the date to call back: their «Nhật ký tư vấn» row. */
  @Post(':id/interactions')
  @Need('sale.crm')
  async contact(@Param('id', ParseUUIDPipe) id: string, @Body(body(ContactDto)) dto: ContactDto, @Req() req: AuthedRequest) {
    if (!(await this.prisma.saleCustomer.findUnique({ where: { id }, select: { id: true } }))) throw new NotFoundException('Không tìm thấy khách hàng.');
    await this.assertMine(id, req);
    await assertUnit(this.prisma, dto.unitId);
    return this.prisma.saleInteraction.create({ data: { customerId: id, userId: req.auth.sub, kind: dto.kind, content: dto.content, nextAt: dto.nextAt ? new Date(dto.nextAt) : null, unitId: dto.unitId ?? null, commitment: dto.commitment ?? '' } });
  }

  @Delete(':id')
  @Need('sale.crm')
  async remove(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    await this.assertMine(id, req);
    await this.prisma.saleCustomer.delete({ where: { id } }).catch((e) => friendlyWriteError(e, { inUse: 'Khách đã có giữ chỗ, hợp đồng hoặc phiếu yêu cầu nên không xoá được.' }));
    return { ok: true };
  }

  /** The sales staff's customers: those they own, entered or hold a booking for. */
  private mine(req: AuthedRequest): Prisma.SaleCustomerWhereInput {
    const own = ownOnly(req);
    return own ? { OR: [{ ownerId: own }, { createdById: own }, { bookings: { some: { salesUserId: own } } }] } : {};
  }

  private async assertMine(id: string, req: AuthedRequest) {
    if (ownOnly(req) && !(await this.prisma.saleCustomer.count({ where: { id, ...this.mine(req) } }))) throw new ForbiddenException(OTHER_STAFF);
  }

  private data(dto: CustomerDto, phone: string) {
    return {
      kind: dto.kind, name: dto.name, phone, email: dto.email ?? '', idNo: dto.idNo ?? '', idIssuedOn: date(dto.idIssuedOn), idIssuedBy: dto.idIssuedBy ?? '',
      birthDate: dto.kind === 'PERSON' ? date(dto.birthDate) : null, address: dto.address ?? '', source: dto.source ?? 'OTHER', consent: dto.consent, note: dto.note ?? '',
      phone2: dto.phone2 ? phoneKey(dto.phone2) : '', taxCode: dto.taxCode ?? '', bankAccount: dto.bankAccount ?? '',
      interestProject: dto.interestProject || null, needs: dto.needs ?? '', budget: dto.budget ?? null, noxhGroup: dto.noxhGroup ?? '', ownerId: dto.ownerId ?? null,
      ...(dto.stage && { stage: dto.stage }), ...(dto.agentId !== undefined && { agentId: dto.agentId }),
    };
  }

  /** BR-KD-113 / AC-KD-31: the same CCCD is refused; the same phone (family members share one) is only a warning. */
  private async unique(phone: string, idNo: string, except?: string) {
    const not = except ? { id: { not: except } } : {};
    const same = idNo ? await this.prisma.saleCustomer.findFirst({ where: { idNo, ...not }, select: { code: true, name: true } }) : null;
    if (same) throw new ConflictException(`Trùng giấy tờ định danh với khách hàng ${same.code} · ${same.name}.`);
    const call = phone ? await this.prisma.saleCustomer.findFirst({ where: { phone, ...not }, select: { code: true, name: true } }) : null;
    return call ? `Số điện thoại trùng với khách hàng ${call.code} · ${call.name}.` : null;
  }

  private sees(req: AuthedRequest) {
    return seesPii(req);
  }

  private view(c: SaleCustomer, full: boolean) {
    const { search: _, ...rest } = c;
    return { ...rest, idNo: full ? c.idNo : maskId(c.idNo), bankAccount: full ? c.bankAccount : maskId(c.bankAccount), idIssuedOn: day(c.idIssuedOn), birthDate: day(c.birthDate), budget: c.budget === null ? null : Number(c.budget) };
  }
}
