import { BadRequestException, Body, Controller, Get, Inject, NotFoundException, Param, ParseEnumPipe, Put, Req, UseGuards } from '@nestjs/common';
import { body, trim } from '@home/server-kit';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsIn, IsNumber, IsOptional, IsString, Length, Matches, Max, Min, ValidateNested } from 'class-validator';
import { Need } from '../access/need';
import { AccessTokenGuard, type AuthedRequest } from '../auth/auth.guard';
import { DOSSIER_OWNER } from '../dossier/dossier.controller';
import type { Prisma, SalePriceKind } from '../generated/prisma/client';
import type { DocTypeKey } from '../intake/doc-types';
import { PrismaService } from '../prisma.service';
import { BUSINESS_COST_RATE, MAX_PROFIT, priceOf, refundFor, type CostLine } from './price';

class Line {
  @Transform(trim) @IsString() @Length(1, 200) item!: string;
  @Matches(/^\d{1,16}$/, { message: 'Số tiền là số nguyên đồng.' }) amount!: string;
}
class PriceDto {
  @IsOptional() @IsIn(['A', 'B']) route?: 'A' | 'B';
  @IsArray() @ArrayMaxSize(40) @ValidateNested({ each: true }) @Type(() => Line) costs!: Line[];
  @IsNumber() @Min(0) @Max(MAX_PROFIT, { message: `Lợi nhuận định mức tối đa ${MAX_PROFIT} % tổng chi phí đầu tư.` }) profitRate!: number;
  @IsNumber() @Min(1, { message: 'Ghi tổng diện tích sàn bán.' }) saleArea!: number;
  @IsNumber() @Min(0) @Max(20) vatRate!: number;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 1000) note?: string;
}

/**
 * The two routes in force (17/11/2026): A is the pilot of Nghị quyết 201/2025 (Nghị định 192/2025 Điều 13), where the
 * investor sets the price after an independent check and sends it to the Sở Xây dựng; B is Nghị định 100/2024 Điều 35,
 * where the Sở appraises it within 30 days first. Each step is closed by a kind of paper filed in the project records.
 */
const STEPS: { code: string; name: { A: string; B: string }; docType: DocTypeKey; settled: boolean }[] = [
  { code: 'GB.1', name: { A: 'Lập hồ sơ xây dựng giá bán', B: 'Lập hồ sơ đề nghị thẩm định giá bán' }, docType: 'SALE_PRICE_FILE', settled: false },
  { code: 'GB.2', name: { A: 'Thẩm tra giá bán (tư vấn độc lập)', B: 'Sở Xây dựng thẩm định (30 ngày)' }, docType: 'SALE_PRICE_REVIEW', settled: false },
  { code: 'GB.3', name: { A: 'Quyết định giá bán, gửi Sở Xây dựng công bố', B: 'Ban hành giá bán, công bố' }, docType: 'SALE_PRICE_DECISION', settled: false },
  { code: 'GB.4', name: { A: 'Kiểm toán, quyết toán dự án', B: 'Kiểm toán, quyết toán dự án' }, docType: 'PROJECT_ACCOUNT', settled: true },
  { code: 'GB.5', name: { A: 'Quyết toán giá bán, Sở Xây dựng cho ý kiến (30 ngày)', B: 'Quyết toán giá bán, Sở Xây dựng kiểm tra' }, docType: 'SALE_PRICE_SETTLED', settled: true },
];

/** The papers the price dossier needs (Nghị định 100/2024 Điều 35 khoản 2), found where the records keep them. */
const NEEDS: { name: string; basis: string; folders: string[]; docType?: DocTypeKey; routes: ('A' | 'B')[] }[] = [
  { name: 'Đơn đề nghị thẩm định giá bán (mẫu Phụ lục I)', basis: 'Nghị định 100/2024, Điều 35 khoản 2a', folders: [], docType: 'SALE_PRICE_FILE', routes: ['B'] },
  { name: 'Văn bản chấp thuận chủ trương đầu tư', basis: 'Nghị định 100/2024, Điều 35 khoản 2b', folders: ['01.1.02', '01.1.09'], routes: ['A', 'B'] },
  { name: 'Quyết định giao đất hoặc giấy chứng nhận quyền sử dụng đất', basis: 'Nghị định 100/2024, Điều 35 khoản 2b', folders: ['01.1.10', '01.3.04'], routes: ['A', 'B'] },
  { name: 'Quyết định phê duyệt quy hoạch chi tiết 1/500', basis: 'Nghị định 100/2024, Điều 35 khoản 2b', folders: ['01.1.04', '02.1'], routes: ['A', 'B'] },
  { name: 'Giấy phép xây dựng', basis: 'Nghị định 100/2024, Điều 35 khoản 2b', folders: ['01.2.04'], routes: ['A', 'B'] },
  { name: 'Phương án, hồ sơ xây dựng giá bán', basis: 'Nghị định 100/2024, Điều 35 khoản 2c; Nghị định 192/2025, Điều 13', folders: [], docType: 'SALE_PRICE_FILE', routes: ['A', 'B'] },
  { name: 'Kết quả thẩm tra giá bán của tư vấn độc lập', basis: 'Nghị định 192/2025, Điều 13 khoản 1', folders: [], docType: 'SALE_PRICE_REVIEW', routes: ['A'] },
];

