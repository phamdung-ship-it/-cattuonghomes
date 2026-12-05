import { DocumentReader } from '../src/intake/reader';
import { legalReminders } from '../src/legal/reminders';
import { rollDue } from '../src/legal/records.controller';
import { diffLines, needsReview } from '../src/legal/common';
import { NotificationsService } from '../src/notifications/notifications.service';
import { vnDay } from '../src/positions/positions';
import { PrismaService } from '../src/prisma.service';
import { addDays } from '../src/schedule/plan';
import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();
const today = vnDay(new Date());

describe('Pháp chế: LG-01 templates, LG-02 review gate, LG-03 compliance, LG-04 disputes', () => {
  beforeEach(async () => {
    await ctx.prisma.project.create({ data: { code: '08', name: 'Đại Hưng Phát', search: 'dai hung phat' } });
    await ctx.prisma.lot.create({ data: { projectCode: '08', code: 'G07', name: 'Hạ tầng kỹ thuật', planDecisionRef: '12/QĐ-ĐHP', startMonth: 1, endMonth: 12 } });
  });

  const approve = async (id: string, ...people: string[]) => {
    for (const cookie of people) await http().post(`/approvals/${id}/approve`).set('Cookie', cookie).send({ note: 'Đồng ý' }).expect(200);
  };

  it('issues a template through ADM-01, draws a contract from it and blocks signing until the opinion is approved', async () => {
    const { cookie: legal } = await signInAs('phapche', ['HOME-ADM-02']);
    const { cookie: head } = await signInAs('tphc', ['HOME-ADM-01']);
    const { cookie: chief } = await signInAs('ktt', ['HOME-FIN-01']);
    const { cookie: qs, user: qsUser } = await signInAs('qs', ['HOME-PMO-04']);

    // LG-01: drafted by ADM-02, issued by ADM-01; QS cannot write the library.
    await http().post('/legal/templates').set('Cookie', qs).send({ group: 'B', kind: 'CONSTRUCTION', name: 'x', body: 'x'.repeat(30) }).expect(403);
    await http().post('/legal/templates').set('Cookie', legal).send({ group: 'B', kind: 'LOAN', name: 'Sai', body: 'x'.repeat(30) }).expect(400);
    const t = (await http().post('/legal/templates').set('Cookie', legal).send({ group: 'B', kind: 'CONSTRUCTION', name: 'Hợp đồng thi công trọn gói', body: 'HỢP ĐỒNG {{so_hop_dong}}\nBên B: {{nha_thau}}\nGiá trị: {{gia_tri}}\nĐiều 9. Phạt chậm 0,1%/ngày' }).expect(201)).body;
    expect(t).toMatchObject({ code: 'B-CONSTRUCTION-01', version: 1, status: 'DRAFT' });
    const sent = (await http().post(`/legal/templates/${t.id}/submit`).set('Cookie', legal).expect(200)).body;
    expect((await http().get('/legal/templates/usable?group=B').set('Cookie', qs).expect(200)).body).toEqual([]);
    await approve(sent.approvalId, head);
    const usable = (await http().get('/legal/templates/usable?group=B').set('Cookie', qs).expect(200)).body;
    expect(usable).toHaveLength(1);
    // Group A keeps the sales templates, seeded on first read.
    const lib = (await http().get('/legal/templates?group=A').set('Cookie', qs).expect(200)).body;
    expect(lib.items.map((i: { code: string }) => i.code).sort()).toEqual(['APPENDIX', 'DEPOSIT', 'SPA']);

    // PM-14: a contract drafted from the template.
    const c = (await http().post('/contracts').set('Cookie', qs).send({ projectCode: '08', lotCode: 'G07', number: 'HĐ-G07', name: 'Thi công hạ tầng', contractor: 'Công ty A', value: '250000000' }).expect(201)).body;
    const drawn = (await http().post(`/legal/contracts/${c.id}/draw`).set('Cookie', qs).send({ templateId: usable[0].value }).expect(200)).body;
    expect(drawn.body).toContain('HỢP ĐỒNG HĐ-G07\nBên B: Công ty A\nGiá trị: 250.000.000 đồng');

    // QC-05 Điều 3: from 100 million a group B contract needs the opinion before it is recorded as signed.
    await http().patch(`/contracts/${c.id}`).set('Cookie', qs).send({ status: 'ACTIVE', signedOn: today }).expect(409);

    const rq = (await http().post('/legal/reviews').set('Cookie', qs).send({ subject: '', kind: 'CONTRACT', contractId: c.id }).expect(201)).body;
    expect(rq).toMatchObject({ group: 'B', value: '250000000', partner: 'Công ty A', status: 'OPEN', round: 1 });
    await http().post('/legal/reviews').set('Cookie', qs).send({ subject: 'x', kind: 'CONTRACT', contractId: c.id }).expect(409);
    // The requester cannot conclude; Pháp chế can, with AI-03 as first reader.
    await http().post(`/legal/reviews/${rq.id}/conclude`).set('Cookie', qs).send({ result: 'OK', risk: 'LOW', opinion: 'Đồng ý ký' }).expect(403);
    const reader = ctx.app.get(DocumentReader);
    vi.spyOn(reader, 'configured').mockReturnValue(true);
    const brief = vi.spyOn(reader, 'brief').mockResolvedValue({ risks: '- Phạt chậm cao', differences: 'Không có', edits: '- Giảm phạt' });
    const ai = (await http().post(`/legal/reviews/${rq.id}/ai`).set('Cookie', legal).expect(200)).body;
    expect(ai.aiReport).toContain('Phạt chậm cao');
    expect(brief.mock.calls[0]![0].facts).toContain('Dự thảo:');

    // Round 1 comes back for edits; the edited text is round 2.
    await http().post(`/legal/reviews/${rq.id}/conclude`).set('Cookie', legal).send({ result: 'OK_WITH_EDITS', risk: 'MEDIUM', opinion: 'Giảm phạt chậm xuống 0,05%/ngày' }).expect(200);
    const edited = drawn.body.replace('0,1%/ngày', '0,05%/ngày');
    const r2 = (await http().post(`/legal/reviews/${rq.id}/resubmit`).set('Cookie', qs).send({ draft: edited }).expect(200)).body;
    expect(r2).toMatchObject({ round: 2, status: 'OPEN' });
    const detail = (await http().get(`/legal/reviews/${rq.id}`).set('Cookie', qs).expect(200)).body;
    expect(detail.history).toHaveLength(1);
    expect(detail.diff).toEqual({ added: ['Điều 9. Phạt chậm 0,05%/ngày'], removed: ['Điều 9. Phạt chậm 0,1%/ngày'] });

    const ok = (await http().post(`/legal/reviews/${rq.id}/conclude`).set('Cookie', legal).send({ result: 'OK', risk: 'LOW', opinion: 'Đủ điều kiện ký' }).expect(200)).body;
    expect(ok.status).toBe('IN_APPROVAL');
    await http().patch(`/contracts/${c.id}`).set('Cookie', qs).send({ status: 'ACTIVE', signedOn: today }).expect(409);
    // FIN-01 checks, ADM-01 approves (below 5 billion BOD-01 is not needed).
    await approve(ok.approvalId, chief, head);
    expect((await http().get(`/legal/reviews/${rq.id}`).set('Cookie', qs).expect(200)).body.status).toBe('CLEARED');
    const notes = await ctx.prisma.notification.findMany({ where: { userId: qsUser.id } });
    expect(notes.map((n) => n.title)).toContain('Đủ điều kiện ký: Thi công hạ tầng');

    // A text changed after the opinion needs another round.
    await http().put(`/legal/contracts/${c.id}/body`).set('Cookie', qs).send({ body: `${edited}\nĐiều 10. Thêm` }).expect(200);
    await http().patch(`/contracts/${c.id}`).set('Cookie', qs).send({ status: 'ACTIVE', signedOn: today }).expect(409);
    await http().put(`/legal/contracts/${c.id}/body`).set('Cookie', qs).send({ body: edited }).expect(200);
    await http().patch(`/contracts/${c.id}`).set('Cookie', qs).send({ status: 'ACTIVE', signedOn: today }).expect(200);

    // Below the threshold, or typed in as already signed, no opinion is asked.
    const small = (await http().post('/contracts').set('Cookie', qs).send({ projectCode: '08', number: 'HĐ-TV', name: 'Tư vấn nhỏ', kind: 'CONSULTING', contractor: 'Công ty B', value: '90000000' }).expect(201)).body;
    await http().patch(`/contracts/${small.id}`).set('Cookie', qs).send({ status: 'ACTIVE', signedOn: today }).expect(200);

    const board = (await http().get('/legal/dashboard').set('Cookie', legal).expect(200)).body;
    expect(board.week.reviews).toMatchObject({ concluded: 2, onTime: 2, onTimeRate: 100, cleared: 1, clearedUnsigned: 0 });
    expect(board.trend).toHaveLength(6);
    expect(board.trend[5]).toMatchObject({ concluded: 2, onTime: 2, onTimeRate: 100, cleared: 1 });
    expect(board.before.reviews.concluded).toBe(board.trend[4].concluded);
  });

  it('runs the compliance calendar, law changes and a dispute to its lessons, and rings the bells once', async () => {
    const { cookie: legal } = await signInAs('phapche', ['HOME-ADM-02']);
    const { cookie: head } = await signInAs('tphc', ['HOME-ADM-01']);
    const { cookie: boss } = await signInAs('gd', ['HOME-BOD-01']);
    const { cookie: chief, user: chiefUser } = await signInAs('ktt', ['HOME-FIN-01']);
    const { cookie: ic, user: icUser } = await signInAs('ksnb', ['HOME-IC-01']);

    // LG-03: a licence running out and a quarterly report.
    const rec = (await http().post('/legal/records').set('Cookie', legal).send({ kind: 'CERTIFICATE', name: 'Chứng chỉ năng lực hoạt động xây dựng hạng II', number: 'BXD-00123', issuer: 'Bộ Xây dựng', expiresOn: addDays(today, 20) }).expect(201)).body;
    await http().post('/legal/records').set('Cookie', ic).send({ kind: 'SEAL', name: 'x' }).expect(403);
    const duty = (await http().post('/legal/duties').set('Cookie', legal).send({ title: 'Báo cáo tình hình triển khai dự án', kind: 'REPORT', authority: 'Sở Xây dựng', recurrence: 'QUARTERLY', dueOn: '2026-01-31', ownerSeat: 'HOME-FIN-01' }).expect(201)).body;
    const records = (await http().get('/legal/records').set('Cookie', ic).expect(200)).body;
    expect(records.items[0]).toMatchObject({ state: 'soon', owner: 'Chuyên viên Pháp chế' });
    // Spec v3 §6: the head approves the duty; its owner files the period with a receipt and Pháp chế accepts it.
    await http().post(`/legal/duties/${duty.id}/done`).set('Cookie', chief).send({ doneOn: '2026-01-30' }).expect(403);
    await http().post(`/legal/duties/${duty.id}/approve`).set('Cookie', head).expect(200);
    const period = (await http().get('/legal/periods').set('Cookie', chief).expect(200)).body.items[0];
    expect(period).toMatchObject({ periodKey: '2026-Q1', dueOn: '2026-01-31', status: 'OPEN', mine: true });
    await http().post(`/legal/periods/${period.id}/submit`).set('Cookie', ic).send({ submittedOn: '2026-01-30', receiptNo: 'BN-01' }).expect(403);
    await http().post(`/legal/periods/${period.id}/submit`).set('Cookie', chief).send({ submittedOn: '2026-01-30', receiptNo: 'BN-01' }).expect(200);
    expect((await http().post(`/legal/periods/${period.id}/accept`).set('Cookie', legal).send({}).expect(200)).body.next).toBe('2026-04-30');
    expect(rollDue('2026-01-31', 'MONTHLY')).toBe('2026-02-28');
    expect(rollDue('2026-12-15', 'YEARLY')).toBe('2027-12-15');

    // A new law: summary, a review task for FIN-01, closed when the task is done.
    const law = (await http().post('/legal/law-changes').set('Cookie', legal).send({ title: 'Nghị định sửa đổi về nhà ở xã hội', number: '01/2027/NĐ-CP', effectiveOn: addDays(today, 30) }).expect(201)).body;
    const task = (await http().post(`/legal/law-changes/${law.id}/tasks`).set('Cookie', legal).send({ ownerSeat: 'HOME-FIN-01', content: 'Rà soát cách tính giá bán', dueOn: addDays(today, -1) }).expect(201)).body;
    expect((await http().get('/legal/law-tasks/mine').set('Cookie', chief).expect(200)).body).toHaveLength(1);

    // LG-04: intake → assessment → plan (BOD-01) → close (FIN-01, BOD-01) → lessons to KSNB.
    const c = (await http().post('/legal/cases').set('Cookie', legal).send({ title: 'Khách hàng khiếu nại chậm bàn giao', kind: 'CUSTOMER', side: 'RESPONDENT', counterparty: 'Nguyễn Văn A', value: '300000000', receivedOn: addDays(today, -20) }).expect(201)).body;
    expect(c.code).toMatch(/^VV-\d{4}-0001$/);
    await http().post(`/legal/cases/${c.id}/plan`).set('Cookie', legal).send({ plan: 'NEGOTIATE', planNote: 'Thương lượng bồi thường' }).expect(409);
    await http().post(`/legal/cases/${c.id}/assess`).set('Cookie', legal).send({ assessment: 'Có căn cứ một phần, rủi ro trung bình' }).expect(200);
    const planned = (await http().post(`/legal/cases/${c.id}/plan`).set('Cookie', legal).send({ plan: 'NEGOTIATE', planNote: 'Thương lượng bồi thường theo hợp đồng', budget: '20000000' }).expect(200)).body;
    await approve(planned.approvalId, boss);
    expect((await http().get(`/legal/cases/${c.id}`).set('Cookie', legal).expect(200)).body.stage).toBe('EXECUTING');
    await http().post(`/legal/cases/${c.id}/costs`).set('Cookie', legal).send({ on: today, payee: 'Văn phòng luật sư X', amount: '15000000' }).expect(201);
    await http().post(`/legal/cases/${c.id}/deadlines`).set('Cookie', legal).send({ title: 'Hạn nộp bản tự khai', dueOn: addDays(today, 1) }).expect(201);
    const closing = (await http().post(`/legal/cases/${c.id}/close`).set('Cookie', legal).send({ outcome: 'Thỏa thuận bồi thường', outcomeAmount: '-50000000', closedOn: addDays(today, -40) }).expect(200)).body;
    await approve(closing.approvalId, chief, boss);
    await http().post(`/legal/cases/${c.id}/lessons`).set('Cookie', legal).send({ lessons: 'Bổ sung điều khoản bàn giao vào mẫu hợp đồng mua bán' }).expect(200);
    expect((await ctx.prisma.notification.findMany({ where: { userId: icUser.id } })).map((n) => n.title)).toContain('Bài học sau vụ việc: Khách hàng khiếu nại chậm bàn giao');
    const list = (await http().get('/legal/cases?stage=closed').set('Cookie', head).expect(200)).body;
    expect(list.items[0]).toMatchObject({ stage: 'CLOSED', cost: '15000000', late: false });

    // Bells: the licence, the late law task, the deadline tomorrow; a second run sends nothing more.
    const notifications = ctx.app.get(NotificationsService);
    const prisma = ctx.app.get(PrismaService);
    const first = await legalReminders(prisma, notifications, new Date());
    expect(first).toBeGreaterThanOrEqual(3);
    expect(await legalReminders(prisma, notifications, new Date())).toBe(0);
    expect((await ctx.prisma.notification.findMany({ where: { userId: chiefUser.id } })).map((n) => n.title).join('\n')).toContain('Quá hạn rà soát theo văn bản mới');
    await http().post(`/legal/law-tasks/${task.id}/done`).set('Cookie', chief).send({ note: 'Không phải sửa' }).expect(200);
    expect((await ctx.prisma.lawChange.findUnique({ where: { id: law.id } }))!.status).toBe('DONE');
    expect(rec.id).toBeTruthy();

    const report = (await http().get('/legal/report?kind=MONTH').set('Cookie', boss).expect(200)).body;
    expect(report.now.cases.closed + report.before.cases.closed).toBeGreaterThanOrEqual(0);
    expect(report.records).toHaveLength(1);
  });

  it('reads differences and the review threshold right', () => {
    expect(diffLines('a\nb\nc', 'a\nc\nd')).toEqual({ added: ['d'], removed: ['b'] });
    expect(diffLines('Bên B: {{nha_thau}}, MST {{ma_so_thue}}', 'Bên B: Công ty A (x), MST 0101')).toEqual({ added: [], removed: [] });
    expect(diffLines('Số: {{so_hop_dong}}\nBên B: {{nha_thau}}, đại diện {{dai_dien}}, mã số thuế {{ma_so_thue}}', 'Số: \nBên B: Công ty A, đại diện , mã số thuế ')).toEqual({ added: [], removed: [] });
    expect(needsReview('B', 99_999_999n, 100_000_000n)).toBe(false);
    expect(needsReview('C', 100_000_000n, 100_000_000n)).toBe(true);
    expect(needsReview('A', 1n, 100_000_000n)).toBe(true);
    expect(needsReview('D', null, 100_000_000n)).toBe(true);
  });
});
