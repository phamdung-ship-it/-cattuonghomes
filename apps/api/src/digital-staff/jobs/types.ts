import type { PrismaService } from '../../prisma.service';

export interface JobCtx {
  prisma: PrismaService;
  /** Today in Vietnam, YYYY-MM-DD. */
  today: string;
  now: Date;
}

/** One thing the staff found: a line of the draft, with the record it is about. */
export interface Finding { text: string; href?: string; project?: string | null }

export interface Gathered {
  /** How many records the job looked at, so «nothing found» reads as checked, not skipped. */
  checked: number;
  findings: Finding[];
  /** Extra figures the writer may use (totals, counts by group), as plain text. */
  facts?: string;
  project?: string | null;
}

/**
 * One duty of a digital staff from its Phụ lục I job description. `gather` reads the records with plain queries; when
 * `write` is set and something was found, the model turns the findings into the draft that duty asks for (a report,
 * a reminder letter); otherwise the list of findings is the draft.
 */
export interface StaffJob {
  staff: string;
  key: string;
  /** Vietnamese title of the draft, e.g. «Hồ sơ thanh toán còn thiếu». */
  name: string;
  /** Hour of the day (Vietnam) the scheduled run starts. */
  hour: number;
  /** 1 = Monday … 7 = Sunday for a weekly duty; absent for a daily one. */
  weekday?: number;
  gather(ctx: JobCtx): Promise<Gathered>;
  write?: string;
}

export const vnd = (n: bigint | number | string | { toString(): string }) => `${Number(n.toString()).toLocaleString('vi-VN')} đ`;
export const dmy = (d: Date | string | null | undefined) => (d ? (typeof d === 'string' ? d : d.toISOString()).slice(0, 10).split('-').reverse().join('/') : '');
export const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
