import { randomBytes } from 'node:crypto';
import { Inject, Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { noteAiCall } from '../assistant/usage';
import { DIGITAL_STAFF, type DigitalStaff } from '../catalog/digital-staff';
import { aiBase, aiKey } from '../intake/ai-key';
import { MODELS } from '../intake/reader';
import { NotificationsService } from '../notifications/notifications.service';
import { vnDay } from '../positions/positions';
import { PrismaService } from '../prisma.service';
import { maskPersonal } from '../assistant/usage';
import { STAFF_JOBS } from './jobs';
import type { Gathered, StaffJob } from './jobs/types';
import { staffActive } from './state';

/** Findings sent to the model at most: a longer list is shown as is, the draft covers the first ones. */
const MAX_FINDINGS = 60;
const TICK_MS = 10 * 60_000;

const vnHour = (d: Date) => Number(new Date(d.getTime() + 7 * 3_600_000).toISOString().slice(11, 13));
const vnWeekday = (d: Date) => ((new Date(d.getTime() + 7 * 3_600_000).getUTCDay() + 6) % 7) + 1;

/** The run key of a scheduled duty: the day, or for a weekly one the Monday of its week. */
export function periodOf(job: Pick<StaffJob, 'weekday'>, now: Date) {
  const day = vnDay(now);
  if (!job.weekday) return day;
  return new Date(Date.parse(`${day}T00:00:00Z`) - (vnWeekday(now) - 1) * 86_400_000).toISOString().slice(0, 10);
}

export const due = (job: Pick<StaffJob, 'hour' | 'weekday'>, now: Date) => vnHour(now) >= job.hour && (!job.weekday || vnWeekday(now) >= job.weekday);

export function listBody(g: Gathered, name: string) {
  if (!g.findings.length) return `Đã kiểm ${g.checked} bản ghi, không có gì cần xử lý.`;
  const lines = g.findings.map((f) => `- ${f.href ? `[${f.text}](${f.href})` : f.text}`);
  return [`**${name}**: ${g.findings.length} mục, trên ${g.checked} bản ghi đã kiểm.`, '', ...lines, ...(g.facts ? ['', g.facts] : [])].join('\n');
}

/**
 * Runs each digital staff's duties on schedule and on demand (QC-14: a paused staff does nothing). The draft goes to
 * the owner seat to accept or send back; a run that finds nothing is kept, so the owner sees it was done.
 */
@Injectable()
export class StaffWorker implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('DigitalStaff');
  private timer?: NodeJS.Timeout;
  private running = false;
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService, @Inject(NotificationsService) private readonly notifications: NotificationsService) {}

  onModuleInit() {
    if (process.env.NODE_ENV === 'test') return;
    this.timer = setInterval(() => void this.tick().catch((e: Error) => this.log.warn(`tick: ${e.message}`)), TICK_MS);
    this.timer.unref();
  }

  onModuleDestroy() {
    clearInterval(this.timer);
  }

  /** Every due duty not yet run for its period; the unique key keeps two pods from doing the same run twice. */
  async tick(now = new Date()) {
    if (this.running) return;
    this.running = true;
    try {
      for (const job of STAFF_JOBS) {
        if (!due(job, now) || !(await staffActive(this.prisma, job.staff))) continue;
        const period = periodOf(job, now);
        if (await this.prisma.digitalStaffWork.count({ where: { staffCode: job.staff, job: job.key, period } })) continue;
        await this.run(job, period, 'SCHEDULE', null, now).catch((e: Error) => this.log.warn(`${job.staff}/${job.key}: ${e.message}`));
      }
    } finally {
      this.running = false;
    }
  }

  /** «Chạy ngay»: every duty of one staff, now, whatever the hour. */
  async runNow(staffCode: string, userId: string) {
    const jobs = STAFF_JOBS.filter((j) => j.staff === staffCode);
    const stamp = `manual-${new Date().toISOString()}`;
    const out = [];
    for (const job of jobs) out.push(await this.run(job, stamp, 'MANUAL', userId, new Date()));
    return out;
  }

  private async run(job: StaffJob, period: string, trigger: 'SCHEDULE' | 'MANUAL', userId: string | null, now: Date) {
    const staff = DIGITAL_STAFF.find((s) => s.code === job.staff)!;
    const g = await job.gather({ prisma: this.prisma, today: vnDay(now), now });
    let body = listBody(g, job.name);
    let model = '';
    let usage = { input: 0, output: 0 };
    if (job.write && g.findings.length && aiKey()) {
      const drafted = await this.draft(staff, job, g).catch((e: Error) => { this.log.warn(`draft ${job.key}: ${e.message}`); return null; });
      if (drafted) ({ body, model, usage } = { body: `${drafted.text}\n\n---\n${listBody(g, 'Dữ liệu đã kiểm')}`, model: drafted.model, usage: drafted.usage });
    }
    const links = g.findings.filter((f) => f.href).slice(0, MAX_FINDINGS).map((f) => ({ label: f.text.slice(0, 120), href: f.href! }));
    const code = `NSS-${vnDay(now).replace(/-/g, '')}-${randomBytes(3).toString('hex').toUpperCase()}`;
    const work = await this.prisma.digitalStaffWork.create({
      data: {
        code, staffCode: job.staff, job: job.key, period, title: job.name, body, links, checked: g.checked, flagged: g.findings.length,
        projectCode: g.project ?? null, status: g.findings.length ? 'NEW' : 'NOTHING', trigger, triggeredBy: userId, model, inputTokens: usage.input, outputTokens: usage.output,
      },
    });
    if (g.findings.length) {
      await this.notifications.notify(await this.notifications.holdersOf(staff.owner), { title: `${staff.name}: ${job.name} (${g.findings.length})`, body: 'Bản nháp do nhân sự số lập, chờ bạn xem.', link: `/nhan-su-so?work=${work.id}` });
    }
    return work;
  }

  /** The model writes the draft the duty asks for from the findings only; personal numbers stay masked. */
  private async draft(staff: DigitalStaff, job: StaffJob, g: Gathered) {
    const model = process.env.STAFF_MODEL || MODELS.light();
    const started = Date.now();
    const instructions = [
      `You are ${staff.code} «${staff.name}», a digital staff of Khối Home (Cát Tường Group). Role: ${staff.role} Never: ${staff.limits}`,
      `Duty now: ${job.name}. ${job.write}`,
      'Write in Vietnamese only (no English words), plain and short, as markdown. Use only the findings below; do not invent names, numbers or rules, and leave out anything with no finding instead of saying data is missing. Keep the record links as markdown links. Your draft is checked by a person before anything is sent.',
    ].join('\n');
    const input = maskPersonal([g.facts ?? '', ...g.findings.slice(0, MAX_FINDINGS).map((f, i) => `${i + 1}. ${f.text}${f.href ? ` (${f.href})` : ''}`)].join('\n'));
    const res = await fetch(`${aiBase()}/v1/responses`, {
      method: 'POST', signal: AbortSignal.timeout(120_000),
      headers: { 'content-type': 'application/json', authorization: `Bearer ${aiKey()}` },
      body: JSON.stringify({ model, instructions, input }),
    });
    if (!res.ok) {
      noteAiCall({ task: 'STAFF', model, status: 'ERROR', durationMs: Date.now() - started, error: `HTTP ${res.status}` });
      throw new Error(`HTTP ${res.status}`);
    }
    const json = (await res.json()) as { output?: { type: string; content?: { type: string; text?: string }[] }[]; usage?: { input_tokens?: number; output_tokens?: number } };
    const text = (json.output ?? []).filter((o) => o.type === 'message').flatMap((o) => o.content ?? []).filter((c) => c.type === 'output_text').map((c) => c.text ?? '').join('').trim();
    const usage = { input: json.usage?.input_tokens ?? 0, output: json.usage?.output_tokens ?? 0 };
    noteAiCall({ task: 'STAFF', model, status: 'OK', durationMs: Date.now() - started, inputTokens: usage.input, outputTokens: usage.output, question: job.name, answer: text.slice(0, 2000) });
    return text ? { text, model, usage } : null;
  }
}
