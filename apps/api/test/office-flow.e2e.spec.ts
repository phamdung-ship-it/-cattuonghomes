import { describe, expect, it } from 'vitest';
import { signSlot } from '../src/ops/sign-slot';
import { vnDay } from '../src/positions/positions';
import { addDays } from '../src/schedule/plan';
import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();

describe('letter resolution flow and sign-off intake (L18, L19)', () => {
  it('asks two departments for their piece, compiles the reply from both, signs, numbers and closes it', async () => {
    const today = vnDay(new Date());
    const { cookie: vt } = await signInAs('vanthu', ['HOME-ADM-03']);
    const { cookie: th, user: thUser } = await signInAs('truongth', ['HOME-ADM-01']);
    const { cookie: gd } = await signInAs('giamdoc', ['HOME-BOD-01']);
    const { cookie: kt, user: ktUser } = await signInAs('ketoan', ['HOME-FIN-02']);
    const { cookie: kd, user: kdUser } = await signInAs('kinhdoanh', ['HOME-SAL-02']);
    const { cookie: other } = await signInAs('khac', ['HOME-SAL-03']);

    const { id } = (await http().post('/office/letters/in').set('Cookie', vt).send({ receivedOn: today, kind: 'LETTER', number: '15/CT-TK', counterpart: 'Cục Thống kê', subject: 'V/v báo cáo tình hình kinh doanh quý IV', fromState: true, urgent: false, confidential: false }).expect(201)).body;

    // The head of Tổng hợp splits the request between two departments.
    const due = addDays(today, 3);
    await http().post(`/office/letters/${id}/tasks`).set('Cookie', other).send({ assigneeId: ktUser.id, department: 'Kế toán', ask: 'Doanh thu quý IV', due }).expect(403);
    const t1 = (await http().post(`/office/letters/${id}/tasks`).set('Cookie', th).send({ assigneeId: ktUser.id, department: 'Kế toán', ask: 'Doanh thu quý IV', due }).expect(201)).body.id;
    const t2 = (await http().post(`/office/letters/${id}/tasks`).set('Cookie', th).send({ assigneeId: kdUser.id, department: 'Kinh doanh', ask: 'Số căn đã bán', due }).expect(201)).body.id;
    expect(await ctx.prisma.notification.count({ where: { userId: { in: [ktUser.id, kdUser.id] }, title: { contains: 'Cung cấp số liệu' } } })).toBe(2);
    expect((await ctx.prisma.letter.findUniqueOrThrow({ where: { id } })).status).toBe('OPEN');

    // Each department sees the letter as its own work and hands in its piece; only the assignee may.
    expect((await http().get('/office/letters').set('Cookie', kt).expect(200)).body.letters).toMatchObject([{ id, mine: true }]);
    await http().post(`/office/letter-tasks/${t1}/submit`).set('Cookie', kd).send({ contribution: 'x' + 'y' }).expect(403);
    expect((await http().post(`/office/letter-tasks/${t1}/submit`).set('Cookie', kt).send({ contribution: 'Doanh thu quý IV: 120 tỷ đồng' }).expect(200)).body.left).toBe(1);
    await http().post('/files').set('Cookie', kd).field('ownerType', 'lettertask').field('ownerId', t2).attach('file', Buffer.from('so can'), 'so-can.xlsx').expect(201);
    expect((await http().post(`/office/letter-tasks/${t2}/submit`).set('Cookie', kd).send({ contribution: 'Đã bán 85 căn' }).expect(200)).body.left).toBe(0);
    expect(await ctx.prisma.notification.count({ where: { userId: thUser.id, title: { contains: 'đã nộp số liệu' } } })).toBe(2);
    expect(await ctx.prisma.notification.count({ where: { userId: thUser.id, title: { contains: 'đã đủ' } } })).toBe(1);

    // The letter page shows both pieces and a first draft of the reply built from them.
    const detail = (await http().get(`/office/letters/${id}`).set('Cookie', th).expect(200)).body;
    expect(detail.tasks.map((t: { submittedAt: string | null }) => !!t.submittedAt)).toEqual([true, true]);
    expect(detail.can.reply).toBe(true);
    expect(detail.replyDraft).toContain('120 tỷ đồng');
    expect(detail.replyDraft).toContain('85 căn');

    // The reply goes through the existing signing chain, then the office numbers and closes it.
    const draft = { kind: 'REPORT', counterpart: 'Cục Thống kê', subject: 'V/v báo cáo quý IV', body: detail.replyDraft, replyToId: id, urgent: false, confidential: false, legalReview: false };
    const out = (await http().post('/office/letters/out').set('Cookie', th).send(draft).expect(201)).body.id;
    expect((await ctx.prisma.letter.findUniqueOrThrow({ where: { id: out } })).body).toContain('Đã bán 85 căn');
    await http().post(`/office/letters/${out}/submit`).set('Cookie', th).expect(200);
    // LETTER_OUT is CHECK:MANAGER then BOD-01; ADM-01's manager is BOD-01, and one person may not take both steps, so a
    // second BOD-01 holder signs here.
    const { cookie: gd2 } = await signInAs('giamdoc2', ['HOME-BOD-01']);
    const queue = [gd, gd2];
    for (;;) {
      const req = await ctx.prisma.approvalRequest.findFirstOrThrow({ where: { ruleCode: 'LETTER_OUT' }, include: { steps: { orderBy: { order: 'asc' } } } });
      if (req.status !== 'PENDING') break;
      const step = req.steps[req.currentStep]!;
      const res = await http().post(`/approvals/${req.id}/approve`).set('Cookie', queue.shift()!).send({});
      expect(`${step.positionCode} ${res.status} ${res.body.message ?? ''}`).toBe(`${step.positionCode} 200 `);
    }
    expect((await ctx.prisma.letter.findUniqueOrThrow({ where: { id: out } })).status).toBe('SIGNED');
    const issued = (await http().post(`/office/letters/${out}/issue`).set('Cookie', vt).send({ issuedOn: today, stamped: true }).expect(200)).body;
    expect(issued).toMatchObject({ status: 'CLOSED', number: expect.stringMatching(/^BC-001\//) });
    expect((await ctx.prisma.letter.findUniqueOrThrow({ where: { id } })).status).toBe('ANSWERED');
  });

  it('computes the signing slot and due-back date', () => {
    const none = new Set<string>();
    const at = (s: string) => signSlot(new Date(`${s}+07:00`), none);
    // 2027-01-13 is a Wednesday, 2027-01-15 a Friday.
    expect(at('2027-01-13T10:30:00')).toEqual({ slotAt: new Date('2027-01-13T11:00:00+07:00'), dueBack: '2027-01-14' });
    expect(at('2027-01-13T13:00:00')).toEqual({ slotAt: new Date('2027-01-13T16:30:00+07:00'), dueBack: '2027-01-14' });
    expect(at('2027-01-13T16:10:00')).toEqual({ slotAt: new Date('2027-01-14T08:00:00+07:00'), dueBack: '2027-01-15' });
    expect(at('2027-01-15T16:10:00')).toEqual({ slotAt: new Date('2027-01-18T08:00:00+07:00'), dueBack: '2027-01-19' });
    expect(signSlot(new Date('2027-01-15T16:10:00+07:00'), new Set(['2027-01-18']))).toEqual({ slotAt: new Date('2027-01-19T08:00:00+07:00'), dueBack: '2027-01-20' });
  });

  it('walks a paper from intake to return, numbering the letter out and writing the seal book; flags it overdue', async () => {
    const today = vnDay(new Date());
    const { cookie: vt } = await signInAs('vanthu', ['HOME-ADM-03']);
    const { cookie: kd } = await signInAs('kinhdoanh', ['HOME-SAL-02']);
    const { user: author } = await signInAs('tacgia', ['HOME-ADM-01']);
    const letter = await ctx.prisma.letter.create({ data: { direction: 'OUT', status: 'SIGNED', kind: 'NOTICE', issuedOn: new Date(today), counterpart: 'Các phòng ban', subject: 'Thông báo lịch nghỉ Tết', createdById: author.id, signedAt: new Date() } });

    const paper = { kind: 'INTERNAL', department: 'Hành chính', title: 'Thông báo lịch nghỉ Tết', receivedAt: `${today}T10:30:00+07:00`, urgent: false, keepOriginal: true, letterId: letter.id };
    await http().post('/office/sign-intake').set('Cookie', kd).send(paper).expect(403);
    const { id, slotAt } = (await http().post('/office/sign-intake').set('Cookie', vt).send(paper).expect(201)).body;
    expect(slotAt).toBe(signSlot(new Date(paper.receivedAt), new Set()).slotAt.toISOString());

    const next = (body: object = {}) => http().post(`/office/sign-intake/${id}/next`).set('Cookie', vt).send(body);
    await next().expect(400);
    expect((await next({ signer: 'GD' }).expect(200)).body.step).toBe('CLASSIFIED');
    expect((await next().expect(200)).body.step).toBe('SUBMITTED');
    const numbered = (await next().expect(200)).body;
    expect(numbered).toMatchObject({ step: 'NUMBERED', number: expect.stringMatching(/^TB-\d{3}\//) });
    expect((await ctx.prisma.letter.findUniqueOrThrow({ where: { id: letter.id } })).number).toBe(numbered.number);
    const sealed = (await next({ copies: 3 }).expect(200)).body;
    expect(await ctx.prisma.sealUse.findUniqueOrThrow({ where: { id: sealed.sealUseId } })).toMatchObject({ letterId: letter.id, copies: 3, signer: 'Giám đốc', document: `${numbered.number} Thông báo lịch nghỉ Tết` });

    // Past its due-back date and not returned, it is flagged; once returned, it is not.
    await ctx.prisma.signIntake.update({ where: { id }, data: { dueBack: new Date(addDays(today, -1)) } });
    let row = (await http().get('/office/sign-intake').set('Cookie', vt).expect(200)).body.find((r: { id: string }) => r.id === id);
    expect(row).toMatchObject({ overdue: true, step: 'SEALED', signer: 'GD', steps: { RECEIVED: { by: 'vanthu' }, SEALED: { by: 'vanthu' }, RETURNED: null } });
    expect((await next().expect(200)).body.step).toBe('RETURNED');
    await next().expect(409);
    row = (await http().get('/office/sign-intake').set('Cookie', vt).expect(200)).body.find((r: { id: string }) => r.id === id);
    expect(row.overdue).toBe(false);
  });
});
