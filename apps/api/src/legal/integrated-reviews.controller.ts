import { Body, ConflictException, Controller, ForbiddenException, Get, HttpCode, Inject, NotFoundException, Param, ParseUUIDPipe, Post, Put, Req, Res, UseGuards } from '@nestjs/common';
import { can } from '@home/auth';
import { body, lines } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsIn, IsOptional, IsString, IsUUID, Length } from 'class-validator';
import type { Response } from 'express';
import { Need } from '../access/need';
import { AccessTokenGuard, type AuthedRequest } from '../auth/auth.guard';
import { sendDocx, textBlocks, writeDocx } from '../common/docx';
import type { LegalReview, Prisma } from '../generated/prisma/client';
import { DocumentReader } from '../intake/reader';
import { PrismaService } from '../prisma.service';
import { day } from '../schedule/schedule.service';
import { readBytes } from '../files/storage';
import { docxText } from '../common/docx';
import { GROUPS, REVIEW_CHECKLIST } from './common';
import { lawTemplate } from './templates.controller';
import { clausesOf, LEVEL3, threeWay, VERDICT, type Clause, type Level, type ThreeWayRow } from './three-way';
import { CHANGE, DECISION, deviations, LEVEL, OBLIGATION, obligationsIn, riskLines, SOURCE_STATUS, sourceStatus, type Finding, type Obligation, type TextVersion } from './integrated';
import { headLines, letterheadOf, logoOf } from './letterheads.controller';
import { REVIEW_LABEL } from './reviews.controller';
import { findSources, sourceFacts } from './sources';

class TextDto {
  @IsString() @Length(20, 300_000) body!: string;
  @IsOptional() @IsIn(['LEGAL', 'SIGNED']) origin?: 'LEGAL' | 'SIGNED';
}

class ThreeWayDto {
  @IsOptional() @IsUUID() basisLawId?: string | null;
}

class SignedFileDto {
  /** Empty: the latest file filed as signed. */
  @IsOptional() @IsUUID() fileId?: string;
}

class DecideDto {
  @IsIn(Object.keys(DECISION)) decision!: string;
  @IsOptional() @Transform(lines) @IsString() @Length(0, 2000) note?: string;
}

const json = (v: unknown) => v as Prisma.InputJsonValue;

/**
 * SCR-P03-08 «Thẩm định hợp đồng tích hợp»: every contract sent to Pháp chế from another module or from a template, on one
 * screen with two panes. Left, the text: each save is a new version, the signed text is the last. Right, what the review found:
 * departures from the template, risks with their legal basis (AI, from the library's articles), and the dated duties after
 * signing. The conclusion and approval are those of «Thẩm định hợp đồng» (LG-02), so the rules stay in one place.
 */
