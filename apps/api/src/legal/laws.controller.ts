import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, HttpCode, Inject, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Put, Query, Req, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { can } from '@home/auth';
import { body, lines, trim } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsDateString, IsIn, IsOptional, IsString, IsUUID, Length } from 'class-validator';
import { Need } from '../access/need';
import { AccessTokenGuard, type AuthedRequest } from '../auth/auth.guard';
import { friendlyWriteError } from '../common/list';
import type { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma.service';
import { day } from '../schedule/schedule.service';
import { today } from './common';
import { docxText } from '../common/docx';
import { pickExact, searchGazette, wordOriginal, type GazetteDoc } from './collect/gazette';
import { ENDING_KINDS, ISSUERS, LAW_TYPES, plain, PREAMBLE, RELATION_KINDS, RELIABILITY, splitArticles, VALIDITY_LABEL, validityOn, type Validity } from './laws';

class LawDto {
  @Transform(trim) @IsString() @Length(2, 80) number!: string;
  @Transform(trim) @IsString() @Length(3, 500) title!: string;
  @IsIn(Object.keys(LAW_TYPES)) docType!: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 200) issuer?: string;
  @IsOptional() @IsDateString({ strict: true }) issuedOn?: string | null;
  @IsOptional() @IsDateString({ strict: true }) validFrom?: string | null;
  @IsOptional() @IsDateString({ strict: true }) validTo?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 500) sourceUrl?: string;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) note?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 200) signer?: string;
  // free text: the screen suggests Công báo, vbpl.vn and the sealed original, any other source may be named.
  @IsOptional() @Transform(trim) @IsString() @Length(0, 200) checkedSource?: string;
  @IsOptional() @IsDateString({ strict: true }) checkedOn?: string | null;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) scope?: string;
  @IsOptional() @IsIn(Object.keys(RELIABILITY)) reliability?: string;
  /** Full text pasted in; split into articles. */
  @IsOptional() @IsString() @Length(0, 2_000_000) text?: string;
}

class TextDto {
  @IsString() @Length(20, 2_000_000) text!: string;
}

class GazetteAddDto {
  @Transform(trim) @IsString() @Length(3, 80) number!: string;
  @IsOptional() @IsDateString({ strict: true }) issuedOn?: string | null;
}

class RelationDto {
  @IsUUID() toId!: string;
  @IsIn(Object.keys(RELATION_KINDS)) kind!: string;
  @IsOptional() @IsDateString({ strict: true }) appliesFrom?: string | null;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 500) note?: string;
}

const date = (v: string | null | undefined) => (v === undefined ? undefined : v ? new Date(v) : null);
const MAX_HITS = 5;

/**
 * Legal spec v3 §1 «Tra cứu pháp luật»: everyone looks laws up as they stood on a chosen day and reads them article by article;
 * Pháp chế (`legal.records`) keeps the library. A document reaches people outside Pháp chế only once a second person has
 * checked it against the official text, so a typo in a date never becomes advice.
 */
