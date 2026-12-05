import { Controller, Get, Inject, Req, UseGuards } from '@nestjs/common';
import { can } from '@home/auth';
import { AccessTokenGuard, type AuthedRequest } from '../auth/auth.guard';
import { vnDay } from '../positions/positions';
import { DIGITAL_STAFF } from '../catalog/digital-staff';
import { PrismaService } from '../prisma.service';
import { kpiTodos } from '../ops/kpi-work';

/** `reason`: the action asks for a text first, sent as `note`; a string names that text. */
export interface WorkAction { label: string; path: string; body?: object; primary?: boolean; reason?: boolean | string }
export interface WorkItem { kind: 'claim' | 'sitelog' | 'report' | 'rfi' | 'staff' | 'kpi'; id: string; project: string; group: string; title: string; detail: string; amount: string | null; createdAt: Date; link: string; actions: WorkAction[] }

/**
 * The project's own sign-offs that do not go through the approval matrix (quantities, payment value,
 * site logs, weekly reports), listed beside the matrix requests so «Chờ tôi duyệt» is the one place to look.
 */
@Controller('my-work')
export class MyWorkController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get()
  @UseGuards(AccessTokenGuard)
  async list(@Req() req: AuthedRequest): Promise<WorkItem[]> {
    const me = req.auth.sub;
    const out: WorkItem[] = [];
    const sign = can(req.auth, 'pm.site.sign');
    const pay = can(req.auth, 'pm.payments');
    const [claims, logs, reports, rfis] = await Promise.all([
      sign || pay ? this.prisma.paymentClaim.findMany({
        where: { contract: { project: { active: true } }, OR: [...(sign ? [{ status: 'SUBMITTED' as const, createdById: { not: me } }] : []), ...(pay ? [{ status: 'CONFIRMED' as const, confirmedById: { not: me } }] : [])] },
        include: { contract: { select: { projectCode: true, lotCode: true, number: true, name: true, contractor: true } } },
        orderBy: { createdAt: 'asc' },
      }) : [],
      sign ? this.prisma.siteLog.findMany({ where: { status: 'SUBMITTED', reportedById: { not: me }, project: { active: true } }, orderBy: { on: 'asc' }, take: 200 }) : [],
      can(req.auth, 'pm.report.approve') ? this.prisma.weeklyReport.findMany({ where: { status: 'SUBMITTED', submittedById: { not: me }, project: { active: true } }, orderBy: { weekOf: 'asc' } }) : [],
      can(req.auth, 'pm.design') ? this.prisma.rfi.findMany({ where: { status: { in: ['OPEN', 'ANSWERED'] }, project: { active: true } }, orderBy: { dueOn: 'asc' } }) : [],
    ]);
    for (const c of claims) {
      const confirm = c.status === 'SUBMITTED';
      out.push({
        kind: 'claim', id: c.id, project: c.contract.projectCode, group: 'Thanh toán hợp đồng',
        title: `Thanh toán đợt ${c.number} · ${c.contract.lotCode ?? c.contract.number ?? c.contract.name}`,
        detail: `${confirm ? 'Xác nhận khối lượng' : 'Duyệt giá trị'} · ${c.contract.contractor}`,
        amount: c.requested.toFixed(0), createdAt: c.updatedAt,
        link: `/thanh-toan?project=${c.contract.projectCode}&contract=${c.contractId}&claim=${c.id}`,
        actions: [
          { label: 'Trả lại', path: `/payments/claims/${c.id}/reject`, reason: true },
          confirm ? { label: 'Xác nhận', path: `/payments/claims/${c.id}/confirm`, primary: true } : { label: 'Duyệt', path: `/payments/claims/${c.id}/approve`, primary: true },
        ],
      });
    }
    for (const l of logs) {
      out.push({
        kind: 'sitelog', id: l.id, project: l.projectCode, group: 'Nhật ký công trường',
        title: `Nhật ký ${l.lotCode} ngày ${vnDay(l.on).split('-').reverse().join('/')}`,
        detail: `${l.activity}${l.quantity ? ` · ${Number(l.quantity).toLocaleString('vi-VN')} ${l.unit}` : ''}`,
        amount: null, createdAt: l.createdAt,
        link: `/nhat-ky-cong-truong?project=${l.projectCode}&on=${vnDay(l.on)}&log=${l.id}`,
        actions: [{ label: 'Xác nhận', path: `/site-logs/${l.id}/confirm`, body: {}, primary: true }],
      });
    }
    for (const r of reports) {
      const week = vnDay(r.weekOf);
      out.push({
        kind: 'report', id: r.id, project: r.projectCode, group: 'Báo cáo tuần',
        title: `Báo cáo tiến độ tuần ${week.split('-').reverse().join('/')}`, detail: `Dự án ${r.projectCode}`,
        amount: null, createdAt: r.submittedAt ?? r.weekOf,
        link: `/bao-cao-tuan/${r.projectCode}/${week}`,
        actions: [{ label: 'Trả lại', path: `/weekly-reports/${r.projectCode}/${week}/return`, reason: true }, { label: 'Duyệt', path: `/weekly-reports/${r.projectCode}/${week}/approve`, body: {}, primary: true }],
      });
    }
    for (const r of rfis) {
      const open = r.status === 'OPEN';
      out.push({
        kind: 'rfi', id: r.id, project: r.projectCode, group: 'Yêu cầu làm rõ kỹ thuật',
        title: `Yêu cầu làm rõ số ${r.number}${r.lotCode ? ` · ${r.lotCode}` : ''}`,
        detail: `${open ? `Trả lời trước ${vnDay(r.dueOn).split('-').reverse().join('/')}` : 'Đóng hoặc hỏi lại'} · ${r.question.slice(0, 120)}`,
        amount: null, createdAt: r.updatedAt,
        link: `/yeu-cau-lam-ro?project=${r.projectCode}&rfi=${r.id}`,
        actions: open
          ? [{ label: 'Trả lời', path: `/rfis/${r.id}/answer`, reason: 'Nội dung trả lời', primary: true }]
          : [{ label: 'Hỏi lại', path: `/rfis/${r.id}/reopen`, reason: 'Cần làm rõ thêm' }, { label: 'Đóng', path: `/rfis/${r.id}/close`, body: {}, primary: true }],
      });
    }
    // Drafts of the digital staff this person's seat answers for (Phụ lục I: the owner accepts or sends back).
    const owned = DIGITAL_STAFF.filter((s) => req.auth.positions.includes(s.owner));
    if (owned.length) {
      const works = await this.prisma.digitalStaffWork.findMany({ where: { staffCode: { in: owned.map((s) => s.code) }, status: 'NEW' }, omit: { body: true }, orderBy: { createdAt: 'asc' }, take: 100 });
      for (const w of works) {
        out.push({
          kind: 'staff', id: w.id, project: w.projectCode ?? '', group: 'Nhân sự số',
          title: `${owned.find((s) => s.code === w.staffCode)!.name}: ${w.title}`,
          detail: `${w.flagged} mục cần xem · AI lập`,
          amount: null, createdAt: w.createdAt,
          link: `/nhan-su-so?work=${w.id}`,
          actions: [{ label: 'Trả lại', path: `/digital-staff-work/${w.id}/return`, reason: 'Lý do trả lại' }, { label: 'Duyệt', path: `/digital-staff-work/${w.id}/accept`, body: {}, primary: true }],
        });
      }
    }
    // KPI turns open the screen where they are done: figures and grades are typed there, not approved here.
    const kpi = await kpiTodos(this.prisma);
    const quarterOf = new Map((await this.prisma.kpiCycle.findMany({ where: { code: { in: [...new Set(kpi.map((t) => t.cycle))] } }, select: { code: true, endsOn: true } })).map((c) => [c.code, c.endsOn]));
    for (const t of kpi.filter((x) => (x.seat ? req.auth.positions.includes(x.seat) : can(req.auth, x.perm!)))) {
      out.push({ kind: 'kpi', id: t.key, project: '', group: 'Đánh giá KPI', title: t.title, detail: t.detail, amount: null, createdAt: quarterOf.get(t.cycle) ?? new Date(), link: t.link, actions: [] });
    }
    return out;
  }
}
