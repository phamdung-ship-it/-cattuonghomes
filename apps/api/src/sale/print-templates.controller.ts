import { BadRequestException, Body, Controller, Delete, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, Req } from '@nestjs/common';
import { can } from '@home/auth';
import { body, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsOptional, IsString, Length, Max, Min } from 'class-validator';
import { Need } from '../access/need';
import type { AuthedRequest } from '../auth/auth.guard';
import { friendlyWriteError } from '../common/list';
import { PrismaService } from '../prisma.service';

export const PRINT_KINDS: Record<string, string> = {
  hop_dong: 'Hợp đồng', phu_luc: 'Phụ lục', bien_ban: 'Biên bản', de_nghi: 'Phiếu đề nghị', thong_bao: 'Thông báo', bao_cao: 'Báo cáo', dang_ky_can: 'Bản đăng ký căn hộ',
  dang_ky_noi_that: 'Bản đăng ký nội thất', bien_ban_giao_nhan: 'Biên bản giao nhận hồ sơ', ban_ve: 'Bản vẽ (mô tả căn hộ)',
};
/** The screens whose records offer «In theo mẫu», named as the Khối's menu names them. */
export const PRINT_PLACES: Record<string, string> = {
  unit: '02 Dự án & giỏ hàng › Danh mục sản phẩm/căn hộ', customer: '02 Dự án & giỏ hàng › Danh mục khách hàng', sale_notice: '02 Dự án & giỏ hàng › Thông báo mở bán / cho thuê căn hộ',
  price_policy: '02 Dự án & giỏ hàng › Chính sách bán hàng / cho thuê', notice: '03 Chăm sóc khách hàng › Thông báo khách hàng', reservation: '04 Giao dịch bán hàng › Đăng ký mua / thuê – giữ chỗ',
  noxh_check: '04 Giao dịch bán hàng › Hồ sơ mua / thuê NOXH', contract: '05 Hồ sơ & hợp đồng › Hợp đồng (căn hộ chung cư / nhà liền kề)', contract_change: '05 Hồ sơ & hợp đồng › Điều chỉnh – phụ lục hợp đồng',
  receipt: '06 Công nợ & kế hoạch thu › Phiếu thu – Phiếu chi', collect_plan: '06 Công nợ & kế hoạch thu › Kế hoạch dự kiến dòng thu', handover_notice: '07 Bàn giao căn hộ › Thông báo bàn giao căn hộ',
  handover: '07 Bàn giao căn hộ › Theo dõi bàn giao', gcn_notice: '08 Cấp sổ hồng › Thông báo bàn giao Giấy chứng nhận', pinkbook: '08 Cấp sổ hồng › Hồ sơ cấp sổ hồng',
  agent: '10 Đại lý & cộng tác viên › Đại lý – cộng tác viên', commission: '10 Đại lý & cộng tác viên › Đối soát hoa hồng',
};
export const PRINT_BUNDLES: Record<string, string> = { hdmb: 'HĐ mua bán', vay: 'HĐ vay', hoan_thien: 'HĐ hoàn thiện căn hộ', thue: 'HĐ thuê', so_hong: 'Sổ hồng' };

class PrintTemplateDto {
  @Transform(trim) @IsString() @Length(1, 80) code!: string;
  @Transform(trim) @IsString() @Length(1, 300) name!: string;
  @IsIn(Object.keys(PRINT_KINDS)) kind!: string;
  @IsOptional() @IsIn(Object.keys(PRINT_PLACES)) ent?: string;
  @IsString() @Length(1, 1_000_000) content!: string;
  @IsOptional() @IsIn(['', ...Object.keys(PRINT_BUNDLES)]) bo?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 300) scope?: string;
  @IsOptional() @IsInt() @Min(0) @Max(20) bedrooms?: number | null;
  @IsOptional() @IsBoolean() active?: boolean;
}

/** Their «Mẫu biểu – thông báo» records: what each «In theo mẫu» button prints, for which screen, set, project or building. */
@Controller('sale/print-templates')
export class SalePrintTemplatesController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get()
  @Need('sale.view')
  async list(@Req() req: AuthedRequest, @Query('q') q?: string) {
    const text = q?.trim();
    const rows = await this.prisma.salePrintTemplate.findMany({
      where: text ? { OR: [{ code: { contains: text, mode: 'insensitive' } }, { name: { contains: text, mode: 'insensitive' } }] } : {},
      select: { id: true, code: true, name: true, kind: true, ent: true, bo: true, scope: true, bedrooms: true, active: true }, orderBy: { code: 'asc' },
    });
    return { canEdit: can(req.auth, 'sale.rules'), kinds: PRINT_KINDS, places: PRINT_PLACES, bundles: PRINT_BUNDLES, items: rows.map((r) => ({ ...r, kindLabel: PRINT_KINDS[r.kind] ?? r.kind, entLabel: PRINT_PLACES[r.ent] ?? r.ent, boLabel: r.bo ? PRINT_BUNDLES[r.bo] ?? r.bo : '' })) };
  }

  @Get(':id')
  @Need('sale.view')
  async get(@Param('id', ParseUUIDPipe) id: string) {
    const t = await this.prisma.salePrintTemplate.findUnique({ where: { id } });
    if (!t) throw new NotFoundException('Không tìm thấy mẫu biểu.');
    return t;
  }

  @Post()
  @Need('sale.rules')
  create(@Body(body(PrintTemplateDto)) dto: PrintTemplateDto) {
    return this.prisma.salePrintTemplate.create({ data: this.data(dto) }).catch((e) => friendlyWriteError(e, { unique: `Mã mẫu ${dto.code} đã dùng.` }));
  }

  @Patch(':id')
  @Need('sale.rules')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body(body(PrintTemplateDto)) dto: PrintTemplateDto) {
    if (!(await this.prisma.salePrintTemplate.findUnique({ where: { id }, select: { id: true } }))) throw new NotFoundException('Không tìm thấy mẫu biểu.');
    return this.prisma.salePrintTemplate.update({ where: { id }, data: this.data(dto) }).catch((e) => friendlyWriteError(e, { unique: `Mã mẫu ${dto.code} đã dùng.` }));
  }

  @Delete(':id')
  @Need('sale.rules')
  async remove(@Param('id', ParseUUIDPipe) id: string) {
    await this.prisma.salePrintTemplate.delete({ where: { id } }).catch(() => { throw new NotFoundException('Không tìm thấy mẫu biểu.'); });
    return { ok: true };
  }

  private data(dto: PrintTemplateDto) {
    if (dto.kind === 'ban_ve' && dto.bo) throw new BadRequestException('Bản vẽ không thuộc bộ hồ sơ nào.');
    return { code: dto.code, name: dto.name, kind: dto.kind, ent: dto.ent ?? 'unit', content: dto.content, bo: dto.bo || null, scope: dto.scope ?? '', bedrooms: dto.bedrooms ?? null, active: dto.active ?? true };
  }
}
