import type { PrismaClient } from '../../generated/prisma/client';

type Data = Record<string, unknown>;
const DAY = 86_400_000;
const before = (d: string) => new Date(new Date(d).getTime() - DAY);

/**
 * HD05–HD11 once approved: written straight into seats, grade and the leaving date with the decision's effective day, so
 * they take hold on that day without a nightly job (holdings and grade changes are read by date). Returns what was done,
 * or what could not be, for the HR notice.
 */
export async function applyDecision(db: PrismaClient, code: string, d: Data): Promise<string[]> {
  const userId = String(d.person ?? ''), kind = String(d.kind ?? ''), fromOn = String(d.fromOn ?? '');
  const seat = typeof d.seat === 'string' ? d.seat : '', grade = typeof d.grade === 'string' ? d.grade : '';
  if (!userId || !/^\d{4}-\d{2}-\d{2}$/.test(fromOn)) return ['Thiếu người lao động hoặc ngày hiệu lực: chưa áp dụng.'];
  const from = new Date(fromOn), lastDay = before(fromOn);
  const open = { userId, OR: [{ endsOn: null }, { endsOn: { gte: from } }] };
  const done: string[] = [];

  const endHoldings = async (where: object) => {
    const rows = await db.positionHolder.findMany({ where: { ...open, ...where } });
    for (const h of rows) {
      if (h.startsOn >= from) await db.positionHolder.delete({ where: { id: h.id } });
      else await db.positionHolder.update({ where: { id: h.id }, data: { endsOn: lastDay } });
    }
    return rows.map((r) => r.positionCode);
  };

  if (kind === 'HD05' || kind === 'HD06') {
    if (!seat) return ['Chưa chọn «Vị trí (mới)»: chưa đổi vị trí, hãy gán ở Vị trí & người giữ.'];
    // A transfer replaces every seat held; an appointment adds one beside them.
    const ended = kind === 'HD05' ? await endHoldings({ positionCode: { not: seat } }) : [];
    const has = await db.positionHolder.findFirst({ where: { ...open, positionCode: seat, projectCode: null, lotCode: null } });
    if (!has) await db.positionHolder.create({ data: { userId, positionCode: seat, startsOn: from } });
    done.push(`Giữ vị trí ${seat} từ ${fromOn.split('-').reverse().join('/')}${ended.length ? `; thôi ${ended.join(', ')}` : ''}.`);
  }
  if (kind === 'HD07') {
    if (!seat) return ['Chưa chọn vị trí miễn nhiệm: chưa áp dụng.'];
    const ended = await endHoldings({ positionCode: seat });
    done.push(ended.length ? `Thôi vị trí ${seat} từ ${fromOn.split('-').reverse().join('/')}.` : `Người này không giữ ${seat}: không có gì để miễn nhiệm.`);
  }
  if (grade) {
    const [g, step] = grade.split('|');
    if (await db.salaryScale.findUnique({ where: { grade_step: { grade: g!, step: Number(step) } } })) {
      await db.gradeChange.create({ data: { userId, grade: g!, step: Number(step), effectiveOn: from, decision: code, reason: `Quyết định ${code}` } });
      done.push(`Lương theo bậc ${g} hệ ${step} từ ${fromOn.split('-').reverse().join('/')}.`);
    } else done.push(`Bậc ${g} hệ ${step} không có trong thang lương: chưa đổi lương.`);
  } else if (kind === 'HD08') done.push('Chưa chọn «Bậc lương mới»: chưa đổi lương.');
  if (kind === 'HD10' || kind === 'HD11') {
    // «Chấm dứt kể từ ngày X»: X is the first day off the books; the account closes at the end of the day before.
    await db.employeeRecord.upsert({ where: { userId }, create: { userId, leftOn: lastDay, leaveReason: `Quyết định ${code}` }, update: { leftOn: lastDay, leaveReason: `Quyết định ${code}` } });
    await endHoldings({});
    done.push(`Ngày làm việc cuối ${lastDay.toISOString().slice(0, 10).split('-').reverse().join('/')}; các vị trí kết thúc cùng ngày. Bàn giao và quyết toán làm tiếp ở hồ sơ nhân sự.`);
  }
  return done;
}
