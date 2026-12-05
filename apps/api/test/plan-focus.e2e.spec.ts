import { addDays } from '../src/schedule/plan';
import { vnDay } from '../src/positions/positions';
import { ScheduleService } from '../src/schedule/schedule.service';
import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();

describe('plan list opened from the overview', () => {
  it('lists the same lines the overview counts for a lot, an overdue figure and a seat', async () => {
    const today = vnDay(new Date());
    await ctx.prisma.project.create({ data: { code: '08', name: 'Đại Hưng Phát', search: '08' } });
    const line = (name: string, lotCode: string | null, ownerPosition: string, startOn: string, duration: number) =>
      ctx.prisma.scheduleTask.create({ data: { projectCode: '08', track: 'CONSTRUCTION', name, lotCode, ownerPosition, constraintOn: new Date(startOn), duration } });
    await line('Ép cọc', 'G01', 'HOME-PMO-04', addDays(today, -40), 10);
    await line('Móng', 'G01', 'HOME-PMO-04', addDays(today, -5), 30);
    await line('Hạ tầng', 'G02', 'HOME-PMO-05', addDays(today, 20), 10);
    await ctx.prisma.scheduleTask.create({ data: { projectCode: '08', track: 'CONSTRUCTION', name: 'Khởi công G01', lotCode: 'G01', milestone: true, duration: 0, constraintOn: new Date(addDays(today, -30)) } });
    // Rows made straight in the database; the app stores computed dates after every edit.
    await ctx.app.get(ScheduleService).recalc('08');
    const { cookie } = await signInAs('qs', ['HOME-PMO-04']);
    const names = async (q: string) => ((await http().get(`/schedule/08/tasks?size=100&${q}`).set('Cookie', cookie).expect(200)).body.items as { name: string }[]).map((r) => r.name).sort();

    const board = (await http().get('/schedule/08/board').set('Cookie', cookie).expect(200)).body;
    expect(await names('lot=G01')).toEqual(['Khởi công G01', 'Móng', 'Ép cọc']);
    expect(await names('due=overdue')).toEqual(['Ép cọc']);
    expect(board.counts.overdue).toBe(1);
    const seat = board.workload.find((w: { seat: string }) => w.seat === 'HOME-PMO-04');
    expect(await names('owner=HOME-PMO-04&due=open')).toHaveLength(seat.open);
    expect(await names('owner=HOME-PMO-05&due=open')).toEqual([]);
  });
});
