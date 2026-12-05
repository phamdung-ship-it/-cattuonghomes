import { BadRequestException, Body, ConflictException, Controller, Delete, Get, HttpCode, Inject, NotFoundException, Param, ParseIntPipe, ParseUUIDPipe, Patch, Post, Put, Query, Req } from '@nestjs/common';
import { can } from '@home/auth';
import { body, lines, trim } from '@home/server-kit';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsDateString, IsInt, IsOptional, IsString, IsUUID, Length, Max, Min, ValidateNested } from 'class-validator';
import { Need } from '../access/need';
import type { AuthedRequest } from '../auth/auth.guard';
import { boolParam, friendlyWriteError, paged, pageArgs, type ListQuery } from '../common/list';
import type { PrismaClient } from '../generated/prisma/client';
import { PrismaService } from '../prisma.service';

class PlanDto {
  @IsOptional() @Transform(lines) @IsString() @Length(0, 5000) note?: string;
}
class ApproveDto {
  @Transform(trim) @IsString() @Length(1, 100) approvedRef!: string;
  @IsDateString({ strict: true }) approvedOn!: string;
}
class ItemDto {
  @Transform(trim) @IsString() @Length(2, 300) title!: string;
  @Transform(trim) @IsString() @Length(1, 100) area!: string;
  @IsInt() @Min(1) @Max(4) quarter!: number;
  @IsOptional() @IsUUID() riskId?: string | null;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) scope?: string;
}
class ChecklistLine {
  @Transform(trim) @IsString() @Length(0, 100) group!: string;
  @Transform(trim) @IsString() @Length(1, 500) item!: string;
}
class TemplateDto {
  @Transform(trim) @IsString() @Length(2, 200) name!: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 100) area?: string;
  @IsArray() @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => ChecklistLine) items!: ChecklistLine[];
  @IsOptional() @IsBoolean() active?: boolean;
}

const PLAN_STATUS = ['DRAFT', 'SUBMITTED', 'APPROVED'] as const;

/** Starting checklists for the three areas checked most; first install only, the Khối edits them on screen. */
const TEMPLATES = [
  {
    name: 'Kiểm tra thanh toán hợp đồng', area: 'Thanh toán',
    items: [
      ['Hồ sơ', 'Hợp đồng đã ký, còn hiệu lực, đúng thẩm quyền'], ['Hồ sơ', 'Biên bản nghiệm thu khối lượng đã ký đủ các bên'], ['Hồ sơ', 'Hoá đơn hợp lệ, khớp giá trị đề nghị'],
      ['Giá trị', 'Lũy kế thanh toán không vượt giá trị hợp đồng và phụ lục'], ['Giá trị', 'Thu hồi tạm ứng, giữ lại bảo hành đúng tỷ lệ'], ['Phê duyệt', 'Đủ bước duyệt theo ma trận, không chia nhỏ'],
      ['Chi tiền', 'Tài khoản nhận trùng tài khoản trên hợp đồng'], ['Chi tiền', 'Ngày chi đúng hạn, không chi trước nghiệm thu'],
    ],
  },
  {
    name: 'Kiểm tra mua sắm, chọn nhà thầu', area: 'Mua sắm',
    items: [
      ['Kế hoạch', 'Gói thầu có trong kế hoạch và ngân sách được duyệt'], ['Chọn thầu', 'Đủ số báo giá hoặc hồ sơ dự thầu theo quy chế'], ['Chọn thầu', 'Biên bản đánh giá, so sánh giá có chữ ký'],
      ['Nhà thầu', 'Nhà thầu không trùng chủ sở hữu, người đại diện với nhà thầu khác'], ['Nhà thầu', 'Hồ sơ năng lực, đăng ký kinh doanh còn hiệu lực'], ['Hợp đồng', 'Hợp đồng đã qua rà soát pháp chế trước ký'],
      ['Thực hiện', 'Đánh giá nhà thầu sau hoàn thành'],
    ],
  },
  {
    name: 'Kiểm tra bán hàng, chiết khấu, hoa hồng', area: 'Bán hàng',
    items: [
      ['Giá bán', 'Giá áp dụng đúng bảng giá đang hiệu lực'], ['Chiết khấu', 'Chiết khấu ngoài chính sách có phê duyệt đúng thẩm quyền'], ['Hợp đồng', 'Hợp đồng mua bán theo mẫu đã ban hành hoặc đã rà soát'],
      ['Thu tiền', 'Tiền về đúng tài khoản dự án, khớp lịch thanh toán'], ['Hoa hồng', 'Mỗi khách chỉ tính hoa hồng một lần, đúng tỷ lệ hợp đồng đại lý'], ['Hoa hồng', 'Hoa hồng chỉ chi khi khách đã thanh toán đủ đợt điều kiện'],
    ],
  },
];