@Controller('legal')
@UseGuards(AccessTokenGuard)
export class LegalLawsController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get('laws')
  async list(@Req() req: AuthedRequest, @Query('on') onQ?: string, @Query('q') q?: string) {
    const on = onQ && /^\d{4}-\d{2}-\d{2}$/.test(onQ) ? onQ : today();
    const editor = can(req.auth, 'legal.records');
    const docs = await this.prisma.lawDocument.findMany({
      where: editor ? {} : { verifiedAt: { not: null } },
      include: { _count: { select: { provisions: { where: { label: { not: PREAMBLE } } } } }, affected: { select: { kind: true, appliesFrom: true } } },
      orderBy: [{ issuedOn: { sort: 'desc', nulls: 'last' } }, { number: 'asc' }],
    });
    const term = q?.trim() ?? '';
    // Article text is searched in the database (accents as typed); number, title and issuer also forgive missing accents.
    const hits = new Map<string, { label: string; heading: string; snippet: string }[]>();
    if (term.length >= 2) {
      const rows = await this.prisma.lawProvision.findMany({
        where: { documentId: { in: docs.map((d) => d.id) }, OR: [{ content: { contains: term, mode: 'insensitive' } }, { heading: { contains: term, mode: 'insensitive' } }] },
        select: { documentId: true, label: true, heading: true, content: true },
        orderBy: [{ documentId: 'asc' }, { ord: 'asc' }],
      });
      for (const r of rows) {
        const list = hits.get(r.documentId) ?? [];
        if (list.length < MAX_HITS) list.push({ label: r.label, heading: r.heading, snippet: snippet(r.content, term) });
        hits.set(r.documentId, list);
      }
    }
    const needle = plain(term);
    const items = docs
      .map((d) => {
        const state = validityOn({ validFrom: day(d.validFrom), validTo: day(d.validTo) }, on, endedOn(d.affected));
        return {
          id: d.id, number: d.number, title: d.title, docType: d.docType, typeLabel: LAW_TYPES[d.docType] ?? d.docType, issuer: d.issuer,
          issuedOn: day(d.issuedOn), validFrom: day(d.validFrom), validTo: day(d.validTo), state, stateLabel: VALIDITY_LABEL[state],
          verified: !!d.verifiedAt, articles: d._count.provisions, hits: hits.get(d.id) ?? [], reliability: d.reliability, reliabilityLabel: RELIABILITY[d.reliability] ?? d.reliability,
        };
      })
      .filter((d) => !needle || d.hits.length || plain(`${d.number} ${d.title} ${d.issuer}`).includes(needle));
    return { on, canEdit: editor, types: LAW_TYPES, relationKinds: RELATION_KINDS, states: VALIDITY_LABEL, reliability: RELIABILITY, issuers: [...new Set([...ISSUERS, ...docs.map((d) => d.issuer).filter(Boolean)])], items };
  }

  /**
   * The picker of a duty's legal basis by number or title, accents forgiven. Verified texts come first; one just added
   * from the duty form is offered too, marked unchecked, so the duty can cite it before Pháp chế checks it.
   */
  @Get('law-picker')
  async picker(@Query('q') q = '') {
    const needle = plain(q.trim());
    const docs = await this.prisma.lawDocument.findMany({ select: { id: true, number: true, title: true, verifiedAt: true }, orderBy: [{ issuedOn: { sort: 'desc', nulls: 'last' } }, { id: 'asc' }] });
    return docs
      .filter((d) => !needle || plain(`${d.number} ${d.title}`).includes(needle))
      .sort((a, b) => Number(!a.verifiedAt) - Number(!b.verifiedAt))
      .slice(0, 30)
      .map((d) => ({ value: d.id, label: `${d.number} — ${d.title}${d.verifiedAt ? '' : ' (chưa xác minh)'}` }));
  }

  /** What the duty form's «Thêm văn bản mới» offers to pick: document types and the usual issuers. */
  @Get('law-picker/options')
  pickerOptions() {
    return { types: Object.entries(LAW_TYPES).map(([value, label]) => ({ value, label })), issuers: ISSUERS };
  }

  @Get('law-picker/:id/articles')
  async articles(@Param('id', ParseUUIDPipe) id: string) {
    const rows = await this.prisma.lawProvision.findMany({ where: { documentId: id, label: { not: PREAMBLE } }, select: { id: true, label: true, heading: true }, orderBy: { ord: 'asc' } });
    return rows.map((r) => ({ value: r.id, label: [r.label, r.heading].filter(Boolean).join('. ') }));
  }

  @Get('laws/:id')
  async detail(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest, @Query('on') onQ?: string) {
    const on = onQ && /^\d{4}-\d{2}-\d{2}$/.test(onQ) ? onQ : today();
    const editor = can(req.auth, 'legal.records');
    const d = await this.prisma.lawDocument.findUnique({
      where: { id },
      include: {
        provisions: { orderBy: { ord: 'asc' }, select: { id: true, label: true, heading: true, content: true } },
        acting: { include: { to: { select: { id: true, number: true, title: true, verifiedAt: true } } } },
        affected: { include: { from: { select: { id: true, number: true, title: true, verifiedAt: true } } } },
      },
    });
    if (!d || (!editor && !d.verifiedAt)) throw new NotFoundException('Không tìm thấy văn bản.');
    const people = await this.prisma.user.findMany({ where: { id: { in: [d.createdById, d.verifiedById].filter((x): x is string => !!x) } }, select: { id: true, fullName: true } });
    const name = (u: string | null) => people.find((p) => p.id === u)?.fullName ?? null;
    const state: Validity = validityOn({ validFrom: day(d.validFrom), validTo: day(d.validTo) }, on, endedOn(d.affected));
    const visible = (x: { verifiedAt: Date | null }) => editor || !!x.verifiedAt;
    return {
      on, canEdit: editor, types: LAW_TYPES, relationKinds: RELATION_KINDS, canVerify: editor && !d.verifiedAt && d.createdById !== req.auth.sub,
      id: d.id, number: d.number, title: d.title, docType: d.docType, typeLabel: LAW_TYPES[d.docType] ?? d.docType, issuer: d.issuer,
      issuedOn: day(d.issuedOn), validFrom: day(d.validFrom), validTo: day(d.validTo), sourceUrl: d.sourceUrl, note: d.note,
      signer: d.signer, checkedSource: d.checkedSource, checkedOn: day(d.checkedOn), scope: d.scope, reliability: d.reliability, reliabilityLabel: RELIABILITY[d.reliability] ?? d.reliability,
      reliabilities: RELIABILITY, issuers: ISSUERS, fromGazette: /congbao\.chinhphu\.vn/.test(d.sourceUrl),
      state, stateLabel: VALIDITY_LABEL[state], verified: !!d.verifiedAt, verifiedAt: d.verifiedAt, verifiedBy: name(d.verifiedById), createdBy: name(d.createdById),
      provisions: d.provisions,
      relations: [
        ...d.acting.filter((r) => visible(r.to)).map((r) => ({ id: r.id, way: 'ACTS' as const, kind: r.kind, kindLabel: RELATION_KINDS[r.kind] ?? r.kind, appliesFrom: day(r.appliesFrom), note: r.note, other: { id: r.to.id, number: r.to.number, title: r.to.title } })),
        ...d.affected.filter((r) => visible(r.from)).map((r) => ({ id: r.id, way: 'AFFECTED' as const, kind: r.kind, kindLabel: RELATION_KINDS[r.kind] ?? r.kind, appliesFrom: day(r.appliesFrom), note: r.note, other: { id: r.from.id, number: r.from.number, title: r.from.title } })),
      ],
    };
  }

  @Post('laws')
  @Need('legal.records')
  async create(@Body(body(LawDto)) dto: LawDto, @Req() req: AuthedRequest) {
    const { text, ...rest } = dto;
    checkDates(dto);
    const doc = await this.prisma.lawDocument
      .create({ data: { ...rest, issuedOn: date(dto.issuedOn), validFrom: date(dto.validFrom), validTo: date(dto.validTo), checkedOn: date(dto.checkedOn), createdById: req.auth.sub } })
      .catch((e) => friendlyWriteError(e, { unique: 'Số hiệu này đã có trong kho.' }));
    if (text?.trim()) await saveArticles(this.prisma, doc.id, text);
    return { id: doc.id };
  }

  /** Changing what a checked document says puts it back to unchecked. */
  @Patch('laws/:id')
  @Need('legal.records')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body(body(LawDto)) dto: LawDto) {
    const { text: _, ...rest } = dto;
    checkDates(dto);
    await this.prisma.lawDocument
      .update({ where: { id }, data: { ...rest, issuedOn: date(dto.issuedOn), validFrom: date(dto.validFrom), validTo: date(dto.validTo), checkedOn: date(dto.checkedOn), verifiedAt: null, verifiedById: null } })
      .catch((e) => friendlyWriteError(e, { unique: 'Số hiệu này đã có trong kho.' }));
    return { id };
  }

  /** «Lấy toàn văn từ tệp»: the text of a Word or plain-text file, for the form to show before saving. */
  @Post('laws/text-from-file')
  @HttpCode(200)
  @Need('legal.records')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 25 * 1024 * 1024 } }))
  textFromFile(@UploadedFile() file: Express.Multer.File | undefined) {
    if (!file) throw new BadRequestException('Chọn tệp.');
    const ext = file.originalname.split('.').pop()?.toLowerCase() ?? '';
    let text = '';
    try {
      if (ext === 'docx') text = docxText(file.buffer);
      else if (ext === 'txt') text = file.buffer.toString('utf8');
      else if (ext === 'html' || ext === 'htm') text = plainHtml(file.buffer.toString('utf8'));
      else throw new BadRequestException('Chọn bản Word (.docx), .txt hoặc .html. Bản PDF hoặc .doc: mở bằng Word rồi lưu thành .docx.');
    } catch (e) {
      if (e instanceof BadRequestException) throw e;
      throw new BadRequestException('Không đọc được tệp này.');
    }
    text = text.replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
    if (text.length < 20) throw new BadRequestException('Tệp không có chữ để lấy.');
    return { text, articles: (text.match(/^\s*Điều\s+\d+/gimu) ?? []).length };
  }

  @Put('laws/:id/text')
  @Need('legal.records')
  async replaceText(@Param('id', ParseUUIDPipe) id: string, @Body(body(TextDto)) dto: TextDto) {
    if (!(await this.prisma.lawDocument.findUnique({ where: { id }, select: { id: true } }))) throw new NotFoundException('Không tìm thấy văn bản.');
    const n = await saveArticles(this.prisma, id, dto.text);
    await this.prisma.lawDocument.update({ where: { id }, data: { verifiedAt: null, verifiedById: null } });
    return { articles: n };
  }

  @Post('laws/:id/verify')
  @HttpCode(200)
  @Need('legal.records')
  async verify(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const d = await this.prisma.lawDocument.findUnique({ where: { id }, include: { _count: { select: { provisions: true } } } });
    if (!d) throw new NotFoundException('Không tìm thấy văn bản.');
    if (d.createdById === req.auth.sub) throw new ForbiddenException('Người nhập không tự xác minh văn bản của mình.');
    if (!d.validFrom) throw new ConflictException('Ghi ngày có hiệu lực trước khi xác minh.');
    if (!d._count.provisions) throw new ConflictException('Văn bản chưa có toàn văn.');
    await this.prisma.lawDocument.update({ where: { id }, data: { verifiedAt: new Date(), verifiedById: req.auth.sub } });
    return { ok: true };
  }

  @Delete('laws/:id')
  @Need('legal.records')
  async remove(@Param('id', ParseUUIDPipe) id: string) {
    const d = await this.prisma.lawDocument.findUnique({ where: { id }, select: { verifiedAt: true } });
    if (!d) throw new NotFoundException('Không tìm thấy văn bản.');
    if (d.verifiedAt) throw new ConflictException('Văn bản đã xác minh, không xoá được. Sửa thông tin nếu sai.');
    await this.prisma.lawDocument.delete({ where: { id } });
    return { ok: true };
  }

  @Post('laws/:id/relations')
  @Need('legal.records')
  async relate(@Param('id', ParseUUIDPipe) id: string, @Body(body(RelationDto)) dto: RelationDto) {
    if (dto.toId === id) throw new BadRequestException('Chọn một văn bản khác.');
    const rel = await this.prisma.lawRelation
      .create({ data: { fromId: id, toId: dto.toId, kind: dto.kind, appliesFrom: date(dto.appliesFrom), note: dto.note ?? '' } })
      .catch((e) => friendlyWriteError(e, { unique: 'Quan hệ này đã có.' }));
    return { id: rel.id };
  }

  @Delete('law-relations/:id')
  @Need('legal.records')
  async unrelate(@Param('id', ParseUUIDPipe) id: string) {
    await this.prisma.lawRelation.delete({ where: { id } }).catch((e) => friendlyWriteError(e));
    return { ok: true };
  }

  /** «Văn bản mới phát hiện» → library: a draft with the facts already typed there, or the existing document of that number. */
  @Post('law-changes/:id/to-library')
  @Need('legal.records')
  async fromChange(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const c = await this.prisma.lawChange.findUnique({ where: { id } });
    if (!c) throw new NotFoundException('Không tìm thấy văn bản.');
    if (!c.number.trim()) throw new ConflictException('Ghi số hiệu văn bản trước.');
    const old = await this.prisma.lawDocument.findUnique({ where: { number: c.number.trim() }, select: { id: true } });
    const doc = old ?? (await this.prisma.lawDocument.create({
      data: { number: c.number.trim(), title: c.title, docType: c.docType ?? guessType(c.number, c.title), issuer: c.issuer, issuedOn: c.issuedOn, validFrom: c.effectiveOn, note: c.summary.slice(0, 2000), createdById: req.auth.sub },
    }));
    await this.prisma.lawChange.update({ where: { id }, data: { lawId: doc.id } });
    return { id: doc.id };
  }

  /** «Thêm theo số hiệu»: the Công báo entries matching a number or words, for Pháp chế to pick from. */
  @Get('gazette/search')
  @Need('legal.records')
  async gazette(@Query('q') q?: string) {
    const items = await searchGazette(q ?? '').catch(() => {
      throw new ConflictException('Không kết nối được Công báo. Thử lại sau hoặc thêm văn bản bằng tay.');
    });
    const have = new Set((await this.prisma.lawDocument.findMany({ where: { number: { in: items.map((x) => x.number) } }, select: { number: true } })).map((x) => x.number));
    return items.map((x) => ({ ...x, inLibrary: have.has(x.number), hasWord: x.files.some((f) => f.ext === 'docx') }));
  }

  /** Adds the Công báo document of this number: the server searches again, so only an official entry is ever stored. */
  @Post('laws/from-gazette')
  @Need('legal.records')
  async fromGazette(@Body(body(GazetteAddDto)) dto: GazetteAddDto, @Req() req: AuthedRequest) {
    const hit = pickExact(await searchGazette(dto.number).catch(() => []), dto.number, dto.issuedOn);
    if (!hit) throw new ConflictException('Không tìm thấy đúng số hiệu này trên Công báo. Thêm văn bản bằng tay.');
    const old = await this.prisma.lawDocument.findUnique({ where: { number: hit.number }, select: { id: true } });
    if (old) return { id: old.id, articles: 0, existed: true };
    const doc = await this.prisma.lawDocument.create({
      data: {
        number: hit.number, title: (hit.summary || hit.title || hit.number).slice(0, 500), docType: typeOf(hit), issuer: hit.issuer ?? '', signer: hit.signer ?? '',
        issuedOn: date(hit.issuedOn), validFrom: date(hit.validFrom), validTo: date(hit.validTo), sourceUrl: hit.url, reliability: 'ORIGINAL',
        checkedSource: 'Công báo (congbao.chinhphu.vn)', checkedOn: new Date(today()), createdById: req.auth.sub,
      },
    });
    return { id: doc.id, articles: await this.original(doc.id, hit), existed: false };
  }

  /** «Lấy bản gốc từ Công báo»: the Word original replaces the stored text and the document goes back to unchecked. */
  @Post('laws/:id/from-gazette')
  @HttpCode(200)
  @Need('legal.records')
  async fetchOriginal(@Param('id', ParseUUIDPipe) id: string) {
    const d = await this.prisma.lawDocument.findUnique({ where: { id }, select: { number: true, issuedOn: true } });
    if (!d) throw new NotFoundException('Không tìm thấy văn bản.');
    const hit = pickExact(await searchGazette(d.number).catch(() => []), d.number, day(d.issuedOn));
    // A text just posted is in the feed before the search index: the Word link the feed gave is used instead.
    const fed = hit ? null : await this.prisma.lawChange.findFirst({ where: { lawId: id, docxUrl: { not: '' } }, select: { docxUrl: true, detailUrl: true } });
    if (!hit && !fed) throw new ConflictException('Không tìm thấy đúng số hiệu này trên Công báo.');
    const articles = await this.original(id, hit ?? { files: [{ url: fed!.docxUrl, ext: 'docx', ord: 0 }] });
    if (!articles) throw new ConflictException('Công báo chưa có bản Word của văn bản này. Dán toàn văn bằng tay.');
    await this.prisma.lawDocument.update({ where: { id }, data: { sourceUrl: hit?.url ?? fed!.detailUrl, verifiedAt: null, verifiedById: null } });
    return { articles };
  }

  /** Articles from the Word original; 0 when there is none or it cannot be read (the facts are still kept). */
  private async original(id: string, hit: Pick<GazetteDoc, 'files'>): Promise<number> {
    try {
      const word = await wordOriginal(hit);
      return word ? await saveArticles(this.prisma, id, docxText(word)) : 0;
    } catch {
      return 0;
    }
  }

}