const num = (v: Prisma.Decimal | null | undefined) => (v === null || v === undefined ? 0 : Number(v));

@Controller('projects/:project/sale-price')
@UseGuards(AccessTokenGuard)
export class SalePriceController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get()
  async get(@Param('project') project: string) {
    const p = await this.prisma.project.findUnique({ where: { code: project }, select: { costBreakdown: true } });
    if (!p) throw new NotFoundException('Không tìm thấy dự án.');
    const [rows, filed, folders] = await Promise.all([
      this.prisma.salePrice.findMany({ where: { projectCode: project } }),
      this.prisma.intakeItem.findMany({ where: { projectCode: project, status: 'FILED', docType: { in: [...new Set([...STEPS.map((s) => s.docType), ...NEEDS.flatMap((n) => (n.docType ? [n.docType] : []))])] } }, select: { docType: true, documentId: true, result: true } }),
      this.prisma.dossierFolder.findMany({ where: { projectCode: project, code: { in: NEEDS.flatMap((n) => n.folders) } }, select: { id: true, code: true } }),
    ]);
    const counts = await this.prisma.storedFile.groupBy({ by: ['ownerId'], where: { ownerType: DOSSIER_OWNER, latest: true, deletedAt: null, ownerId: { in: folders.map((f) => f.id) } }, _count: true });
    const full = new Set(counts.filter((c) => c._count).map((c) => folders.find((f) => f.id === c.ownerId)?.code));
    const files = new Map((await this.prisma.storedFile.findMany({ where: { documentId: { in: filed.map((f) => f.documentId) }, latest: true, deletedAt: null }, select: { documentId: true, id: true, name: true } })).map((f) => [f.documentId, f]));
    const papers = (t: DocTypeKey) => filed.filter((f) => f.docType === t && files.has(f.documentId)).map((f) => {
      const c = (f.result as { filed?: { title: string; number: string; issuedOn: string | null } }).filed;
      return { id: files.get(f.documentId)!.id, name: files.get(f.documentId)!.name, title: c?.title ?? '', number: c?.number ?? '', issuedOn: c?.issuedOn ?? null };
    });

    const view = (kind: SalePriceKind) => {
      const r = rows.find((x) => x.kind === kind);
      if (!r) return null;
      const input = { costs: r.costs as unknown as CostLine[], profitRate: num(r.profitRate), saleArea: num(r.saleArea), vatRate: num(r.vatRate) };
      return { route: r.route as 'A' | 'B', ...input, note: r.note, updatedAt: r.updatedAt, ...priceOf(input) };
    };
    const proposed = view('PROPOSED');
    const settled = view('SETTLED');
    const route = proposed?.route ?? 'A';
    // Until a price is drafted, the cost lines start from the approved investment total.
    const breakdown = (p.costBreakdown as { item: string; after: string | null }[]).filter((c) => c.after && !/^Tổng/i.test(c.item));
    const base = breakdown.reduce((s, c) => s + BigInt(c.after!), 0n);
    const suggest: CostLine[] = breakdown.map((c) => ({ item: c.item, amount: c.after! })).concat(base ? [{ item: `Chi phí kinh doanh (${BUSINESS_COST_RATE} %)`, amount: ((base * BigInt(BUSINESS_COST_RATE)) / 100n).toString() }] : []);

    const steps = STEPS.map((s) => ({ code: s.code, name: s.name[route], settled: s.settled, papers: papers(s.docType) }));
    const current = steps.find((s) => !s.papers.length)?.code ?? null;
    return {
      route, proposed, settled, suggest, maxProfit: MAX_PROFIT,
      steps: steps.map((s) => ({ ...s, state: s.papers.length ? 'done' : s.code === current ? 'waiting' : 'later' })),
      needs: NEEDS.filter((n) => n.routes.includes(route)).map((n) => ({ name: n.name, basis: n.basis, folders: n.folders, ok: (n.docType ? filed.some((f) => f.docType === n.docType) : false) || n.folders.some((c) => full.has(c)) })),
      // Điều 35 khoản 3e: a lower settled price is paid back to buyers; a higher one is never charged.
      difference: proposed && settled ? { perM2: settled.perM2 - proposed.perM2, refundPer60m2: refundFor(proposed.perM2, settled.perM2, 60) } : null,
    };
  }

  @Put(':kind')
  @Need('pm.legal')
  async save(@Param('project') project: string, @Param('kind', new ParseEnumPipe(['PROPOSED', 'SETTLED'])) kind: SalePriceKind, @Body(body(PriceDto)) dto: PriceDto, @Req() req: AuthedRequest) {
    if (!(await this.prisma.project.findUnique({ where: { code: project } }))) throw new NotFoundException('Không tìm thấy dự án.');
    if (!dto.costs.length) throw new BadRequestException('Ghi ít nhất một khoản chi phí.');
    const data = { route: dto.route ?? 'A', costs: dto.costs as unknown as Prisma.InputJsonValue, profitRate: dto.profitRate, saleArea: dto.saleArea, vatRate: dto.vatRate, note: dto.note ?? '', updatedById: req.auth.sub };
    await this.prisma.salePrice.upsert({ where: { projectCode_kind: { projectCode: project, kind } }, create: { projectCode: project, kind, ...data }, update: data });
    return { ok: true };
  }
}
