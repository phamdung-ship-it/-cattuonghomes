import { DeadlineReminders } from '../src/notifications/deadlines';
import { METRICS } from '../src/ops/metrics';
import { monthEnd, nextMonth, prevMonth } from '../src/ops/workplan.controller';
import { vnDay } from '../src/positions/positions';
import { PrismaService } from '../src/prisma.service';
import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();

describe('monthly work plans (Phụ lục L 5.1)', () => {
  it('plans a month, takes head and meeting work, approves, accepts, comments, assesses and carries over', async () => {
    const thisMonth = vnDay(new Date()).slice(0, 7);
    const month = prevMonth(thisMonth);
    const due = `${month}-20`;
    const { cookie: kt, user: ktUser } = await signInAs('ketoan', ['HOME-FIN-02']);
    const { cookie: tp, user: tpUser } = await signInAs('ktt', ['HOME-FIN-01']);
    const { cookie: hc, user: hcUser } = await signInAs('hcns', ['HOME-ADM-03']);

    // The month's plan: goals, an own deliverable with a collaborator, one handed down, one from a meeting.
    const { id } = (await http().post('/work-plans').set('Cookie', kt).send({ month }).expect(201)).body;
    await http().put(`/work-plans/${id}`).set('Cookie', kt).send({ goals: [{ text: 'Đóng sổ tháng đúng ngày 5' }], aiUses: [{ text: 'Đối chiếu ngân hàng bằng nhân sự số', hours: 6 }], risks: [] }).expect(200);
    const own = (await http().post('/work-plans/items').set('Cookie', kt).send({ month, title: 'Đối chiếu công nợ nhà cung cấp', result: 'Biên bản đối chiếu', dueOn: due, goal: 0, collaboratorIds: [hcUser.id] }).expect(201)).body.id;
    await http().post('/work-plans/items').set('Cookie', kt).send({ month, title: 'Sai tháng', dueOn: `${thisMonth}-02` }).expect(400);
    await http().post('/work-plans/items').set('Cookie', hc).send({ month, userId: ktUser.id, title: 'Không phải người của tôi', dueOn: due }).expect(403);
    const handed = (await http().post('/work-plans/items').set('Cookie', tp).send({ month, userId: ktUser.id, title: 'Lập báo cáo thuế quý', dueOn: due }).expect(201)).body.id;
    // L48: the head hands down project work as well; the item names the project it belongs to.
    await ctx.prisma.project.create({ data: { code: '08', name: 'Đại Hưng Phát', search: 'dai hung phat' } });
    await http().post('/work-plans/items').set('Cookie', tp).send({ month, userId: ktUser.id, title: 'Đối chiếu thanh toán gói G05', dueOn: due, projectCode: '99' }).expect(400);
    const forProject = (await http().post('/work-plans/items').set('Cookie', tp).send({ month, userId: ktUser.id, title: 'Đối chiếu thanh toán gói G05', dueOn: due, projectCode: '08' }).expect(201)).body.id;
    expect((await ctx.prisma.workItem.findUniqueOrThrow({ where: { id: forProject } })).projectCode).toBe('08');
    await ctx.prisma.workItem.delete({ where: { id: forProject } });
    // L54: a work project anyone declares is picked the same way and named on the item; a stopped one is refused.
    const wp = (await http().post('/work-projects').set('Cookie', tp).send({ name: 'Triển khai ERP Khối Home', department: 'Tài chính – Kế toán' }).expect(201)).body;
    expect(wp.code).toBe('DACV-001');
    await http().post('/work-projects').set('Cookie', kt).send({ name: 'triển khai erp khối home' }).expect(400);
    await http().patch(`/work-projects/${wp.code}`).set('Cookie', kt).send({ name: 'Đổi tên' }).expect(403);
    const forWork = (await http().post('/work-plans/items').set('Cookie', tp).send({ month, userId: ktUser.id, title: 'Chuẩn bị dữ liệu công nợ', dueOn: due, projectCode: wp.code }).expect(201)).body.id;
    expect((await http().get('/work-projects').set('Cookie', kt).expect(200)).body[0]).toMatchObject({ code: 'DACV-001', items: 1, canEdit: false });
    const planOf = (await http().get(`/work-plans/${id}`).set('Cookie', kt).expect(200)).body;
    expect(planOf.items.find((i: { id: string }) => i.id === forWork).source).toBe('Dự án Triển khai ERP Khối Home');
    await http().patch(`/work-projects/${wp.code}`).set('Cookie', tp).send({ name: wp.name, active: false }).expect(200);
    expect((await http().get('/work-projects').set('Cookie', kt).expect(200)).body).toHaveLength(0);
    await http().post('/work-plans/items').set('Cookie', tp).send({ month, userId: ktUser.id, title: 'Việc mới', dueOn: due, projectCode: wp.code }).expect(400);
    await ctx.prisma.workItem.delete({ where: { id: forWork } });
    const meeting = await ctx.prisma.meeting.create({ data: { kind: 'EXECUTIVE', number: 1, heldOn: new Date(`${month}-02`), title: 'Họp điều hành tuần 1', createdById: tpUser.id, actions: { create: { content: 'Rà soát hạn mức tín dụng', ownerId: ktUser.id, dueOn: new Date(due) } } }, include: { actions: true } });
    expect((await http().get('/work-plans/meeting-actions').set('Cookie', kt).expect(200)).body).toHaveLength(1);
    const fromMeeting = (await http().post('/work-plans/items').set('Cookie', kt).send({ month, title: 'Rà soát hạn mức tín dụng', dueOn: due, meetingActionId: meeting.actions[0]!.id }).expect(201)).body.id;
    expect((await http().get('/work-plans/meeting-actions').set('Cookie', kt).expect(200)).body).toHaveLength(0);

    // Not workable before the head approves it.
    await http().post(`/work-plans/items/${own}/state`).set('Cookie', kt).send({ state: 'DOING' }).expect(409);
    await http().post(`/work-plans/${id}/submit`).set('Cookie', kt).expect(200);
    const req = await ctx.prisma.approvalRequest.findFirstOrThrow({ where: { ruleCode: 'WORK_PLAN' }, include: { steps: true } });
    expect(req.steps.map((s) => s.positionCode)).toEqual(['HOME-FIN-01']);
    await http().post(`/approvals/${req.id}/approve`).set('Cookie', tp).send({}).expect(200);

    // Reported with its result, accepted by the head; the collaborator talks on it but does not move it.
    await http().post(`/work-plans/items/${own}/state`).set('Cookie', kt).send({ state: 'REVIEW' }).expect(400);
    await http().post(`/work-plans/items/${own}/state`).set('Cookie', kt).send({ state: 'REVIEW', note: 'Đã ký biên bản với 12 nhà cung cấp' }).expect(200);
    await http().post(`/work-plans/items/${own}/comments`).set('Cookie', hc).send({ body: 'Còn 2 nhà cung cấp chưa gửi lại' }).expect(201);
    await http().post(`/work-plans/items/${own}/state`).set('Cookie', hc).send({ state: 'DONE' }).expect(409);
    await http().post(`/work-plans/items/${own}/state`).set('Cookie', tp).send({ state: 'DOING', note: 'Bổ sung 2 nhà cung cấp còn thiếu' }).expect(200);
    await http().post(`/work-plans/items/${own}/state`).set('Cookie', kt).send({ state: 'REVIEW', note: 'Đủ 14 nhà cung cấp' }).expect(200);
    await http().post(`/work-plans/items/${own}/state`).set('Cookie', tp).send({ state: 'DONE' }).expect(200);
    const item = (await http().get(`/work-plans/items/${own}`).set('Cookie', hc).expect(200)).body;
    expect(item.comments.map((c: { body: string }) => c.body)).toEqual(['Còn 2 nhà cung cấp chưa gửi lại', 'Bổ sung 2 nhà cung cấp còn thiếu']);
    await http().post(`/work-plans/items/${fromMeeting}/state`).set('Cookie', kt).send({ state: 'REVIEW', note: 'Đã rà soát' }).expect(200);
    await http().post(`/work-plans/items/${fromMeeting}/state`).set('Cookie', tp).send({ state: 'DONE' }).expect(200);
    expect((await ctx.prisma.meetingAction.findUniqueOrThrow({ where: { id: meeting.actions[0]!.id } })).doneAt).not.toBeNull();
    await http().post(`/work-plans/items/${handed}/state`).set('Cookie', kt).send({ state: 'DOING' }).expect(200);

    // The head's team view counts it.
    const team = (await http().get(`/work-plans/team?month=${month}`).set('Cookie', tp).expect(200)).body.rows;
    expect(team.find((r: { userId: string }) => r.userId === ktUser.id)).toMatchObject({ items: 3, done: 2, overdue: 1 });

    // The month assessed by the holder, confirmed by the head; the score is what the KPI reads.
    await http().post(`/work-plans/${id}/confirm`).set('Cookie', tp).send({ score: 75 }).expect(409);
    await http().post(`/work-plans/${id}/review`).set('Cookie', kt).send({ score: 80, note: 'Xong 2/3 việc' }).expect(200);
    await http().post(`/work-plans/${id}/confirm`).set('Cookie', kt).send({ score: 90 }).expect(403);
    await http().post(`/work-plans/${id}/confirm`).set('Cookie', tp).send({ score: 75, note: 'Báo cáo thuế chậm' }).expect(200);
    expect(await METRICS['workplan.score']!.read(ctx.app.get(PrismaService), { seats: ['HOME-FIN-02'], from: `${month}-01`, to: monthEnd(month) })).toBe(75);

    // Next month starts with what was left open.
    const next = (await http().post('/work-plans').set('Cookie', kt).send({ month: thisMonth }).expect(201)).body.id;
    const carried = await ctx.prisma.workItem.findFirstOrThrow({ where: { planId: next } });
    expect(carried).toMatchObject({ title: 'Lập báo cáo thuế quý', fromId: handed, state: 'DOING' });
    expect((await ctx.prisma.workItem.findUniqueOrThrow({ where: { id: handed } })).state).toBe('MOVED');

    // «Công việc của tôi»: the holder sees it among their work, the head among the work they handed down.
    expect((await http().get('/work-plans/board').set('Cookie', kt).expect(200)).body.mine.map((c: { title: string }) => c.title)).toContain('Lập báo cáo thuế quý');
    expect((await http().get('/work-plans/board').set('Cookie', tp).expect(200)).body.given).toEqual([expect.objectContaining({ title: 'Lập báo cáo thuế quý', owner: 'ketoan', can: expect.objectContaining({ edit: true }) })]);

    // Chased: the plan of the month after by the 25th, and an open deliverable on its date.
    const chase = await ctx.app.get(DeadlineReminders).deadlines(`${thisMonth}-25`);
    expect(chase.find((d) => d.key === `work-plan:${nextMonth(thisMonth)}:${ktUser.id}`)).toMatchObject({ users: [ktUser.id], superior: 'HOME-FIN-01' });
    expect((await ctx.app.get(DeadlineReminders).deadlines(`${thisMonth}-07`)).some((d) => d.key === `work-item:${carried.id}:${thisMonth}-07`)).toBe(true);
  });
});
