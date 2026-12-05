import { BadRequestException, Controller, Get, Inject, NotFoundException, Query } from '@nestjs/common';
import { Need } from '../access/need';
import { PrismaService } from '../prisma.service';
import { FIELDS, type FieldKey } from './doc-types';

/** What the last segment of a write path did, in words. */
const ACTIONS: Record<string, string> = { submit: 'Trình duyệt', withdraw: 'Rút về', approve: 'Duyệt', reject: 'Trả lại', sign: 'Ký', unsign: 'Huỷ ký', confirm: 'Xác nhận', bonds: 'Ghi bảo lãnh', items: 'Sửa bảng khối lượng' };
const actionOf = (method: string, path: string) => {
  const last = path.split('?')[0]!.split('/').filter(Boolean).at(-1) ?? '';
  return ACTIONS[last] ?? (method === 'DELETE' ? 'Xoá' : method === 'POST' ? 'Tạo' : 'Sửa');
};

/**
 * TL-05: where a record's values came from — the paper the reader took them from, with the page of each
 * field, who confirmed it and what they corrected — and every write made to it since.
 */
@Controller('trace')
export class TraceController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get()
  @Need('pm.contracts.view', 'pm.intake', 'pm.intake.view')
  async trace(@Query('owner') owner: string, @Query('id') id: string) {
    if (owner !== 'contract' || !/^[0-9a-f-]{36}$/i.test(id ?? '')) throw new BadRequestException('Chọn bản ghi cần truy vết.');
    const contract = await this.prisma.contract.findUnique({ where: { id }, select: { sourceDocumentId: true } });
    if (!contract) throw new NotFoundException('Không tìm thấy hợp đồng.');
    const [source, writes] = await Promise.all([this.source(contract.sourceDocumentId), this.prisma.auditLog.findMany({ where: { path: { contains: id }, method: { not: 'GET' }, status: { lt: 400 } }, orderBy: { at: 'desc' }, take: 50 })]);
    const users = new Map((await this.prisma.user.findMany({ where: { id: { in: [...new Set(writes.map((w) => w.userId).filter((u): u is string => !!u))] } }, select: { id: true, fullName: true } })).map((u) => [u.id, u.fullName]));
    return { source, history: writes.map((w) => ({ at: w.at, by: w.userId ? users.get(w.userId) ?? '' : 'Hệ thống', action: actionOf(w.method, w.path) })) };
  }

  private async source(documentId: string | null) {
    if (!documentId) return null;
    const [file, item] = await Promise.all([
      this.prisma.storedFile.findFirst({ where: { documentId, latest: true }, select: { id: true, name: true, deletedAt: true } }),
      this.prisma.intakeItem.findUnique({ where: { documentId }, select: { result: true, corrections: true, confirmedById: true, confirmedAt: true } }),
    ]);
    if (!file) return null;
    const read = (item?.result ?? {}) as { fields?: { key: FieldKey; value: string; confidence: number; page: number }[] };
    const fixed = (item?.corrections ?? {}) as Record<string, unknown>;
    const by = item?.confirmedById ? (await this.prisma.user.findUnique({ where: { id: item.confirmedById }, select: { fullName: true } }))?.fullName ?? '' : null;
    return {
      fileId: file.id, name: file.name, gone: !!file.deletedAt, confirmedBy: by, confirmedAt: item?.confirmedAt ?? null,
      fields: (read.fields ?? []).map((f) => ({ key: f.key, label: FIELDS[f.key] ?? f.key, value: f.value, page: f.page, confidence: f.confidence, corrected: f.key in fixed })),
    };
  }
}
