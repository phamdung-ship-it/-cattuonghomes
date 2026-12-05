import { Body, ConflictException, Controller, Get, HttpCode, Inject, NotFoundException, Param, ParseUUIDPipe, Post, Res, UseGuards } from '@nestjs/common';
import { body } from '@home/server-kit';
import type { Response } from 'express';
import { Need } from '../access/need';
import { AccessTokenGuard } from '../auth/auth.guard';
import { sendDocx, textBlocks, writeDocx, type DocxBlock } from '../common/docx';
import { DocumentReader } from '../intake/reader';
import { headLines, letterheadOf, logoOf } from '../legal/letterheads.controller';
import { PrismaService } from '../prisma.service';
import { day } from '../schedule/schedule.service';
import { planFacts, planNames, type PlanFields } from './check-plan';
import { CheckDto } from './checks.controller';
import { CONCLUDE_DAYS, FEEDBACK_DAYS, NOTICE_DAYS } from './common';

const SECTIONS = [
  { key: 'purpose', head: 'I. MỤC ĐÍCH, YÊU CẦU', ask: 'Purpose and requirements of the check.' },
  { key: 'content', head: 'II. NỘI DUNG KIỂM TRA', ask: 'What will be checked, one line per subject, drawn from the scope, the focus risks and the data period.' },
  { key: 'method', head: 'III. PHƯƠNG PHÁP, HÌNH THỨC KIỂM TRA', ask: 'Form (on site / remote, planned / ad hoc) and method: documents reviewed, sampling, interviews, reconciliation.' },
  { key: 'schedule', head: 'IV. THỜI GIAN VÀ TIẾN ĐỘ', ask: 'Timeline: notice, fieldwork dates, draft conclusion and unit feedback, official conclusion, following the process rules given.' },
  { key: 'team', head: 'V. THÀNH PHẦN ĐOÀN KIỂM TRA', ask: 'Team leader and members by name, with a short split of duties.' },
  { key: 'unit', head: 'VI. TRÁCH NHIỆM CỦA ĐƠN VỊ ĐƯỢC KIỂM TRA', ask: 'Duties of the unit checked and of the related units, and the documents they prepare.' },
];

/**
 * Customer log L30: the plan of one check written out — drafted by the AI from what IC-01 declared, edited on screen,
 * printed in the brand letter form.
 */
@Controller('control/checks')
@UseGuards(AccessTokenGuard)
export class ControlCheckPlanController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(DocumentReader) private readonly reader: DocumentReader,
  ) {}

  /** Drafts the plan text from the form as it stands; nothing is saved. */
  @Post('ai-plan')
  @HttpCode(200)
  @Need('ic.work')
  async draft(@Body(body(CheckDto)) dto: CheckDto) {
    if (!this.reader.configured()) throw new ConflictException('Chưa cấu hình dịch vụ AI.');
    const facts = planFacts(dto, await planNames(this.prisma, dto));
    const answer = await this.reader.brief({
      job: 'Draft the inspection plan (kế hoạch kiểm tra) of the Khối\'s internal control for one check, section by section, so the inspector can edit it before issuing.',
      facts: [
        ...facts.map(([k, v]) => `${k}: ${v}`),
        ...(dto.basis ? [`Căn cứ: ${dto.basis}`] : []),
        `Quy trình QT-KS-01: thông báo kiểm tra trước ngày bắt đầu ít nhất ${NOTICE_DAYS} ngày (trừ kiểm tra đột xuất); đơn vị phản hồi dự thảo kết luận trong ${FEEDBACK_DAYS} ngày; kết luận chính thức trong ${CONCLUDE_DAYS} ngày sau khi kết thúc kiểm tra.`,
      ].join('\n'),
      sections: SECTIONS.map((s) => ({ key: s.key, ask: s.ask })),
    });
    return { text: SECTIONS.map((s) => `**${s.head}**\n${(answer[s.key] ?? '').trim()}`).join('\n\n') };
  }

  /** «Tải Word»: the issuing entity's letterhead (the project's investor, else the first letterhead), no national motto, as office letters. */
  @Get(':id/docx')
  @Need('ic.view')
  async docx(@Param('id', ParseUUIDPipe) id: string, @Res() res: Response) {
    const c = await this.prisma.controlCheck.findUnique({ where: { id } });
    if (!c) throw new NotFoundException('Không tìm thấy cuộc kiểm tra.');
    const f: PlanFields = { ...c, startOn: day(c.startOn), endOn: day(c.endOn), dataFrom: day(c.dataFrom), dataTo: day(c.dataTo) };
    const names = await planNames(this.prisma, c);
    const investor = c.projectCode ? (await this.prisma.project.findUnique({ where: { code: c.projectCode }, select: { investorCode: true } }))?.investorCode : null;
    const entityCode = investor ?? (await this.prisma.entityLetterhead.findFirst({ orderBy: { entityCode: 'asc' }, select: { entityCode: true } }))?.entityCode;
    const head = await letterheadOf(this.prisma, entityCode);
    const blocks: DocxBlock[] = [
      { kind: 'p', text: 'KẾ HOẠCH KIỂM TRA', bold: true, align: 'center', size: 15, after: 0 },
      { kind: 'p', text: `Số: ……/KH${head?.docCode ? `-${head.docCode}` : ''}`, align: 'center', after: 0 },
      { kind: 'p', text: `Về việc: ${c.title}`, align: 'center', bold: true },
      ...c.basis.split('\n').filter((l) => l.trim()).map((l) => ({ kind: 'p' as const, text: l.trim(), italic: true })),
      ...(c.planText.trim() ? textBlocks(c.planText) : [{ kind: 'table' as const, widths: [1, 2.4], rows: planFacts(f, names).filter(([k]) => k !== 'Tên cuộc kiểm tra') }]),
      { kind: 'table', borders: false, widths: [1, 1.2], rows: [[`*Nơi nhận:*\n- Đơn vị được kiểm tra;\n- Thành viên đoàn kiểm tra;\n- Lưu: KSNB.`, `**TRƯỞNG ĐOÀN KIỂM TRA**\n\n\n\n${names.leader ? `**${names.leader}**` : ''}`]] },
    ];
    sendDocx(res, `Ke hoach ${c.code}`, writeDocx({ head: head ? headLines(head) : undefined, logo: await logoOf(this.prisma, entityCode), foot: head?.slogan, blocks }));
  }
}
