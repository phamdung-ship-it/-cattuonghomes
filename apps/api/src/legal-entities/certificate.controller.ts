import { Body, ConflictException, Controller, HttpCode, Inject, NotFoundException, Param, Post } from '@nestjs/common';
import { body } from '@home/server-kit';
import { IsUUID } from 'class-validator';
import { Need } from '../access/need';
import { openFile } from '../files/storage';
import { partsOf } from '../intake/prepare';
import { DocumentReader } from '../intake/reader';
import { today } from '../legal/common';
import { PrismaService } from '../prisma.service';
import { day } from '../schedule/schedule.service';
import { asOf, badProfileValue, PROFILE_FIELDS, ROLES } from './record';

class ReadDto {
  @IsUUID() fileId!: string;
}

async function bytes(key: string): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const c of await openFile(key)) chunks.push(c as Buffer);
  return Buffer.concat(chunks);
}

const norm = (s: unknown) => String(s ?? '').normalize('NFC').trim().toLowerCase().replace(/\s+/g, ' ');

/**
 * CTG One trich-xuat «Cập nhật từ tài liệu»: the AI reads a business registration certificate filed on the entity and
 * returns, field by field, today's value beside the value read and its page. Nothing is written: the person picks the
 * lines and they become a «Thay đổi ĐKDN» draft, confirmed through the usual approval.
 */
@Controller('legal-entities')
@Need('legal.entities')
export class EntityCertificateController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(DocumentReader) private readonly reader: DocumentReader,
  ) {}

  @Post(':code/read-certificate')
  @HttpCode(200)
  async read(@Param('code') code: string, @Body(body(ReadDto)) dto: ReadDto) {
    if (!this.reader.configured()) throw new ConflictException('Chưa cấu hình dịch vụ AI đọc tài liệu.');
    const file = await this.prisma.storedFile.findUnique({ where: { id: dto.fileId } });
    const changes = file?.ownerType === 'legalentitychange' ? await this.prisma.legalEntityChange.count({ where: { id: file.ownerId, entityCode: code } }) : 0;
    if (!file || !file.latest || (!(file.ownerType === 'legalentity' && file.ownerId === code) && !changes)) throw new NotFoundException('Không tìm thấy tệp trong hồ sơ của pháp nhân này.');
    const { parts, note } = await partsOf(file.name, await bytes(file.storageKey));
    if (!parts.length) return { readable: false, reason: note || 'Tệp không có nội dung đọc được (bản scan cần rõ nét).', fields: [], officers: [], members: [] };
    const a = await this.reader.certificate({ fileName: file.name, note, parts, fields: Object.fromEntries(Object.entries(PROFILE_FIELDS).map(([k, v]) => [k, v.label])), roles: ROLES });
    const held = asOf((await this.prisma.legalEntityVersion.findMany({ where: { entityCode: code } })).map((v) => ({ ...v, data: v.data as Record<string, unknown>, validFrom: day(v.validFrom)! })), today());
    const profile = held.find((v) => v.kind === 'PROFILE')?.data ?? {};
    const officers = held.filter((v) => v.kind === 'OFFICER');
    const members = held.filter((v) => v.kind === 'MEMBER');
    return {
      readable: a.readable, reason: a.reason, file: { id: file.id, name: file.name },
      // A value the record would refuse (a bad date, a word in a money field) is shown but not offered.
      fields: a.fields.filter((f) => f.value.trim()).map((f) => ({
        key: f.key, label: PROFILE_FIELDS[f.key]?.label ?? f.key, current: profile[f.key] === undefined || profile[f.key] === null ? '' : String(profile[f.key]), value: f.value.trim(), page: f.page,
        same: norm(profile[f.key]) === norm(f.value), error: badProfileValue(f.key, f.value.trim()),
      })),
      officers: a.officers.filter((o) => o.name.trim()).map((o) => ({ ...o, roleLabel: ROLES[o.role] ?? o.role, idNumber: o.idNumber.replace(/\D/g, ''), known: officers.some((v) => v.data.role === o.role && norm(v.data.name) === norm(o.name)) })),
      members: a.members.filter((m) => m.name.trim()).map((m) => ({ ...m, capital: m.capital.replace(/\D/g, ''), idNumber: m.idNumber.replace(/\D/g, ''), known: members.some((v) => norm(v.data.name) === norm(m.name)) })),
    };
  }
}
