import { BondReminders, reminderLevel } from '../src/contracts/bond-reminders';
import { addDays } from '../src/schedule/plan';
import { useApp } from './harness';

const { ctx, signInAs } = useApp();
const today = '2026-11-12';

describe('bond reminders (spec 3.3)', () => {
  it('picks the threshold a bond has reached', () => {
    expect([60, 45, 40, 30, 16, 15, 1, 0, -3].map(reminderLevel)).toEqual([null, 45, 45, 30, 30, 15, 15, 0, 0]);
  });

  it('reminds the contract seats once per threshold, for signed contracts only', async () => {
    const { user: qs } = await signInAs('qs', ['HOME-PMO-04']);
    const { user: head } = await signInAs('tpqlda', ['HOME-PMO-01']);
    await ctx.prisma.project.create({ data: { code: '08', name: 'Đại Hưng Phát', search: 'dai hung phat' } });
    const contract = (status: 'ACTIVE' | 'DRAFT', number: string, days: number[]) => ctx.prisma.contract.create({
      data: { projectCode: '08', number, name: 'x', contractor: 'x', value: '1', status, createdById: qs.id, bonds: { create: days.map((d) => ({ kind: 'PERFORMANCE' as const, expiresOn: new Date(addDays(today, d)) })) } },
    });
    await contract('ACTIVE', 'HĐ-1', [40, 10, -5, 90]);
    await contract('DRAFT', 'HĐ-2', [10]);
    const job = ctx.app.get(BondReminders);

    expect(await job.run(today)).toBe(3);
    expect(await job.run(today)).toBe(0);
    const titles = (await ctx.prisma.notification.findMany({ where: { userId: qs.id }, orderBy: { title: 'asc' } })).map((n) => n.title);
    expect(titles).toEqual(['Bảo lãnh thực hiện của hợp đồng HĐ-1 còn 10 ngày', 'Bảo lãnh thực hiện của hợp đồng HĐ-1 còn 40 ngày', 'Bảo lãnh thực hiện của hợp đồng HĐ-1 đã hết hạn']);
    expect(await ctx.prisma.notification.count({ where: { userId: head.id } })).toBe(3);

    expect(await job.run(addDays(today, 10))).toBe(2);
  });
});
