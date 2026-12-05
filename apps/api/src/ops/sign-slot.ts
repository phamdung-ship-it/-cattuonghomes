import { addDays } from '../schedule/plan';

const VN = 7 * 3_600_000;
const isWorkday = (d: string, holidays: ReadonlySet<string>) => {
  const w = new Date(`${d}T00:00:00Z`).getUTCDay();
  return w !== 0 && w !== 6 && !holidays.has(d);
};
export const nextWorkday = (d: string, holidays: ReadonlySet<string>) => {
  let x = addDays(d, 1);
  while (!isWorkday(x, holidays)) x = addDays(x, 1);
  return x;
};

/**
 * L19 «Quy định trình ký – đóng dấu hồ sơ»: in before 11:00 → signed at 11:00; 11:00 to before 16:00 → 16:30; later, or on a
 * day off → 08:00 the next working day. The paper is due back one working day after its slot.
 */
export function signSlot(receivedAt: Date, holidays: ReadonlySet<string>) {
  const local = new Date(receivedAt.getTime() + VN);
  const d = local.toISOString().slice(0, 10);
  const minutes = local.getUTCHours() * 60 + local.getUTCMinutes();
  const [slotDay, hm] = !isWorkday(d, holidays) ? [nextWorkday(d, holidays), '08:00'] : minutes < 660 ? [d, '11:00'] : minutes < 960 ? [d, '16:30'] : [nextWorkday(d, holidays), '08:00'];
  return { slotAt: new Date(`${slotDay}T${hm}:00+07:00`), dueBack: nextWorkday(slotDay, holidays) };
}