export async function seedChecklistTemplates(prisma: PrismaClient): Promise<void> {
  if (await prisma.checklistTemplate.count()) return;
  await prisma.checklistTemplate.createMany({ data: TEMPLATES.map((t) => ({ name: t.name, area: t.area, items: t.items.map(([group, item]) => ({ group, item })) })) });
}

/**
 * IC-03 / QT-KS-01 step 1: the annual control plan drawn from the risk register, sent to the group's Ban Kiểm soát and
 * recorded as approved by its decision; and the checklists a check starts from.
 */
@Controller('control')
@Need('ic.view')
export class ControlPlansController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  /** Years with a plan; a few at most. */
  @Get('plans')
  plans() {
    return this.prisma.controlPlan.findMany({ select: { year: true, status: true }, orderBy: { year: 'desc' } });
  }

  /** A year with no plan yet reads as an empty draft, so the screen opens on it. */
  @Get('plans/:year')
  async plan(@Param('year', ParseIntPipe) year: number, @Req() req: AuthedRequest) {
    const plan = await this.prisma.controlPlan.findUnique({ where: { year } });
    const items = await this.prisma.controlItem.findMany({ where: { year }, orderBy: [{ quarter: 'asc' }, { sortOrder: 'asc' }], include: { checks: { select: { id: true, code: true, status: true } } } });
    const risks = await this.prisma.risk.findMany({ where: { id: { in: items.flatMap((i) => (i.riskId ? [i.riskId] : [])) } }, select: { id: true, title: true, likelihood: true, severity: true, level: true } });
    return {
      year, status: plan?.status ?? 'DRAFT', approvedRef: plan?.approvedRef ?? '', approvedOn: plan?.approvedOn ?? null, note: plan?.note ?? '', exists: !!plan,
      items: items.map((i) => ({ ...i, risk: risks.find((r) => r.id === i.riskId) ?? null, done: i.checks.some((c) => c.status === 'CONCLUDED') })),
      canWork: can(req.auth, 'ic.work'),
    };
  }

  @Put('plans/:year')
  @Need('ic.work')
  async save(@Param('year', ParseIntPipe) year: number, @Body(body(PlanDto)) dto: PlanDto) {
    const cur = await this.prisma.controlPlan.findUnique({ where: { year } });
    if (cur && cur.status !== 'DRAFT') throw new ConflictException('Kế hoạch đã trình, không sửa được.');
    return this.prisma.controlPlan.upsert({ where: { year }, create: { year, note: dto.note ?? '' }, update: { note: dto.note ?? '' } });
  }

  @Post('plans/:year/submit')
  @HttpCode(200)
  @Need('ic.work')
  async submit(@Param('year', ParseIntPipe) year: number) {
    const cur = await this.prisma.controlPlan.findUnique({ where: { year } });
    if (cur && cur.status !== 'DRAFT') throw new ConflictException('Kế hoạch đã trình.');
    if (!(await this.prisma.controlItem.count({ where: { year } }))) throw new ConflictException('Kế hoạch chưa có nội dung kiểm soát nào.');
    return this.prisma.controlPlan.upsert({ where: { year }, create: { year, status: 'SUBMITTED' }, update: { status: 'SUBMITTED' } });
  }

  /** Ban Kiểm soát Tập đoàn sends it back: the plan returns to draft. */
  @Post('plans/:year/return')
  @HttpCode(200)
  @Need('ic.work')
  async giveBack(@Param('year', ParseIntPipe) year: number) {
    const cur = await this.status(year);
    if (cur === 'DRAFT') throw new ConflictException('Kế hoạch đang soạn.');
    return this.prisma.controlPlan.update({ where: { year }, data: { status: 'DRAFT', approvedRef: '', approvedOn: null } });
  }

  /** The approval happens outside the Khối; IC-01 records the decision number and date. */
  @Post('plans/:year/approve')
  @HttpCode(200)
  @Need('ic.work')
  async approve(@Param('year', ParseIntPipe) year: number, @Body(body(ApproveDto)) dto: ApproveDto) {
    if ((await this.status(year)) !== 'SUBMITTED') throw new ConflictException('Kế hoạch chưa trình Ban Kiểm soát.');
    return this.prisma.controlPlan.update({ where: { year }, data: { status: 'APPROVED', approvedRef: dto.approvedRef, approvedOn: new Date(dto.approvedOn) } });
  }

  @Post('plans/:year/items')
  @Need('ic.work')
  async addItem(@Param('year', ParseIntPipe) year: number, @Body(body(ItemDto)) dto: ItemDto) {
    await this.draft(year);
    await this.prisma.controlPlan.upsert({ where: { year }, create: { year }, update: {} });
    const last = await this.prisma.controlItem.aggregate({ where: { year }, _max: { sortOrder: true } });
    return this.prisma.controlItem.create({ data: { ...dto, riskId: dto.riskId || null, scope: dto.scope ?? '', year, sortOrder: (last._max.sortOrder ?? 0) + 1 } }).catch((e) => friendlyWriteError(e));
  }

  @Patch('control-items/:id')
  @Need('ic.work')
  async updateItem(@Param('id', ParseUUIDPipe) id: string, @Body(body(ItemDto)) dto: ItemDto) {
    const item = await this.item(id);
    await this.draft(item.year);
    return this.prisma.controlItem.update({ where: { id }, data: { ...dto, riskId: dto.riskId || null, scope: dto.scope ?? '' } });
  }

  @Delete('control-items/:id')
  @Need('ic.work')
  async removeItem(@Param('id', ParseUUIDPipe) id: string) {
    const item = await this.item(id);
    await this.draft(item.year);
    if (await this.prisma.controlCheck.count({ where: { itemId: id } })) throw new ConflictException('Nội dung này đã có cuộc kiểm tra nên không xoá được.');
    await this.prisma.controlItem.delete({ where: { id } });
    return { ok: true };
  }

  /** Plan items of a year, for the check form. */
  @Get('control-items')
  async itemOptions(@Query('year') year?: string) {
    const rows = await this.prisma.controlItem.findMany({ where: year ? { year: Number(year) } : {}, orderBy: [{ year: 'desc' }, { quarter: 'asc' }, { sortOrder: 'asc' }], select: { id: true, year: true, quarter: true, title: true, area: true }, take: 200 });
    return rows.map((r) => ({ value: r.id, label: `${r.year} · Quý ${r.quarter} · ${r.title}`, area: r.area }));
  }

  @Get('checklist-templates')
  async templates(@Query() q: ListQuery, @Req() req: AuthedRequest) {
    const text = q.q?.trim();
    const where = { active: boolParam(q.active), ...(text && { OR: [{ name: { contains: text, mode: 'insensitive' as const } }, { area: { contains: text, mode: 'insensitive' as const } }] }) };
    return { ...(await paged(this.prisma.checklistTemplate.findMany({ where, ...pageArgs(q, ['name', 'area', 'updatedAt'], 'name:asc') }), this.prisma.checklistTemplate.count({ where }))), canWork: can(req.auth, 'ic.work') };
  }

  @Post('checklist-templates')
  @Need('ic.work')
  addTemplate(@Body(body(TemplateDto)) dto: TemplateDto) {
    if (!dto.items.length) throw new BadRequestException('Mẫu cần ít nhất một mục kiểm tra.');
    return this.prisma.checklistTemplate.create({ data: { name: dto.name, area: dto.area ?? '', items: dto.items.map((i) => ({ group: i.group, item: i.item })), active: dto.active ?? true } });
  }

  @Patch('checklist-templates/:id')
  @Need('ic.work')
  updateTemplate(@Param('id', ParseUUIDPipe) id: string, @Body(body(TemplateDto)) dto: TemplateDto) {
    if (!dto.items.length) throw new BadRequestException('Mẫu cần ít nhất một mục kiểm tra.');
    return this.prisma.checklistTemplate.update({ where: { id }, data: { name: dto.name, area: dto.area ?? '', items: dto.items.map((i) => ({ group: i.group, item: i.item })), active: dto.active ?? true } }).catch((e) => friendlyWriteError(e));
  }

  /** A check copies the template's items when it starts, so deleting a template never changes a check. */
  @Delete('checklist-templates/:id')
  @Need('ic.work')
  async removeTemplate(@Param('id', ParseUUIDPipe) id: string) {
    await this.prisma.checklistTemplate.delete({ where: { id } }).catch((e) => friendlyWriteError(e));
    return { ok: true };
  }

  private async status(year: number) {
    const p = await this.prisma.controlPlan.findUnique({ where: { year }, select: { status: true } });
    if (!p) throw new NotFoundException('Chưa có kế hoạch năm này.');
    return p.status as (typeof PLAN_STATUS)[number];
  }

  private async draft(year: number) {
    const p = await this.prisma.controlPlan.findUnique({ where: { year }, select: { status: true } });
    if (p && p.status !== 'DRAFT') throw new ConflictException('Kế hoạch đã trình, muốn sửa hãy «Trả lại soạn thảo».');
  }

  private async item(id: string) {
    const i = await this.prisma.controlItem.findUnique({ where: { id } });
    if (!i) throw new NotFoundException('Không tìm thấy nội dung kiểm soát.');
    return i;
  }
}
