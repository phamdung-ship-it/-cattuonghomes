import { vnDay } from '../src/positions/positions';
import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();

describe('internal documents (legal spec v3 §2): initials, the number register, signed scan, replacement', () => {
  it('numbers only after Pháp chế initials, never twice nor reused after a void, and keeps the number when issued (VB-02)', async () => {
    const today = vnDay(new Date());
    const year = Number(today.slice(0, 4));
    const { cookie: vt } = await signInAs('vanthu', ['HOME-ADM-03']);
    const { cookie: gd } = await signInAs('gd', ['HOME-BOD-01']);
    const { cookie: tp } = await signInAs('tpqlda', ['HOME-PMO-01']);
    const { cookie: pl } = await signInAs('phaply', ['HOME-PMO-02']);
    const { cookie: pc } = await signInAs('phapche', ['HOME-ADM-02']);
    const step = async (id: string, cookie: string) => {
      const r = await ctx.prisma.approvalRequest.findFirstOrThrow({ where: { payload: { path: ['id'], equals: id }, status: 'PENDING' } });
      await http().post(`/approvals/${r.id}/approve`).set('Cookie', cookie).send({}).expect(200);
    };
    const write = async (subject: string) => {
      const id = (await http().post('/office/letters/out').set('Cookie', pl).send({ kind: 'LETTER', counterpart: 'Sở Tài chính', subject, body: 'Công ty xin gửi văn bản này để Sở xem xét giải quyết.', urgent: false, confidential: false, legalReview: true }).expect(201)).body.id as string;
      await http().post(`/office/letters/${id}/submit`).set('Cookie', pl).expect(200);
      return id;
    };

    const a = await write('V/v đề nghị hoàn thuế');
    // The head has checked, Pháp chế not yet: no number.
    await step(a, tp);
    await http().post(`/office/letters/${a}/number`).set('Cookie', vt).expect(409);
    await step(a, pc);
    const one = (await http().get(`/office/letters/${a}`).set('Cookie', vt).expect(200)).body;
    expect(one.initials.map((i: { legal: boolean }) => i.legal)).toEqual([false, true]);
    // The button waits for the signature (QA 04/12); the paper register may still take a number once Pháp chế initialled.
    expect(one.can.number).toBe(false);
    await http().post(`/office/letters/${a}/number`).set('Cookie', pl).expect(403);

    // Two clerks press «Cấp số» at once on two letters: two different numbers.
    const b = await write('V/v xin gia hạn nộp báo cáo');
    await step(b, tp);
    await step(b, pc);
    const both = await Promise.all([a, b].map((id) => http().post(`/office/letters/${id}/number`).set('Cookie', vt)));
    expect(both.map((r) => r.status)).toEqual([200, 200]);
    expect(new Set(both.map((r) => r.body.number)).size).toBe(2);
    await http().post(`/office/letters/${a}/number`).set('Cookie', vt).expect(409);

    // A wrong number is voided with its reason and stays in the register; the next number is a new one.
    const wrong = (await ctx.prisma.letter.findUniqueOrThrow({ where: { id: a } })).number;
    await http().post(`/office/letters/${a}/void-number`).set('Cookie', vt).send({ reason: 'x' }).expect(400);
    await http().post(`/office/letters/${a}/void-number`).set('Cookie', vt).send({ reason: 'Cấp nhầm loại văn bản' }).expect(200);
    const again = (await http().post(`/office/letters/${a}/number`).set('Cookie', vt).expect(200)).body.number;
    expect(again).toBe(`CV-003/${year}-HOME`);
    const book = (await http().get('/office/register').set('Cookie', vt).expect(200)).body.rows as { number: string; state: string; reason: string }[];
    // Which of the two clerks got 1 or 2 is a race, so the book is checked by content, newest first.
    const other = both.map((r) => r.body.number as string).find((n) => n !== wrong);
    expect(book[0]).toMatchObject({ number: again, state: 'NUMBERED' });
    expect(book.slice(1).map((r) => [r.number, r.state]).sort()).toEqual([[other, 'NUMBERED'], [wrong, 'VOID']].sort());

    // Signed and issued, it keeps the number given before the signature; a scan of the signed paper is filed by the office.
    await step(a, gd);
    expect((await http().get(`/office/letters/${a}`).set('Cookie', vt).expect(200)).body.can.signedScan).toBe(true);
    const issued = (await http().post(`/office/letters/${a}/issue`).set('Cookie', vt).send({ issuedOn: today, stamped: false }).expect(200)).body;
    expect(issued.number).toBe(again);
    await http().post(`/office/letters/${a}/void-number`).set('Cookie', vt).send({ reason: 'Đã phát hành rồi mới phát hiện sai' }).expect(409);
  });

  it('applies a replacement only when the new rule is issued, and only to an issued rule still in force (VB-03)', async () => {
    const today = vnDay(new Date());
    const { cookie: vt } = await signInAs('vanthu', ['HOME-ADM-03']);
    const { cookie: gd } = await signInAs('gd', ['HOME-BOD-01']);
    const { cookie: head } = await signInAs('tphc', ['HOME-ADM-01']);
    const { cookie: pc } = await signInAs('phapche', ['HOME-ADM-02']);
    const rule = { kind: 'REGULATION', counterpart: 'Toàn Khối', body: 'Quy chế quy định việc quản lý và sử dụng con dấu trong Khối Home.', urgent: false, confidential: false, legalReview: false };
    const issue = async (body: object) => {
      const id = (await http().post('/office/letters/out').set('Cookie', pc).send(body).expect(201)).body.id as string;
      await http().post(`/office/letters/${id}/submit`).set('Cookie', pc).expect(200);
      const r = await ctx.prisma.approvalRequest.findFirstOrThrow({ where: { payload: { path: ['id'], equals: id }, status: 'PENDING' }, include: { steps: true } });
      for (const s of r.steps) await http().post(`/approvals/${r.id}/approve`).set('Cookie', s.positionCode === 'HOME-BOD-01' ? gd : head).send({}).expect(200);
      return id;
    };

    const old = await issue({ ...rule, subject: 'Quy chế quản lý con dấu' });
    await http().post(`/office/letters/${old}/issue`).set('Cookie', vt).send({ issuedOn: today, stamped: true }).expect(200);
    expect((await http().get(`/office/letters-similar?q=${encodeURIComponent('Quy chế quản lý con dấu Khối Home')}`).set('Cookie', pc).expect(200)).body.map((x: { id: string }) => x.id)).toEqual([old]);

    // A letter cannot replace a rule; a rule must say how it acts on the old one.
    await http().post('/office/letters/out').set('Cookie', pc).send({ ...rule, kind: 'LETTER', subject: 'x thay', replacesId: old, replaceMode: 'REPLACE' }).expect(400);
    await http().post('/office/letters/out').set('Cookie', pc).send({ ...rule, subject: 'Quy chế quản lý con dấu (sửa đổi)', replacesId: old }).expect(400);
    const next = await issue({ ...rule, subject: 'Quy chế quản lý con dấu (sửa đổi)', replacesId: old, replaceMode: 'AMEND', effectiveOn: today });
    // Signed but not yet issued: the old rule is still in force.
    expect((await ctx.prisma.letter.findUniqueOrThrow({ where: { id: old } })).supersededById).toBeNull();
    await http().post(`/office/letters/${next}/issue`).set('Cookie', vt).send({ issuedOn: today, stamped: true }).expect(200);
    const after = (await http().get(`/office/letters/${old}`).set('Cookie', vt).expect(200)).body;
    expect(after).toMatchObject({ supersededMode: 'AMEND', supersededOn: today, supersededBy: { id: next } });
    await http().post('/office/letters/out').set('Cookie', pc).send({ ...rule, subject: 'Bãi bỏ quy chế con dấu', replacesId: old, replaceMode: 'REPEAL' }).expect(409);
  });
});
