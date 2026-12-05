import type { KpiDirection } from '../generated/prisma/client';
import type { PrismaService } from '../prisma.service';
import { vnDay } from '../positions/positions';

/** Whose work a reading covers: one seat, the seats of a department, or the whole Khối. */
export interface MetricScope {
  seats: string[] | null;
  from: string;
  to: string;
}

export interface Metric {
  label: string;
  unit: string;
  direction: KpiDirection;
  read: (prisma: PrismaService, scope: MetricScope) => Promise<number | null>;
}

const DAY = 86_400_000;
const day = (d: Date | string) => (typeof d === 'string' ? d : vnDay(d));
const inPeriod = (d: Date | string | null | undefined, s: MetricScope) => !!d && day(d) >= s.from && day(d) <= s.to;
const ratio = (hit: number, all: number) => (all ? Math.round((hit / all) * 10_000) / 100 : null);
const mean = (xs: number[]) => (xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 100) / 100 : null);
const daysBetween = (a: Date, b: Date) => Math.max(0, (b.getTime() - a.getTime()) / DAY);

/** Leaf plan lines due in the period, measured against the newest baseline's finish as the progress screens are. */
async function onTime(prisma: PrismaService, s: MetricScope, legalOnly: boolean): Promise<number | null> {
  const tasks = await prisma.scheduleTask.findMany({
    where: { project: { active: true }, children: { none: {} }, ownerPosition: s.seats ? { in: s.seats } : { not: null }, ...(legalOnly ? { track: 'LEGAL' } : {}) },
    select: { id: true, projectCode: true, endsOn: true, actualFinish: true },
  });
  const baselines = new Map<string, Map<string, string>>();
  for (const code of new Set(tasks.map((t) => t.projectCode))) {
    const b = await prisma.planBaseline.findFirst({ where: { projectCode: code }, orderBy: { version: 'desc' }, select: { tasks: true } });
    baselines.set(code, new Map(((b?.tasks ?? []) as { id: string; endsOn?: string | null }[]).filter((t) => t.endsOn).map((t) => [t.id, String(t.endsOn).slice(0, 10)])));
  }
  let due = 0;
  let hit = 0;
  for (const t of tasks) {
    const end = baselines.get(t.projectCode)?.get(t.id) ?? (t.endsOn ? day(t.endsOn) : null);
    if (!end || end < s.from || end > s.to) continue;
    due++;
    if (t.actualFinish && day(t.actualFinish) <= end) hit++;
  }
  return ratio(hit, due);
}

/** Monday to Saturday, the site week, minus company holidays. */
async function siteDays(prisma: PrismaService, from: string, to: string): Promise<string[]> {
  const off = new Set((await prisma.holiday.findMany({ where: { day: { gte: new Date(from), lte: new Date(to) } } })).map((h) => day(h.day)));
  const out: string[] = [];
  for (let t = new Date(`${from}T00:00:00Z`).getTime(); t <= new Date(`${to}T00:00:00Z`).getTime(); t += DAY) {
    const d = new Date(t);
    const iso = d.toISOString().slice(0, 10);
    if (d.getUTCDay() !== 0 && !off.has(iso)) out.push(iso);
  }
  return out;
}

/**
 * Readings the system takes by itself (QC-06 Điều 3: KPI figures come from the ERP, not typed in).
 * Each reads only data the app already keeps; a KPI whose figure lives elsewhere (IRR, sales, tax) is entered by hand.
 */
