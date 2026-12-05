/** A project's working days: the weekdays the site works, minus the company's holidays. Dates are «yyyy-mm-dd». */
export class WorkCalendar {
  private readonly week: Set<number>;
  private readonly off: Set<number>;

  constructor(workWeek: readonly number[], holidays: ReadonlySet<string> = new Set()) {
    // A calendar with no working day would loop forever; fall back to every day.
    this.week = new Set(workWeek.length ? workWeek : [1, 2, 3, 4, 5, 6, 7]);
    this.off = new Set([...holidays].map((h) => Date.parse(`${h}T00:00:00Z`) / 86_400_000));
  }

  isWork(day: string): boolean {
    return this.workN(toN(day));
  }

  // The plan steps day by day through these thousands of times: whole day numbers, formatted once at the end.
  private workN(n: number): boolean {
    // Day 0 (1970-01-01) was a Thursday; ISO weekdays run 1 (Monday) to 7 (Sunday).
    return this.week.has(((n + 3) % 7 + 7) % 7 + 1) && !this.off.has(n);
  }

  private nextN(n: number, step: 1 | -1): number {
    while (!this.workN(n)) n += step;
    return n;
  }

  /** `day` itself if it is a working day, else the next one. */
  next(day: string): string {
    return fromN(this.nextN(toN(day), 1));
  }

  prev(day: string): string {
    return fromN(this.nextN(toN(day), -1));
  }

  /** The working day `n` working days after (or before, if negative) `day`. */
  add(day: string, n: number): string {
    const step = n >= 0 ? 1 : -1;
    let d = this.nextN(toN(day), step);
    for (let left = Math.abs(n); left > 0; ) {
      d += step;
      if (this.workN(d)) left--;
    }
    return fromN(d);
  }

  /** Working days from `a` to `b`, counting `b` but not `a`; negative when `b` is earlier. */
  diff(a: string, b: string): number {
    if (a === b) return 0;
    const from = toN(a), to = toN(b);
    const step = to > from ? 1 : -1;
    let n = 0;
    for (let d = from; d !== to; ) {
      d += step;
      if (this.workN(d)) n += step;
    }
    return n;
  }
}

const toN = (day: string) => {
  const n = Date.parse(`${day}T00:00:00Z`) / 86_400_000;
  if (!Number.isInteger(n)) throw new RangeError(`Invalid day: ${day}`);
  return n;
};
const fromN = (n: number) => new Date(n * 86_400_000).toISOString().slice(0, 10);