export async function saveArticles(db: PrismaService, documentId: string, text: string): Promise<number> {
  const parts = splitArticles(text);
  if (!parts.length) throw new BadRequestException('Không đọc được điều nào từ nội dung đã dán.');
  const data: Prisma.LawProvisionCreateManyInput[] = parts.map((p, ord) => ({ documentId, ord, ...p }));
  await db.$transaction([db.lawProvision.deleteMany({ where: { documentId } }), db.lawProvision.createMany({ data })]);
  return parts.filter((p) => p.label !== PREAMBLE).length;
}

const GAZETTE_TYPE: Record<string, string> = { 'bộ luật': 'CODE', luật: 'LAW', 'nghị quyết': 'RESOLUTION', 'pháp lệnh': 'ORDINANCE', 'nghị định': 'DECREE', 'quyết định': 'DECISION', 'thông tư': 'CIRCULAR', 'thông tư liên tịch': 'JOINT_CIRCULAR', 'văn bản hợp nhất': 'CONSOLIDATED', 'hiến pháp': 'CONSTITUTION' };
const typeOf = (x: GazetteDoc) => GAZETTE_TYPE[(x.type ?? '').trim().toLowerCase()] ?? guessType(x.number, x.summary ?? '');

function endedOn(affected: { kind: string; appliesFrom: Date | null }[]): string | null {
  return affected.filter((r) => ENDING_KINDS.has(r.kind) && r.appliesFrom).map((r) => day(r.appliesFrom)!).sort()[0] ?? null;
}