export const METRICS: Record<string, Metric> = {
  'plan.ontime': { label: 'Việc kế hoạch xong đúng hạn', unit: '%', direction: 'UP', read: (p, s) => onTime(p, s, false) },
  'legal.ontime': { label: 'Mốc pháp lý đúng hạn', unit: '%', direction: 'UP', read: (p, s) => onTime(p, s, true) },
  'sitelog.coverage': {
    label: 'Ngày thi công có nhật ký',
    unit: '%',
    direction: 'UP',
    read: async (p, s) => {
      const today = vnDay(new Date());
      const lots = await p.lot.findMany({ where: { project: { active: true }, startOrderedOn: { not: null, lte: new Date(s.to) } }, select: { projectCode: true, code: true, startOrderedOn: true } });
      let all = 0;
      let hit = 0;
      for (const lot of lots) {
        const from = [s.from, day(lot.startOrderedOn!)].sort().at(-1)!;
        const to = [s.to, today].sort()[0]!;
        if (from > to) continue;
        const days = await siteDays(p, from, to);
        const logged = new Set((await p.siteLog.findMany({ where: { projectCode: lot.projectCode, lotCode: lot.code, on: { gte: new Date(from), lte: new Date(to) } }, select: { on: true } })).map((l) => day(l.on)));
        all += days.length;
        hit += days.filter((d) => logged.has(d)).length;
      }
      return ratio(hit, all);
    },
  },
  'inspection.signed5': {
    label: 'Biên bản nghiệm thu ký trong 5 ngày',
    unit: '%',
    direction: 'UP',
    read: async (p, s) => {
      const rows = await p.inspection.findMany({ where: { status: 'PASSED', checkedAt: { gte: new Date(s.from), lte: new Date(`${s.to}T23:59:59+07:00`) } }, select: { checkedAt: true, signedAt: true } });
      return ratio(rows.filter((r) => r.signedAt && daysBetween(r.checkedAt!, r.signedAt) <= 5).length, rows.length);
    },
  },
  'payment.days': {
    label: 'Ngày xử lý hồ sơ thanh toán',
    unit: 'ngày',
    direction: 'DOWN',
    read: async (p, s) => {
      const rows = await p.paymentClaim.findMany({ where: { approvedAt: { gte: new Date(s.from), lte: new Date(`${s.to}T23:59:59+07:00`) } }, select: { createdAt: true, approvedAt: true } });
      return mean(rows.map((r) => daysBetween(r.createdAt, r.approvedAt!)));
    },
  },
  'spend.days': {
    label: 'Ngày từ đề nghị chi đến lúc chi',
    unit: 'ngày',
    direction: 'DOWN',
    read: async (p, s) => {
      const rows = await p.spendRequest.findMany({ where: { payments: { some: { paidOn: { gte: new Date(s.from), lte: new Date(s.to) } } } }, select: { createdAt: true, payments: { select: { paidOn: true }, orderBy: { paidOn: 'asc' }, take: 1 } } });
      return mean(rows.map((r) => daysBetween(new Date(vnDay(r.createdAt)), r.payments[0]!.paidOn)));
    },
  },
  'approval.days': {
    label: 'Ngày xử lý một bước phê duyệt',
    unit: 'ngày',
    direction: 'DOWN',
    read: async (p, s) => {
      const steps = await p.approvalStep.findMany({
        where: { decidedAt: { gte: new Date(s.from), lte: new Date(`${s.to}T23:59:59+07:00`) }, ...(s.seats ? { positionCode: { in: s.seats } } : {}) },
        select: { order: true, decidedAt: true, request: { select: { createdAt: true, steps: { select: { order: true, decidedAt: true } } } } },
      });
      return mean(steps.map((st) => daysBetween(st.request.steps.find((x) => x.order === st.order - 1)?.decidedAt ?? st.request.createdAt, st.decidedAt!)));
    },
  },
  'variation.rate': {
    label: 'Phát sinh trên giá trị hợp đồng',
    unit: '%',
    direction: 'DOWN',
    read: async (p) => {
      const rows = await p.contract.findMany({ where: { status: 'ACTIVE', project: { active: true } }, select: { value: true, appendixValue: true } });
      const value = rows.reduce((t, r) => t + Number(r.value), 0);
      return value ? Math.round((rows.reduce((t, r) => t + Number(r.appendixValue ?? 0), 0) / value) * 10_000) / 100 : null;
    },
  },
  'report.ontime': {
    label: 'Báo cáo tuần gửi đúng hạn',
    unit: '%',
    direction: 'UP',
    read: async (p, s) => {
      const rows = await p.weeklyReport.findMany({ where: { weekOf: { gte: new Date(s.from), lte: new Date(s.to) } }, select: { weekOf: true, submittedAt: true } });
      // The week's report is due by the end of its Monday after.
      return ratio(rows.filter((r) => r.submittedAt && vnDay(r.submittedAt) <= day(new Date(r.weekOf.getTime() + 7 * DAY))).length, rows.length);
    },
  },
  /** Phụ lục L 5.1: the monthly plan score the head confirmed, averaged over the months of the period. */
  'workplan.score': {
    label: 'Điểm kế hoạch tháng được xác nhận',
    unit: 'điểm',
    direction: 'UP',
    read: async (p, s) => {
      const rows = await p.workPlan.findMany({ where: { state: 'CLOSED', month: { gte: s.from.slice(0, 7), lte: s.to.slice(0, 7) }, ...(s.seats ? { positionCode: { in: s.seats } } : {}) }, select: { score: true } });
      return mean(rows.flatMap((r) => (r.score === null ? [] : [r.score])));
    },
  },
};

export const isMetric = (k: string | null | undefined): k is string => !!k && Object.hasOwn(METRICS, k);
