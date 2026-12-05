import { DeadlineReminders } from '../src/notifications/deadlines';
import { vnDay } from '../src/positions/positions';
import { addDays } from '../src/schedule/plan';
import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();
const today = vnDay(new Date());

describe('disbursement conditions and interest by project (FI-05)', () => {
  it('refuses a drawdown while a condition is past due, warns the finance chief, and charges interest to projects by share', async () => {
    const { cookie: chief } = await signInAs('ktt', ['HOME-FIN-01']);
    const { cookie: staff } = await signInAs('nv', ['HOME-PMO-02']);
    for (const code of ['08', '12']) await ctx.prisma.project.create({ data: { code, name: `Dự án ${code}`, search: code } });

    // Shares must sum to 100 on known projects.
    await http().post('/finance/loans/limits').set('Cookie', chief).send({ bank: 'BIDV', number: 'HM-01', total: '1000', projectShares: [{ projectCode: '08', percent: 70 }] }).expect(400);
    await http().post('/finance/loans/limits').set('Cookie', chief).send({ bank: 'BIDV', number: 'HM-01', total: '1000', projectShares: [{ projectCode: '08', percent: 70 }, { projectCode: '99', percent: 30 }] }).expect(400);
    const limit = (await http().post('/finance/loans/limits').set('Cookie', chief).send({ bank: 'BIDV', number: 'HM-01', total: '1000', projectShares: [{ projectCode: '08', percent: 70 }, { projectCode: '12', percent: 30 }] }).expect(201)).body;

    await http().post('/finance/loans/conditions').set('Cookie', staff).send({ limitId: limit.id, text: 'Đăng ký thế chấp' }).expect(403);
    await http().post('/finance/loans/conditions').set('Cookie', chief).send({ text: 'Không gắn khoản vay' }).expect(400);
    const cond = (await http().post('/finance/loans/conditions').set('Cookie', chief).send({ limitId: limit.id, text: 'Đăng ký thế chấp quyền sử dụng đất', dueOn: addDays(today, -2) }).expect(201)).body;
    await http().post('/finance/loans/conditions').set('Cookie', chief).send({ limitId: limit.id, text: 'Góp đủ vốn tự có', dueOn: addDays(today, 30) }).expect(201);
    const listed = (await http().get('/finance/loans/limits').set('Cookie', chief).expect(200)).body.items[0];
    expect(listed.conditions.map((c: { text: string }) => c.text)).toEqual(['Đăng ký thế chấp quyền sử dụng đất', 'Góp đủ vốn tự có']);
    expect(listed.projectShares).toEqual([{ projectCode: '08', percent: 70 }, { projectCode: '12', percent: 30 }]);

    // The evidence hangs on the condition.
    await http().post('/files').set('Cookie', chief).field('ownerType', 'loan-condition').field('ownerId', cond.id).attach('file', Buffer.from('%PDF-1.4'), 'the-chap.pdf').expect(201);

    // QT-TC-05: past its date and unmet, the condition blocks the drawdown and the finance chief hears of it once.
    const draw = { limitId: limit.id, kind: 'DRAW', on: today, receiptNo: 'KU1', amount: '500', dueOn: addDays(today, 90) };
    const refused = await http().post('/finance/loans/transactions').set('Cookie', chief).send(draw).expect(409);
    expect(refused.body.message).toContain('Đăng ký thế chấp quyền sử dụng đất');
    await ctx.app.get(DeadlineReminders).run();
    await ctx.app.get(DeadlineReminders).run();
    expect(await ctx.prisma.notification.count({ where: { title: { contains: 'Điều kiện giải ngân BIDV · HM-01' } } })).toBe(1);

    await http().patch(`/finance/loans/conditions/${cond.id}`).set('Cookie', chief).send({ metOn: today }).expect(200);
    await http().post('/finance/loans/transactions').set('Cookie', chief).send(draw).expect(201);

    // Interest paid with a repayment is split 70/30; a term loan with no shares goes to its own project.
    await http().post('/finance/loans/transactions').set('Cookie', chief).send({ limitId: limit.id, kind: 'REPAY', on: today, receiptNo: 'KU1', amount: '100', interest: '101' }).expect(201);
    const term = (await http().post('/finance/loans/terms').set('Cookie', chief).send({ bank: 'VCB', number: 'TDH-01', credit: '1000', principal: '1000', projectCode: '12', installments: [{ no: 1, dueOn: today, principal: '1000', interest: '50' }] }).expect(201)).body;
    const period = (await ctx.prisma.termInstallment.findFirstOrThrow({ where: { loanId: term.id } })).id;
    await http().post(`/finance/loans/installments/${period}/paid`).set('Cookie', chief).expect(201);
    expect((await http().get('/finance/loans/interest').set('Cookie', chief).expect(200)).body).toEqual([{ projectCode: '08', amount: '70' }, { projectCode: '12', amount: '81' }]);
  });
});
