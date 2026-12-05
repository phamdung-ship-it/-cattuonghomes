import { Controller, Get, Inject, Query, Req } from '@nestjs/common';
import { can } from '@home/auth';
import { Need } from '../access/need';
import type { AuthedRequest } from '../auth/auth.guard';
import type { ListQuery } from '../common/list';
import { PrismaService } from '../prisma.service';
import { SELECTION_METHODS } from './catalog';

/** The steps of a selection the system can carry, in order; G8 counts how many each package went through here. */
export const STEPS = [
  { code: 'PLAN', label: 'Kế hoạch lựa chọn nhà thầu', kind: 'Hồ sơ' },
  { code: 'RFP', label: 'Lập hồ sơ yêu cầu', kind: 'Soạn thảo' },
  { code: 'ISSUE', label: 'Phát hành, mời thầu', kind: 'Gửi' },
  { code: 'BIDS', label: 'Ghi nhận HSĐX', kind: 'Nhập liệu' },
  { code: 'CHECK', label: 'Kiểm tra theo tiêu chí', kind: 'Đánh giá' },
  { code: 'RESULT', label: 'Trình kết quả lựa chọn', kind: 'Hồ sơ' },
  { code: 'SIGN', label: 'Ký quyết định kết quả', kind: 'Ký' },
] as const;

/** MN-54 «HSYC, HSĐX» (SCR-T4-02) list of packages in selection, and SCR-T4-07 «Đo mức tự động hóa». */
@Controller('procurement')
export class SelectionController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get('selecting')
  @Need('pm.contracts.view')
  async selecting(@Query() q: ListQuery, @Req() req: AuthedRequest) {
    const rows = await this.packages(q.project ?? '');
    const needle = q.q?.trim().toLowerCase();
    const methods = q.method?.split(',');
    const matched = rows.filter((r) => (!needle || `${r.code} ${r.name}`.toLowerCase().includes(needle)) && (!methods || methods.includes(r.methodCode ?? '')));
    // «Nhận HSĐX»: issued and waiting for proposals, the step the customer's card counts.
    const receiving = (r: (typeof rows)[number]) => r.done.includes('ISSUE') && !r.done.includes('BIDS');
    const shown = q.stage === 'BIDS' ? matched.filter(receiving) : matched;
    const page = Math.max(0, Number(q.page) || 0), size = Math.min(100, Math.max(1, Number(q.size) || 20));
    // Bid counts are withheld from the seats that may not see the selection's figures (PLDA, KTDA in the customer's app).
    const seesBids = can(req.auth, 'pm.contracts');
    return {
      total: shown.length, items: shown.slice(page * size, page * size + size).map((r) => ({ ...r, bids: seesBids ? r.bids : null })),
      cards: { all: matched.length, receiving: matched.filter(receiving).length },
      methods: [...new Set(rows.map((r) => r.methodCode).filter((x): x is string => !!x))].map((value) => ({ value, label: SELECTION_METHODS[value] ?? value })),
    };
  }

  @Get('automation')
  @Need('pm.contracts.view')
  async automation(@Query('project') project: string) {
    const rows = await this.packages(project ?? '');
    const done = (r: (typeof rows)[number]) => STEPS.filter((s) => r.done.includes(s.code)).length;
    // Counted from the records only: a step counts when its record was made in the system, never from a figure typed in.
    const steps = STEPS.map((s) => ({ ...s, packages: rows.filter((r) => r.done.includes(s.code)).length, of: rows.length }));
    const conclusions = await this.prisma.bidCheck.findMany({ where: { bid: { package: { projectCode: project ?? '' } }, proposal: { not: null }, conclusion: { not: null } }, select: { proposal: true, conclusion: true } });
    return {
      m: rows.length * STEPS.length, t: rows.reduce((n, r) => n + done(r), 0),
      agreement: conclusions.length ? Math.round((conclusions.filter((c) => c.proposal === c.conclusion).length * 1000) / conclusions.length) / 10 : null,
      steps, packages: rows.map((r) => ({ code: r.code, name: r.name, done: done(r), of: STEPS.length })),
    };
  }

  private async packages(project: string) {
    const pkgs = await this.prisma.procPackage.findMany({
      where: { projectCode: project, status: { in: ['SELECTING', 'AWARDED'] } },
      include: { planLines: { include: { plan: { select: { status: true } } } }, rfps: { select: { status: true, deadline: true } }, bids: { select: { id: true, checks: { select: { conclusion: true } } } }, results: { select: { status: true, signedRef: true } } },
      orderBy: { code: 'asc' },
    });
    return pkgs.map((p) => {
      const rfp = p.rfps[0], result = p.results[0];
      const done = [
        ...(p.planLines.some((l) => l.plan.status === 'APPROVED') ? ['PLAN'] : []), ...(rfp ? ['RFP'] : []), ...(rfp?.status === 'ISSUED' ? ['ISSUE'] : []), ...(p.bids.length ? ['BIDS'] : []),
        ...(p.bids.some((b) => b.checks.some((c) => c.conclusion)) ? ['CHECK'] : []), ...(result ? ['RESULT'] : []), ...(result?.signedRef ? ['SIGN'] : []),
      ];
      const next = STEPS.find((s) => !done.includes(s.code));
      return {
        id: p.id, code: p.code, name: p.name, methodCode: p.selectionMethod, method: p.selectionMethod ? SELECTION_METHODS[p.selectionMethod] ?? p.selectionMethod : null, step: next?.label ?? 'Đã xong', done,
        nextDeadline: rfp?.status === 'ISSUED' && rfp.deadline && rfp.deadline > new Date() ? rfp.deadline : null, bids: p.bids.length, result: result?.status ?? null,
        flags: [...(rfp?.status === 'ISSUED' && rfp.deadline && rfp.deadline < new Date() && !p.bids.length ? ['Quá hạn, chưa có HSĐX'] : [])],
      };
    });
  }
}