@Controller('legal/integrated-reviews')
@UseGuards(AccessTokenGuard)
export class LegalIntegratedReviewsController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(DocumentReader) private readonly reader: DocumentReader,
  ) {}

  @Get()
  async list(@Req() req: AuthedRequest) {
    const all = can(req.auth, 'legal.view');
    const rows = await this.prisma.legalReview.findMany({ where: { kind: 'CONTRACT', ...(all ? {} : { requestedById: req.auth.sub }) }, orderBy: { createdAt: 'desc' }, take: 1000 });
    const entity = await this.entities(rows.map((r) => r.projectCode));
    const drafts = new Set((await this.prisma.contractDraft.findMany({ where: { reviewId: { in: rows.map((r) => r.id) } }, select: { reviewId: true } })).map((d) => d.reviewId));
    return {
      statuses: SOURCE_STATUS, canReview: can(req.auth, 'legal.review'),
      items: rows.map((r) => {
        const st = sourceStatus(r);
        return {
          id: r.id, code: r.code, subject: r.subject, source: sourceOf(r, drafts.has(r.id)), group: r.group, groupLabel: GROUPS[r.group as keyof typeof GROUPS] ?? '',
          entity: entity.get(r.projectCode ?? '') ?? '', partner: r.partner, value: r.value?.toString() ?? null, round: r.round, status: st, statusLabel: SOURCE_STATUS[st], dueOn: day(r.dueOn),
        };
      }),
    };
  }

  @Get(':id')
  async one(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const r = await this.review(id, req);
    const [template, people, entity, draft] = await Promise.all([
      r.templateId ? this.prisma.contractTemplate.findUnique({ where: { id: r.templateId }, select: { id: true, code: true, name: true, version: true } }) : null,
      this.prisma.user.findMany({ where: { id: { in: [r.requestedById, r.concludedById, ...(r.texts as unknown as TextVersion[]).map((t) => t.by)].filter((x): x is string => !!x) } }, select: { id: true, fullName: true } }),
      this.entities([r.projectCode]),
      this.prisma.contractDraft.findFirst({ where: { reviewId: r.id }, select: { id: true } }),
    ]);
    const name = (u: string | null) => people.find((p) => p.id === u)?.fullName ?? '';
    const legal = can(req.auth, 'legal.review');
    const working = legal && r.status === 'OPEN' && r.requestedById !== req.auth.sub;
    const texts = this.texts(r).map((t) => ({ ...t, byName: name(t.by) }));
    const st = sourceStatus(r);
    return {
      id: r.id, code: r.code, subject: r.subject, status: st, statusLabel: SOURCE_STATUS[st], reviewStatus: r.status, reviewLabel: REVIEW_LABEL[r.status], round: r.round,
      source: sourceOf(r, !!draft), group: GROUPS[r.group as keyof typeof GROUPS] ?? '', entity: entity.get(r.projectCode ?? '') ?? '', partner: r.partner, value: r.value?.toString() ?? null,
      requestedBy: name(r.requestedById), context: r.context, dueOn: day(r.dueOn), template, opinion: r.opinion, checklist: r.checklist, result: r.result, risk: r.risk, concludedBy: name(r.concludedById),
      texts, findings: r.findings as unknown as Finding[], obligations: r.obligations as unknown as Obligation[],
      rounds: [...(r.history as unknown as { round: number; result: string | null; concludedAt: string | null; dueOn: string }[]), { round: r.round, result: r.result, concludedAt: r.concludedAt?.toISOString() ?? null, dueOn: day(r.dueOn)! }],
      labels: { change: CHANGE, level: LEVEL, decision: DECISION, obligation: OBLIGATION, verdict: VERDICT, level3: LEVEL3 },
      threeWay: r.threeWay, basisLaw: r.basisLawId ? await this.prisma.lawDocument.findUnique({ where: { id: r.basisLawId }, select: { id: true, number: true, title: true } }) : null,
      signedFiles: await this.prisma.storedFile.count({ where: { ownerType: 'legalsigned', ownerId: r.id, latest: true, deletedAt: null } }),
      can: { edit: working, compare: working, decide: working, conclude: working, signed: legal && r.status === 'CLEARED', ai: this.reader.configured() },
    };
  }

  /** «Lưu phiên bản»: Pháp chế's edit of the text, kept beside the one the department sent. */
  @Put(':id/text')
  @Need('legal.review')
  async saveText(@Param('id', ParseUUIDPipe) id: string, @Body(body(TextDto)) dto: TextDto, @Req() req: AuthedRequest) {
    const r = await this.review(id, req);
    const signed = dto.origin === 'SIGNED';
    if (signed ? r.status !== 'CLEARED' : r.status !== 'OPEN') throw new ConflictException(signed ? 'Chỉ lưu bản đã ký sau khi Pháp chế đã duyệt.' : 'Chỉ sửa văn bản khi Pháp chế đang thẩm định.');
    const texts = this.texts(r);
    const next: TextVersion = { no: texts.length + 1, body: dto.body, origin: signed ? 'SIGNED' : 'LEGAL', by: req.auth.sub, at: new Date().toISOString() };
    // The signed text yields the duties to follow after signing; Pháp chế confirms or edits them.
    const obligations = signed ? obligationsIn(dto.body) : (r.obligations as unknown as Obligation[]);
    await this.prisma.legalReview.update({ where: { id }, data: { texts: json([...texts, next]), ...(signed ? { obligations: json(obligations) } : { draft: dto.body }) } });
    return { no: next.no, obligations: signed ? obligations.length : undefined };
  }

  /** «AI so mẫu»: departures from the template (by rule), then risks with their basis from the library (AI, when configured). */
  @Post(':id/compare')
  @HttpCode(200)
  @Need('legal.review')
  async compare(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest) {
    const r = await this.review(id, req);
    if (r.status !== 'OPEN') throw new ConflictException('Chỉ so mẫu khi Pháp chế đang thẩm định.');
    if (!r.draft.trim()) throw new ConflictException('Hợp đồng chưa có văn bản để so.');
    const template = r.templateId ? await this.prisma.contractTemplate.findUnique({ where: { id: r.templateId }, select: { body: true } }) : null;
    const devs = template ? deviations(template.body, r.draft) : [];
    let risks: Finding[] = [];
    const warnings: string[] = [];
    if (!template) warnings.push('Hợp đồng không soạn từ mẫu nên không so được sai lệch; chỉ rà rủi ro.');
    if (this.reader.configured()) {
      const sources = await findSources(this.prisma, `${r.subject} ${r.draft.slice(0, 4000)}`, { all: true, limit: 8 });
      const a = await this.reader.brief({
        job: 'You are the first reader for the legal officer of a Vietnamese real-estate developer. Find the risks in the contract below. For each, cite the library article it rests on as [n] when one applies; never cite anything not listed.',
        facts: [`Hợp đồng: ${r.subject}`, r.partner && `Đối tác: ${r.partner}`, devs.length && `Sai lệch so với mẫu:\n${devs.slice(0, 30).map((d) => `- ${CHANGE[d.change ?? ''] ?? ''} ${d.clause}: ${d.draft || d.template}`).join('\n')}`, sources.length && `Các điều trong kho tra cứu:\n${sourceFacts(sources)}`, `Văn bản:\n${r.draft.slice(0, 60_000)}`].filter(Boolean).join('\n\n'),
        sections: [{ key: 'risks', ask: 'one risk per line, exactly «Mức | Điều khoản | Rủi ro | Căn cứ | Đề xuất sửa», Mức being Nghiêm trọng, Cao, Trung bình or Thấp; most serious first.' }, { key: 'summary', ask: 'one sentence on the overall risk.' }],
      }).catch(() => null);
      if (a) {
        risks = riskLines(a.risks ?? '');
        if (a.summary) warnings.unshift(a.summary);
      } else warnings.push('Dịch vụ AI đang lỗi: chỉ có sai lệch so với mẫu.');
    } else warnings.push('Chưa cấu hình dịch vụ AI: rủi ro và căn cứ do Pháp chế ghi tay.');
    const findings = [...devs, ...risks];
    await this.prisma.legalReview.update({ where: { id }, data: { findings: json(findings), aiAt: new Date(), aiReport: risks.length ? risks.map((x) => `- ${LEVEL[x.level ?? ''] ?? ''} | ${x.clause} | ${x.draft} | ${x.basis} | ${x.suggestion}`).join('\n') : r.aiReport } });
    return { deviations: devs.length, risks: risks.length, warnings };
  }

  /**
   * «So sánh 3 nguồn»: the template, the rule (the articles of a library text Pháp chế picks, or the legal checklist) and the
   * contract, clause by clause. Pairing is by rule; the AI, when configured, only weighs the rows that differ and cites the library.
   */
  @Post(':id/three-way')
  @HttpCode(200)
  @Need('legal.review')
  async compareThree(@Param('id', ParseUUIDPipe) id: string, @Body(body(ThreeWayDto)) dto: ThreeWayDto, @Req() req: AuthedRequest) {
    const r = await this.review(id, req);
    if (!r.draft.trim()) throw new ConflictException('Hợp đồng chưa có văn bản để so.');
    const basisLawId = dto.basisLawId === undefined ? r.basisLawId : dto.basisLawId;
    const template = r.templateId ? await this.prisma.contractTemplate.findUnique({ where: { id: r.templateId }, select: { body: true, name: true, kind: true } }) : null;
    const law = basisLawId ? await this.prisma.lawDocument.findUnique({ where: { id: basisLawId }, select: { number: true, title: true, provisions: { orderBy: { ord: 'asc' }, select: { label: true, heading: true, content: true } } } }) : null;
    if (basisLawId && !law) throw new NotFoundException('Không tìm thấy văn bản căn cứ.');
    // CTG One so-sanh-ba-nguon: an approved statutory template issued by the text comes first, then the text's articles,
    // and only without either the legal checklist.
    const model = await lawTemplate(this.prisma, basisLawId ?? null, template?.kind);
    const modelClauses = model ? clausesOf(model.body) : [];
    const lawClauses: Clause[] = modelClauses.length ? modelClauses : (law?.provisions ?? []).filter((p) => p.label !== 'Phần mở đầu').map((p) => ({ no: p.label, heading: p.heading, content: p.content }));
    const checklist = !lawClauses.length;
    const rule: Clause[] = checklist ? REVIEW_CHECKLIST.map((item, i) => ({ no: `Mục ${i + 1}`, heading: item, content: item })) : lawClauses;
    const rows: ThreeWayRow[] = threeWay(clausesOf(r.draft), template ? clausesOf(template.body) : [], rule, { checklist, partner: !template });
    const warnings: string[] = [];
    if (!template) warnings.push('Hợp đồng không soạn từ mẫu CTG: cột mẫu CTG để trống, khác biệt được đánh giá như bản của đối tác.');
    if (checklist) warnings.push(law ? `Văn bản ${law.number} chưa có toàn văn: cột giữa là checklist pháp lý, không phải mẫu.` : 'Chưa chọn văn bản căn cứ: cột giữa là checklist pháp lý, không phải mẫu.');
    const odd = rows.map((x, i) => ({ x, i })).filter(({ x }) => x.verdict !== 'OK').slice(0, 30);
    if (odd.length && this.reader.configured()) {
      const a = await this.reader.brief({
        job: 'You are the first reader for the legal officer of a Vietnamese real-estate developer. For each numbered row, weigh the contract clause against the CTG template and the rule. Never cite anything not given.',
        facts: odd.map(({ x, i }) => `[${i + 1}] ${x.label}\nMẫu CTG: ${(x.template ?? '—').slice(0, 600)}\nQuy định: ${(x.rule ?? '—').slice(0, 600)}\nHợp đồng: ${(x.contract ?? '—').slice(0, 600)}`).join('\n\n'),
        sections: [{ key: 'rows', ask: 'one line per row, exactly «số | Mức | Đánh giá», Mức being Cao, Trung bình, Thấp or Không; start Đánh giá with «Trái quy định:» when the clause breaks the rule.' }],
      }).catch(() => null);
      const levels: Record<string, Level> = { cao: 'HIGH', 'trung bình': 'MEDIUM', thấp: 'LOW', không: 'NONE' };
      for (const line of (a?.rows ?? '').split('\n')) {
        const [n, lv, note] = line.replace(/^[-•*]\s*/, '').split('|').map((t) => t.trim());
        const row = rows[Number(n?.replace(/\D/g, '')) - 1];
        const level = levels[(lv ?? '').toLowerCase()];
        if (!row || !level || !note) continue;
        row.level = level;
        row.note = note.slice(0, 1000);
        if (/^trái quy định/i.test(note)) row.verdict = 'AGAINST_RULE';
      }
      if (!a) warnings.push('Dịch vụ AI đang lỗi: bảng chỉ có đánh giá theo quy tắc.');
    }
    const basis = modelClauses.length && law ? `Mẫu pháp luật ${model!.name} (${law.number}${model!.basisArticle ? `, ${model!.basisArticle}` : ''})` : law ? `${law.number} – ${law.title}` : 'Checklist pháp lý';
    const result = { at: new Date().toISOString(), basis, mode: checklist ? 'CHECKLIST' : modelClauses.length ? 'LAW_TEMPLATE' : 'LAW', template: template?.name ?? null, rows, warnings };
    await this.prisma.legalReview.update({ where: { id }, data: { basisLawId: basisLawId ?? null, threeWay: json(result) } });
    return result;
  }

  /** «Bản đã ký» as a file: a Word file's text becomes the signed version and yields the duties; a scan is kept as is. */
  @Post(':id/signed-file')
  @HttpCode(200)
  @Need('legal.review')
  async signedFile(@Param('id', ParseUUIDPipe) id: string, @Body(body(SignedFileDto)) dto: SignedFileDto, @Req() req: AuthedRequest) {
    const r = await this.review(id, req);
    if (r.status !== 'CLEARED') throw new ConflictException('Chỉ lưu bản đã ký sau khi Pháp chế đã duyệt.');
    const f = await this.prisma.storedFile.findFirst({ where: { ...(dto.fileId && { id: dto.fileId }), ownerType: 'legalsigned', ownerId: id, deletedAt: null, latest: true }, orderBy: { createdAt: 'desc' } });
    if (!f) throw new NotFoundException('Không tìm thấy tệp bản đã ký.');
    if (!/\.docx$/i.test(f.name)) return { no: null, obligations: null, note: 'Đã lưu bản scan. Bản PDF hoặc ảnh không đọc được chữ: ghi nghĩa vụ sau ký bằng tay.' };
    const text = docxText(await readBytes(f.storageKey));
    const texts = this.texts(r);
    const next: TextVersion = { no: texts.length + 1, body: text, origin: 'SIGNED', by: req.auth.sub, at: new Date().toISOString() };
    const obligations = obligationsIn(text);
    await this.prisma.legalReview.update({ where: { id }, data: { texts: json([...texts, next]), obligations: json(obligations) } });
    return { no: next.no, obligations: obligations.length, note: null };
  }

  /** Pháp chế's call on one finding: accepted as is, not accepted, or to be edited. */
  @Post(':id/findings/:fid')
  @HttpCode(200)
  @Need('legal.review')
  async decide(@Param('id', ParseUUIDPipe) id: string, @Param('fid') fid: string, @Body(body(DecideDto)) dto: DecideDto, @Req() req: AuthedRequest) {
    const r = await this.review(id, req);
    if (r.status !== 'OPEN') throw new ConflictException('Thẩm định đã kết thúc.');
    const findings = r.findings as unknown as Finding[];
    const f = findings.find((x) => x.id === fid);
    if (!f) throw new NotFoundException('Không tìm thấy mục.');
    f.decision = dto.decision;
    f.note = dto.note ?? '';
    await this.prisma.legalReview.update({ where: { id }, data: { findings: json(findings) } });
    return f;
  }

  @Post(':id/obligations/:oid/done')
  @HttpCode(200)
  @Need('legal.review')
  async done(@Param('id', ParseUUIDPipe) id: string, @Param('oid') oid: string, @Req() req: AuthedRequest) {
    const r = await this.review(id, req);
    const list = r.obligations as unknown as Obligation[];
    const o = list.find((x) => x.id === oid);
    if (!o) throw new NotFoundException('Không tìm thấy nghĩa vụ.');
    o.done = !o.done;
    await this.prisma.legalReview.update({ where: { id }, data: { obligations: json(list) } });
    return o;
  }

  /** «Tải Word»: the version on screen, with the entity's letterhead when the contract belongs to a project. */
  @Get(':id/docx')
  async docx(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest, @Res() res: Response) {
    const r = await this.review(id, req);
    const investor = r.projectCode ? (await this.prisma.project.findUnique({ where: { code: r.projectCode }, select: { investorCode: true } }))?.investorCode : null;
    const head = await letterheadOf(this.prisma, investor);
    sendDocx(res, `${r.code}-${r.subject}`, writeDocx({ head: head ? headLines(head) : undefined, logo: await logoOf(this.prisma, investor), foot: head?.slogan, blocks: textBlocks(r.draft) }));
  }

  private texts(r: LegalReview): TextVersion[] {
    const t = r.texts as unknown as TextVersion[];
    return t.length ? t : r.draft ? [{ no: 1, body: r.draft, origin: 'SENT', by: r.requestedById, at: r.createdAt.toISOString() }] : [];
  }

  private async review(id: string, req: AuthedRequest) {
    const r = await this.prisma.legalReview.findUnique({ where: { id } });
    if (!r || r.kind !== 'CONTRACT') throw new NotFoundException('Không tìm thấy hồ sơ thẩm định.');
    if (r.requestedById !== req.auth.sub && !can(req.auth, 'legal.view')) throw new ForbiddenException('Bạn không xem được hồ sơ này.');
    return r;
  }

  private async entities(codes: (string | null)[]) {
    const list = [...new Set(codes.filter((c): c is string => !!c))];
    const rows = await this.prisma.project.findMany({ where: { code: { in: list } }, select: { code: true, investor: { select: { name: true } } } });
    return new Map(rows.map((p) => [p.code, p.investor?.name ?? '']));
  }
}

function sourceOf(r: { contractId: string | null; templateId: string | null }, fromDraft: boolean): string {
  if (r.contractId) return 'Hợp đồng dự án';
  if (fromDraft) return 'Soạn hợp đồng từ mẫu';
  return r.templateId ? 'Theo mẫu' : 'Đơn vị gửi';
}
