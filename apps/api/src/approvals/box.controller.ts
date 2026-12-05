import { Controller, Get, Inject, Query, Req, UseGuards } from '@nestjs/common';
import { can } from '@home/auth';
import { AccessTokenGuard, type AuthedRequest } from '../auth/auth.guard';
import { AuthService } from '../auth/auth.service';
import { vnDay } from '../positions/positions';
import { PrismaService } from '../prisma.service';
import { ApprovalsService, waitingOnSeats } from './approvals.service';
import { approvalDue } from './due';

export const BOX_TABS = ['giao-toi', 'cho-kiem-tra', 'cho-duyet', 'tra-lai', 'canh-bao', 'de-xuat-ai', 'da-gui'] as const;
export type BoxTab = (typeof BOX_TABS)[number];
export interface BoxRow { id: string; title: string; kind: string; project: string | null; state: string; sender: string | null; sentAt: string | null; due: string | null; value: string | null; link: string }

const OPEN_ALERT = ['NEW', 'ACKNOWLEDGED', 'WORKING'] as const;
const LIMIT = 300;

/**
 * MN-02 «Hộp duyệt tập trung» as their «Hộp việc của tôi»: one person's work by state, gathered from the approval
 * matrix, the plan, alerts and the AI intake. Read only: each row opens the screen where it is acted on.
 */
@Controller('my-box')
@UseGuards(AccessTokenGuard)
export class MyBoxController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(ApprovalsService) private readonly approvals: ApprovalsService,
  ) {}

  @Get()
  async box(@Query('tab') tab: string | undefined, @Req() req: AuthedRequest) {
    const me = req.auth.sub;
    const seats = await this.auth.positionsOf(me);
    const today = vnDay(new Date());
    const lent = await this.approvals.standInsOf(seats);
    const pendingAt = (check: boolean) => ({ status: 'PENDING' as const, createdById: { not: me }, ...waitingOnSeats(seats, check, lent) });
    const intake = can(req.auth, 'pm.intake');
    const where = {
      'giao-toi': { ownerPosition: { in: seats }, actualFinish: null, children: { none: {} }, project: { active: true } },
      'cho-kiem-tra': pendingAt(true),
      'cho-duyet': pendingAt(false),
      'tra-lai': { createdById: me, status: 'REJECTED' as const },
      'da-gui': { createdById: me, status: 'PENDING' as const },
      'canh-bao': { assigneeId: me, status: { in: [...OPEN_ALERT] } },
    };
    const counts: Record<BoxTab, number> = {
      'giao-toi': await this.prisma.scheduleTask.count({ where: where['giao-toi'] }),
      'cho-kiem-tra': await this.prisma.approvalRequest.count({ where: where['cho-kiem-tra'] }),
      'cho-duyet': await this.prisma.approvalRequest.count({ where: where['cho-duyet'] }),
      'tra-lai': await this.prisma.approvalRequest.count({ where: where['tra-lai'] }),
      'canh-bao': await this.prisma.alert.count({ where: where['canh-bao'] }),
      'de-xuat-ai': intake ? await this.prisma.intakeItem.count({ where: { status: 'WAITING' } }) : 0,
      'da-gui': await this.prisma.approvalRequest.count({ where: where['da-gui'] }),
    };
    const current: BoxTab = BOX_TABS.includes(tab as BoxTab) ? (tab as BoxTab) : 'giao-toi';
    const items = await this.rows(current, where, intake);
    // Rows carry the project code; the list and its «Dự án» filter show the name people use.
    const names = new Map((await this.prisma.project.findMany({ where: { code: { in: [...new Set(items.map((i) => i.project).filter((c): c is string => !!c))] } }, select: { code: true, name: true, displayName: true } })).map((p) => [p.code, p.displayName || p.name]));
    return { today, counts, tab: current, items: items.map((i) => ({ ...i, project: i.project ? names.get(i.project) ?? i.project : null })) };
  }

  private async rows(tab: BoxTab, where: Record<string, object>, intake: boolean): Promise<BoxRow[]> {
    if (tab === 'giao-toi') {
      const tasks = await this.prisma.scheduleTask.findMany({ where: where[tab]!, orderBy: [{ endsOn: { sort: 'asc', nulls: 'last' } }], take: LIMIT, select: { id: true, name: true, track: true, projectCode: true, startsOn: true, endsOn: true, progress: true } });
      return tasks.map((t) => ({ id: t.id, title: t.name, kind: 'Việc theo kế hoạch', project: t.projectCode, state: `Đang làm ${t.progress}%`, sender: null, sentAt: t.startsOn ? vnDay(t.startsOn) : null, due: t.endsOn ? vnDay(t.endsOn) : null, value: null, link: `/ke-hoach?project=${t.projectCode}&task=${t.id}` }));
    }
    if (tab === 'canh-bao') {
      const alerts = await this.prisma.alert.findMany({ where: where[tab]!, orderBy: { raisedAt: 'desc' }, take: LIMIT, select: { id: true, content: true, level: true, projectCode: true, raisedAt: true, dueOn: true, status: true } });
      return alerts.map((a) => ({ id: a.id, title: a.content, kind: 'Cảnh báo', project: a.projectCode, state: a.level === 'RED' ? 'Đỏ' : a.level === 'YELLOW' ? 'Vàng' : 'Thông tin', sender: null, sentAt: vnDay(a.raisedAt), due: a.dueOn ? vnDay(a.dueOn) : null, value: null, link: `/canh-bao-du-an?project=${a.projectCode}&id=${a.id}` }));
    }
    if (tab === 'de-xuat-ai') {
      if (!intake) return [];
      const items = await this.prisma.intakeItem.findMany({ where: { status: 'WAITING' }, orderBy: { createdAt: 'asc' }, take: LIMIT, select: { id: true, projectCode: true, docType: true, confidence: true, result: true, createdAt: true } });
      return items.map((i) => ({ id: i.id, title: (i.result as { title?: string }).title || 'Tài liệu chờ xác nhận', kind: i.docType ?? 'Đề xuất AI', project: i.projectCode, state: i.confidence === null ? 'Chờ xem xét' : `Tin cậy ${Math.round(i.confidence * 100)}%`, sender: 'Trợ lý AI', sentAt: vnDay(i.createdAt), due: null, value: null, link: `/ai/hang-cho?id=${i.id}` }));
    }
    const reqs = await this.prisma.approvalRequest.findMany({
      where: where[tab]!, orderBy: { createdAt: 'desc' }, take: LIMIT,
      select: { id: true, title: true, ruleCode: true, projectCode: true, status: true, amount: true, createdAt: true, payload: true, rule: { select: { name: true } }, createdBy: { select: { fullName: true } }, steps: { where: { status: 'PENDING' }, orderBy: { order: 'asc' }, take: 1, select: { label: true } } },
    });
    const STATE = { PENDING: 'Chờ duyệt', APPROVED: 'Đã duyệt', REJECTED: 'Bị trả lại', CANCELLED: 'Đã rút' } as const;
    return reqs.map((r) => ({
      id: r.id, title: r.title, kind: r.rule.name, project: r.projectCode, state: r.steps[0] ? `${STATE[r.status]} · ${r.steps[0].label}` : STATE[r.status],
      sender: r.createdBy.fullName, sentAt: vnDay(r.createdAt), due: r.status === 'PENDING' ? approvalDue(r.ruleCode, r.createdAt, r.payload) : null, value: r.amount.toFixed(0), link: `/phe-duyet/${r.id}`,
    }));
  }
}
