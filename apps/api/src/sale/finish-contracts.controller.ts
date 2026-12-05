import { BadRequestException, Body, ConflictException, Controller, Delete, Get, Inject, NotFoundException, Param, ParseUUIDPipe, Post, Query, Req } from '@nestjs/common';
import { body, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsDateString, IsInt, IsOptional, IsString, IsUUID, Length, Max, Min } from 'class-validator';
import { Need } from '../access/need';
import type { AuthedRequest } from '../auth/auth.guard';
import { friendlyWriteError } from '../common/list';
import { vnDay } from '../positions/positions';
import { PrismaService } from '../prisma.service';
import { day } from '../schedule/schedule.service';
import { maskId, nextCode, seesPii } from './common';

class FinishDto {
  @IsUUID() contractId!: string;
  @IsInt() @Min(1) @Max(100_000_000_000) value!: number;
  @IsOptional() @IsInt() @Min(0) @Max(100_000_000_000) discount?: number;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 1000) note?: string;
}
class SignDto {
  @Transform(trim) @IsString() @Length(3, 80) contractNo!: string;
  @IsDateString({ strict: true }) signedOn!: string;
}

/** Their «HĐ hoàn thiện căn hộ» tab: finishing contracts drawn beside signed sale contracts. */
@Controller('sale/finish-contracts')
export class SaleFinishContractsController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get()
  @Need('sale.view')
  async list(@Query('project') project: string | undefined, @Req() req: AuthedRequest) {
    const rows = await this.prisma.saleFinishContract.findMany({ orderBy: { createdAt: 'desc' } });
    const sales = await this.prisma.saleContract.findMany({ where: { id: { in: rows.map((r) => r.contractId) }, ...(project && { projectCode: project }) }, select: { id: true, code: true, contractNo: true, projectCode: true, unit: { select: { code: true } }, customer: { select: { name: true, idNo: true, idIssuedOn: true, idIssuedBy: true, address: true, phone: true } } } });
    const pii = seesPii(req);
    return rows.flatMap((r) => {
      const k = sales.find((x) => x.id === r.contractId);
      if (!k) return [];
      return [{
        id: r.id, code: r.code, contractNo: r.contractNo, status: r.status, signedOn: day(r.signedOn), value: Number(r.value), discount: Number(r.discount), net: Number(r.value) - Number(r.discount), note: r.note,
        sale: { id: k.id, no: k.contractNo ?? k.code, project: k.projectCode }, unit: k.unit.code, customer: { ...k.customer, idNo: pii ? k.customer.idNo : maskId(k.customer.idNo), idIssuedOn: day(k.customer.idIssuedOn) },
      }];
    });
  }

  /** Signed sale contracts without a live finishing contract, for the form. */
  @Get('options')
  @Need('sale.deal')
  async options() {
    const taken = (await this.prisma.saleFinishContract.findMany({ where: { status: { not: 'CANCELLED' } }, select: { contractId: true } })).map((x) => x.contractId);
    const rows = await this.prisma.saleContract.findMany({ where: { status: 'SIGNED', id: { notIn: taken } }, select: { id: true, code: true, contractNo: true, unit: { select: { code: true } }, customer: { select: { name: true } } }, orderBy: { signedOn: 'desc' }, take: 500 });
    return rows.map((k) => ({ value: k.id, label: `${k.contractNo ?? k.code} · ${k.unit.code} · ${k.customer.name}` }));
  }

  @Post()
  @Need('sale.deal')
  async create(@Body(body(FinishDto)) dto: FinishDto, @Req() req: AuthedRequest) {
    const k = await this.prisma.saleContract.findUnique({ where: { id: dto.contractId }, select: { status: true } });
    if (!k) throw new NotFoundException('Không tìm thấy hợp đồng mua bán.');
    if (k.status !== 'SIGNED') throw new ConflictException('Lập hợp đồng hoàn thiện cho hợp đồng mua bán đã ký.');
    if ((dto.discount ?? 0) > dto.value) throw new BadRequestException('Số giảm giá không vượt giá trị hoàn thiện.');
    if (await this.prisma.saleFinishContract.count({ where: { contractId: dto.contractId, status: { not: 'CANCELLED' } } })) throw new ConflictException('Hợp đồng mua bán này đã có hợp đồng hoàn thiện.');
    return this.prisma.saleFinishContract.create({ data: { code: await nextCode(this.prisma.saleFinishContract, 'HDHT'), contractId: dto.contractId, value: dto.value, discount: dto.discount ?? 0, note: dto.note ?? '', createdById: req.auth.sub } });
  }

  @Post(':id/sign')
  @Need('sale.deal')
  async sign(@Param('id', ParseUUIDPipe) id: string, @Body(body(SignDto)) dto: SignDto) {
    const f = await this.prisma.saleFinishContract.findUnique({ where: { id } });
    if (!f) throw new NotFoundException('Không tìm thấy hợp đồng hoàn thiện.');
    if (f.status !== 'DRAFT') throw new ConflictException('Hợp đồng hoàn thiện đã ký hoặc đã hủy.');
    if (dto.signedOn > vnDay(new Date())) throw new BadRequestException('Ngày ký không được sau hôm nay.');
    return this.prisma.saleFinishContract.update({ where: { id }, data: { status: 'SIGNED', contractNo: dto.contractNo, signedOn: new Date(dto.signedOn) } }).catch((e) => friendlyWriteError(e, { unique: `Số hợp đồng ${dto.contractNo} đã dùng.` }));
  }

  @Delete(':id')
  @Need('sale.deal')
  async remove(@Param('id', ParseUUIDPipe) id: string) {
    const f = await this.prisma.saleFinishContract.findUnique({ where: { id } });
    if (!f) throw new NotFoundException('Không tìm thấy hợp đồng hoàn thiện.');
    if (f.status !== 'DRAFT') throw new ConflictException('Chỉ xoá hợp đồng hoàn thiện đang soạn.');
    await this.prisma.saleFinishContract.delete({ where: { id } });
    return { ok: true };
  }
}