function checkDates(d: { validFrom?: string | null; validTo?: string | null }) {
  if (d.validFrom && d.validTo && d.validTo <= d.validFrom) throw new BadRequestException('Ngày hết hiệu lực phải sau ngày có hiệu lực.');
}

function snippet(content: string, term: string): string {
  const i = content.toLowerCase().indexOf(term.toLowerCase());
  if (i < 0) return content.slice(0, 160);
  // Start on a word, not halfway through «người».
  const from = i > 60 ? content.indexOf(' ', i - 60) + 1 || i : 0;
  return `${from ? '…' : ''}${content.slice(from, i + term.length + 100).replace(/\n/g, ' ')}${i + term.length + 100 < content.length ? '…' : ''}`;
}

/** Vietnamese document numbers end in the type: 15/2023/QH15 is a law, 99/2015/NĐ-CP a decree, 19/2016/TT-BXD a circular. */
export function guessType(number: string, title: string): string {
  const s = `${number} ${title}`.toUpperCase();
  if (/BỘ LUẬT/.test(s)) return 'CODE';
  if (/\/QH\d*|LUẬT/.test(s)) return 'LAW';
  if (/NĐ-CP|NGHỊ ĐỊNH/.test(s)) return 'DECREE';
  if (/TTLT/.test(s)) return 'JOINT_CIRCULAR';
  if (/\/TT-|THÔNG TƯ/.test(s)) return 'CIRCULAR';
  if (/NQ|NGHỊ QUYẾT/.test(s)) return 'RESOLUTION';
  if (/QĐ|QUYẾT ĐỊNH/.test(s)) return 'DECISION';
  return 'OTHER';
}

/** Text of a saved web page: paragraph and line breaks kept, tags and entities dropped. */
function plainHtml(html: string) {
  return html.replace(/<(script|style)[\s\S]*?<\/\1>/gi, '').replace(/<br\s*\/?>|<\/(p|div|li|tr|h\d)>/gi, '\n').replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#(\d+);/g, (_, n: string) => String.fromCharCode(Number(n)))
    .replace(/[ \t]+\n/g, '\n');
}
