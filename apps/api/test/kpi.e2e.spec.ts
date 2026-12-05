import { PrismaService } from '../src/prisma.service';
import { NotificationsService } from '../src/notifications/notifications.service';
import { kpiReminders } from '../src/ops/kpi-work';
import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();

describe('KPI quarter (OP-03, QT-NS-03, QC-06)', () => {
  it('reads figures from the ERP, takes hand scores, grades, calibrates, publishes and answers a complaint', async () => {
    const { cookie: hc } = await signInAs('hc', ['HOME-ADM-01']);
    const { cookie: qs, user: qsUser } = await signInAs('qs', ['HOME-PMO-04']);
    const { cookie: tp } = await signInAs('tp', ['HOME-PMO-01']);
    const { cookie: gd } = await signInAs('gd', ['HOME-BOD-01']);

    // A payment claim approved 5.6 days after it was made, inside fiscal Q3 2026 (October).
    await ctx.prisma.project.create({ data: { code: '08', name: 'Đại Hưng Phát', search: 'dai hung phat' } });
    const contract = await ctx.prisma.contract.create({ data: { projectCode: '08', number: 'HĐ-01', name: 'Thi công', contractor: 'A', value: '1000000000', status: 'ACTIVE' } });
    await ctx.prisma.paymentClaim.create({
      data: { contractId: contract.id, number: 1, periodTo: new Date('2026-10-01'), completed: 0, previous: 0, current: 0, recovery: 0, retention: 0, requested: 0, status: 'APPROVED', createdById: qsUser.id, createdAt: new Date('2026-10-05T00:00:00Z'), approvedAt: new Date('2026-10-10T14:24:00Z') },
    });

    const kpi = (b: object, cookie = hc) => http().post('/ops/kpis').set('Cookie', cookie).send({ year: 2026, ...b });
    await kpi({ level: 'POSITION', positionCode: 'HOME-PMO-04', perspective: 'PROCESS', name: 'X', target: '1', weight: '10' }, qs).expect(403);
    const safety = (await kpi({ level: 'DEPARTMENT', departmentCode: 'PMO', perspective: 'PROCESS', name: 'Sự cố an toàn nghiêm trọng', unit: 'vụ', direction: 'DOWN', target: '0', weight: '100' }).expect(201)).body;
    const days = (await kpi({ level: 'POSITION', positionCode: 'HOME-PMO-04', perspective: 'PROCESS', name: 'Ngày xử lý hồ sơ thanh toán', direction: 'DOWN', target: '7', weight: '80', metric: 'payment.days' }).expect(201)).body;
    expect(days).toMatchObject({ unit: 'ngày', departmentCode: 'PMO' });
    const soft = (await kpi({ level: 'POSITION', positionCode: 'HOME-PMO-04', perspective: 'LEARNING', name: 'Phối hợp', target: '100', weight: '20', qualitative: true }).expect(201)).body;

    await http().post('/ops/cycles').set('Cookie', hc).send({ year: 2027, quarter: 1 }).expect(400);
    await http().post('/ops/cycles').set('Cookie', hc).send({ year: 2026, quarter: 3 }).expect(201);
    let view = (await http().get('/ops/cycles/2026-Q3').set('Cookie', qs).expect(200)).body;
    expect(view.readings.find((r: { kpiId: string }) => r.kpiId === days.id)).toMatchObject({ actual: '5.6', score: '125', auto: true });

    // Figures from the system are not typed; qualitative ones are the superior's to score.
    await http().put(`/ops/cycles/2026-Q3/readings/${days.id}`).set('Cookie', qs).send({ actual: '2' }).expect(409);
    await http().put(`/ops/cycles/2026-Q3/readings/${soft.id}`).set('Cookie', qs).send({ actual: '100' }).expect(403);
    await http().put(`/ops/cycles/2026-Q3/readings/${soft.id}`).set('Cookie', tp).send({ actual: '90', evidence: 'Phối hợp tốt với hiện trường' }).expect(200);
    await http().put(`/ops/cycles/2026-Q3/readings/${safety.id}`).set('Cookie', tp).send({ actual: '0' }).expect(200);
    await http().post('/ops/cycles/2026-Q3/ratings/HOME-PMO-04/propose').set('Cookie', tp).send({ grade: 'GOOD' }).expect(409);

    await http().post('/ops/cycles/2026-Q3/close').set('Cookie', hc).expect(201);
    view = (await http().get('/ops/cycles/2026-Q3').set('Cookie', qs).expect(200)).body;
    expect(view.ratings).toHaveLength(20);
    // Own 80 × 125 + 20 × 90 = 118; department 100; a non-head seat is 80 % own + 20 % department.
    expect(view.ratings.find((r: { positionCode: string }) => r.positionCode === 'HOME-PMO-04').score).toBe('114.4');
    expect(view.scores.departments.PMO).toBe(100);
    expect(view.history).toEqual([expect.objectContaining({ code: '2026-Q3', block: view.scores.block, departments: view.scores.departments })]);

    await http().post('/ops/cycles/2026-Q3/ratings/HOME-PMO-04/propose').set('Cookie', qs).send({ grade: 'EXCELLENT' }).expect(403);
    await http().post('/ops/cycles/2026-Q3/ratings/HOME-PMO-04/propose').set('Cookie', tp).send({ grade: 'EXCELLENT', note: 'Rút ngắn thời gian thanh toán' }).expect(201);
    expect((await http().post('/ops/cycles/2026-Q3/submit').set('Cookie', hc).expect(400)).body.message).toContain('chưa có đề xuất');
    await ctx.prisma.kpiRating.updateMany({ where: { cycleCode: '2026-Q3', proposed: null }, data: { proposed: 'EXCELLENT' } });
    expect((await http().post('/ops/cycles/2026-Q3/submit').set('Cookie', hc).expect(400)).body.message).toContain('Xuất sắc tối đa 20 %');
    await ctx.prisma.kpiRating.updateMany({ where: { cycleCode: '2026-Q3', positionCode: { not: 'HOME-PMO-04' } }, data: { proposed: 'MEETS' } });
    await http().post('/ops/cycles/2026-Q3/ratings/HOME-PMO-04/calibrate').set('Cookie', tp).send({ grade: 'GOOD' }).expect(403);
    await http().post('/ops/cycles/2026-Q3/ratings/HOME-PMO-04/calibrate').set('Cookie', hc).send({ grade: 'GOOD' }).expect(201);

    // Returned by the Giám đốc Khối, it comes back to calibration and goes up again.
    await http().post('/ops/cycles/2026-Q3/submit').set('Cookie', hc).expect(201);
    const first = await ctx.prisma.approvalRequest.findFirstOrThrow({ where: { ruleCode: 'KPI_RATING' } });
    await http().post(`/approvals/${first.id}/reject`).set('Cookie', gd).send({ note: 'Xem lại phòng Kinh doanh' }).expect(200);
    view = (await http().get('/ops/cycles/2026-Q3').set('Cookie', hc).expect(200)).body;
    expect(view.cycle.status).toBe('CALIBRATING');
    expect(view.rejectedNote).toBe('Xem lại phòng Kinh doanh');
    await http().post('/ops/cycles/2026-Q3/submit').set('Cookie', hc).expect(201);
    const second = await ctx.prisma.approvalRequest.findFirstOrThrow({ where: { ruleCode: 'KPI_RATING', status: 'PENDING' } });
    await http().post(`/approvals/${second.id}/approve`).set('Cookie', gd).send({}).expect(200);

    view = (await http().get('/ops/cycles/2026-Q3').set('Cookie', qs).expect(200)).body;
    expect(view.cycle.status).toBe('PUBLISHED');
    // Đạt tốt at 114.4: 100 + 14.4 / 20 × 15.
    expect(view.ratings.find((r: { positionCode: string }) => r.positionCode === 'HOME-PMO-04')).toMatchObject({ final: 'GOOD', p3Rate: '110.8' });
    const seen = (await http().get('/ops/cycles/2026-Q3').set('Cookie', tp).expect(200)).body;
    expect(seen.ratings.find((r: { positionCode: string }) => r.positionCode === 'HOME-PMO-04')).toMatchObject({ final: 'GOOD', p3Rate: null });
    expect(await ctx.prisma.notification.count({ where: { userId: qsUser.id, title: { contains: 'Kết quả KPI quý 3/2026' } } })).toBe(1);

    await http().post('/ops/cycles/2026-Q3/ratings/HOME-PMO-04/complain').set('Cookie', tp).send({ text: 'x' }).expect(403);
    await http().post('/ops/cycles/2026-Q3/ratings/HOME-PMO-04/complain').set('Cookie', qs).send({ text: 'Hồ sơ đợt 3 chậm do nhà thầu' }).expect(201);
    await http().post('/ops/cycles/2026-Q3/ratings/HOME-PMO-04/complain').set('Cookie', qs).send({ text: 'lần hai' }).expect(409);
    await http().post('/ops/cycles/2026-Q3/ratings/HOME-PMO-04/answer').set('Cookie', hc).send({ answer: 'x' }).expect(403);
    expect((await http().post('/ops/cycles/2026-Q3/ratings/HOME-PMO-04/answer').set('Cookie', gd).send({ answer: 'Đồng ý nâng hạng', grade: 'EXCELLENT' }).expect(201)).body).toMatchObject({ final: 'EXCELLENT', p3Rate: '120' });

    // A KPI with figures stays; the next year starts from a copy.
    await http().delete(`/ops/kpis/${soft.id}`).set('Cookie', hc).expect(409);
    expect((await http().post('/ops/kpis/copy').set('Cookie', hc).send({ from: 2026, to: 2027 }).expect(201)).body).toEqual({ copied: 3 });
  });

  it('puts each KPI turn in the owner\'s work list and chases it on the Phụ lục M days', async () => {
    const { cookie: hc, user: hcUser } = await signInAs('hc', ['HOME-ADM-01']);
    const { cookie: tp, user: tpUser } = await signInAs('tp', ['HOME-PMO-01']);
    const kpi = (b: object) => http().post('/ops/kpis').set('Cookie', hc).send({ year: 2026, ...b }).expect(201);
    const safety = (await kpi({ level: 'DEPARTMENT', departmentCode: 'PMO', perspective: 'PROCESS', name: 'Sự cố an toàn', unit: 'vụ', direction: 'DOWN', target: '0', weight: '100' })).body;
    const soft = (await kpi({ level: 'POSITION', positionCode: 'HOME-PMO-04', perspective: 'LEARNING', name: 'Phối hợp', target: '100', weight: '100', qualitative: true })).body;
    const turns = async (cookie: string) => (await http().get('/my-work').set('Cookie', cookie).expect(200)).body.filter((w: { kind: string }) => w.kind === 'kpi').map((w: { title: string; detail: string }) => `${w.title} · ${w.detail}`);

    // Opening the quarter tells the head at once what is theirs to type.
    await http().post('/ops/cycles').set('Cookie', hc).send({ year: 2026, quarter: 3 }).expect(201);
    expect(await ctx.prisma.notification.count({ where: { userId: tpUser.id, title: 'Đã mở đánh giá KPI quý 3/2026' } })).toBe(1);
    expect(await turns(tp)).toEqual(['Nhập số KPI quý 3/2026 · 2 chỉ tiêu chưa có số']);
    await http().put(`/ops/cycles/2026-Q3/readings/${safety.id}`).set('Cookie', tp).send({ actual: '0' }).expect(200);
    await http().put(`/ops/cycles/2026-Q3/readings/${soft.id}`).set('Cookie', tp).send({ actual: '90' }).expect(200);
    expect(await turns(tp)).toEqual([]);

    // Five days after the quarter ends Hành chính is chased to close it, once.
    const notifications = ctx.app.get(NotificationsService);
    const fifth = new Date('2027-01-05T03:00:00Z');
    expect(await kpiReminders(ctx.app.get(PrismaService), notifications, fifth)).toBeGreaterThan(0);
    expect(await kpiReminders(ctx.app.get(PrismaService), notifications, fifth)).toBe(0);
    expect(await ctx.prisma.notification.count({ where: { userId: hcUser.id, title: 'Chốt số KPI quý 3/2026' } })).toBe(1);

    // After the close the head proposes; the last proposal hands the quarter to Hành chính.
    await http().post('/ops/cycles/2026-Q3/close').set('Cookie', hc).expect(201);
    await ctx.prisma.kpiRating.updateMany({ where: { cycleCode: '2026-Q3', positionCode: { not: 'HOME-PMO-04' } }, data: { proposed: 'MEETS' } });
    expect(await turns(tp)).toEqual(['Đề xuất xếp loại KPI quý 3/2026 · 1 vị trí chờ đề xuất']);
    await http().post('/ops/cycles/2026-Q3/ratings/HOME-PMO-04/propose').set('Cookie', tp).send({ grade: 'GOOD' }).expect(201);
    expect(await turns(tp)).toEqual([]);
    expect(await ctx.prisma.notification.count({ where: { userId: hcUser.id, title: 'Đã đủ đề xuất xếp loại KPI quý 3/2026' } })).toBe(1);
    expect(await turns(hc)).toEqual(['Hiệu chuẩn và trình xếp loại KPI quý 3/2026 · Đã đủ đề xuất của cấp trên']);
  });
});
