import { DeadlineReminders } from '../src/notifications/deadlines';
import { vnDay } from '../src/positions/positions';
import { WorkCalendar } from '../src/schedule/calendar';
import { similar } from '../src/site/rfis.controller';
import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();

async function project() {
  await ctx.prisma.project.create({ data: { code: '12', name: 'Hồng Lĩnh', search: 'hong linh' } });
  await ctx.prisma.lot.create({ data: { projectCode: '12', code: 'G01', name: 'Hạ tầng', startMonth: 1, endMonth: 12 } });
  const a = await ctx.prisma.drawing.create({ data: { projectCode: '12', lotCode: 'G01', code: 'G01-KC-101', name: 'Móng', discipline: 'Kết cấu', revision: 'A', status: 'SUPERSEDED' } });
  const b = await ctx.prisma.drawing.create({ data: { projectCode: '12', lotCode: 'G01', code: 'G01-KC-101', name: 'Móng', discipline: 'Kết cấu', revision: 'B', status: 'ISSUED', note: 'Tăng thép đài móng' } });
  return { a, b };
}

describe('similar requests', () => {
  it('ranks by shared words with diacritics folded and ignores common syllables', () => {
    const pool = [{ question: 'Cao độ đáy đài móng trục A' }, { question: 'Màu sơn mặt tiền' }, { question: 'Thép chờ cột tầng 2 và đài móng' }];
    expect(similar('Thép đài móng trục A có cần tăng?', pool).map((p) => p.question)).toEqual(['Thép chờ cột tầng 2 và đài móng', 'Cao độ đáy đài móng trục A']);
    expect(similar('Màu của cửa', pool)).toEqual([]);
  });
});

describe('design: requests for clarification, design changes, appendices (TK-02..TK-04, HD-06)', () => {
  it('raises an RFI due in five working days, answers, reopens, closes and suggests it later', async () => {
    const { b } = await project();
    const { cookie: site, user: siteUser } = await signInAs('ks', ['HOME-PMO-05']);
    const { cookie: design, user: designer } = await signInAs('tk', ['HOME-PMO-03']);
    const { cookie: clerk } = await signInAs('kt', ['HOME-FIN-02']);

    await http().post('/rfis').set('Cookie', clerk).send({ projectCode: '12', question: 'x', answerer: 'TVTK' }).expect(403);
    const rfi = (await http().post('/rfis').set('Cookie', site).send({ projectCode: '12', lotCode: 'G01', drawingId: b.id, question: 'Thép đài móng trục A dùng phi 20 hay phi 22?', answerer: 'Tư vấn thiết kế ABC' }).expect(201)).body;
    expect(rfi).toMatchObject({ number: 1, status: 'OPEN', askedBy: 'ks' });
    expect(rfi.dueOn.slice(0, 10)).toBe(new WorkCalendar([1, 2, 3, 4, 5, 6]).add(vnDay(new Date()), 5));
    expect(await ctx.prisma.notification.findFirstOrThrow({ where: { userId: designer.id } })).toMatchObject({ title: 'Yêu cầu làm rõ số 1 chờ trả lời', link: `/yeu-cau-lam-ro?project=12&rfi=${rfi.id}` });
    expect((await http().get('/my-work').set('Cookie', design).expect(200)).body).toMatchObject([{ kind: 'rfi', id: rfi.id, actions: [{ label: 'Trả lời' }] }]);

    await http().patch(`/rfis/${rfi.id}`).set('Cookie', site).send({ answerer: 'Tư vấn ABC' }).expect(200);
    await http().post(`/rfis/${rfi.id}/answer`).set('Cookie', site).send({ note: 'phi 22' }).expect(403);
    await http().post(`/rfis/${rfi.id}/answer`).set('Cookie', design).send({ note: 'Dùng phi 22' }).expect(201);
    expect(await ctx.prisma.notification.count({ where: { userId: siteUser.id, title: 'Yêu cầu làm rõ số 1 đã có trả lời' } })).toBe(1);
    await http().patch(`/rfis/${rfi.id}`).set('Cookie', site).send({ question: 'khác' }).expect(409);
    await http().delete(`/rfis/${rfi.id}`).set('Cookie', site).expect(409);

    // Not enough: asked again, then answered and closed.
    const again = (await http().post(`/rfis/${rfi.id}/reopen`).set('Cookie', site).send({ note: 'Bước đai bao nhiêu?' }).expect(201)).body;
    expect(again.status).toBe('OPEN');
    expect(again.question).toContain('Bước đai bao nhiêu?');
    expect((await http().post(`/rfis/${rfi.id}/answer`).set('Cookie', design).send({ note: 'a150' }).expect(201)).body.answer).toBe('Dùng phi 22\n\na150');
    await http().post(`/rfis/${rfi.id}/close`).set('Cookie', site).expect(403);
    await http().post(`/rfis/${rfi.id}/close`).set('Cookie', design).expect(201);
    expect((await http().get('/my-work').set('Cookie', design).expect(200)).body).toEqual([]);

    const next = (await http().post('/rfis').set('Cookie', site).send({ projectCode: '12', question: 'Đài móng trục B thép phi bao nhiêu?', answerer: 'Tư vấn ABC' }).expect(201)).body;
    expect((await http().get(`/rfis/${next.id}/similar`).set('Cookie', site).expect(200)).body).toMatchObject([{ id: rfi.id, answer: 'Dùng phi 22\n\na150' }]);

    await ctx.prisma.rfi.update({ where: { id: next.id }, data: { dueOn: new Date(Date.now() - 86_400_000) } });
    expect((await http().get('/rfis?project=12').set('Cookie', site).expect(200)).body.find((r: { id: string }) => r.id === next.id).overdue).toBe(true);
    expect((await ctx.app.get(DeadlineReminders).deadlines(vnDay(new Date()))).some((d) => d.key.startsWith(`rfi:${next.id}`))).toBe(true);
    await http().delete(`/rfis/${next.id}`).set('Cookie', site).expect(200);
  });

  it('sends a design change through the matrix, then raises, approves and signs its appendix', async () => {
    const { a, b } = await project();
    const { cookie: design } = await signInAs('tk', ['HOME-PMO-03']);
    const { cookie: head } = await signInAs('tp', ['HOME-PMO-01']);
    const { cookie: boss } = await signInAs('gd', ['HOME-BOD-01']);
    const { cookie: qs, user: qsUser } = await signInAs('qs', ['HOME-PMO-04']);
    const { cookie: site } = await signInAs('ks', ['HOME-PMO-05']);

    await http().post('/design-changes').set('Cookie', site).send({ projectCode: '12', title: 'x' }).expect(403);
    const change = (await http().post('/design-changes').set('Cookie', design).send({ projectCode: '12', lotCode: 'G01', title: 'Tăng thép đài móng', drawingIds: [b.id], costImpact: '200000000', scheduleDays: 3 }).expect(201)).body;
    expect(change).toMatchObject({ number: 1, status: 'DRAFT', costImpact: '200000000' });
    await http().patch(`/design-changes/${change.id}`).set('Cookie', design).send({ drawingIds: [b.id, '00000000-0000-4000-8000-000000000000'] }).expect(400);

    // Sent, withdrawn, sent again, returned: the maker sees each state and can fix it.
    await http().post(`/design-changes/${change.id}/submit`).set('Cookie', design).expect(201);
    await http().patch(`/design-changes/${change.id}`).set('Cookie', design).send({ title: 'y' }).expect(409);
    expect((await http().post(`/design-changes/${change.id}/withdraw`).set('Cookie', design).expect(201)).body.status).toBe('DRAFT');
    const sent = (await http().post(`/design-changes/${change.id}/submit`).set('Cookie', design).expect(201)).body;
    const request = await ctx.prisma.approvalRequest.findUniqueOrThrow({ where: { id: sent.requestId }, include: { steps: true } });
    expect(request.ruleCode).toBe('DESIGN_CHANGE');
    expect(request.steps.map((s) => s.positionCode)).toEqual(['HOME-PMO-01']);
    await http().post(`/approvals/${sent.requestId}/reject`).set('Cookie', head).send({ note: 'Thiếu dự toán' }).expect(200);
    expect((await http().get('/design-changes?project=12').set('Cookie', design).expect(200)).body[0].status).toBe('REJECTED');

    // Beyond the appraised design goes to the Giám đốc Khối whatever the amount.
    await http().patch(`/design-changes/${change.id}`).set('Cookie', design).send({ beyondAppraised: true }).expect(200);
    await http().post(`/design-changes/${change.id}/submit`).set('Cookie', design).expect(400);
    await http().patch(`/design-changes/${change.id}`).set('Cookie', design).send({ beyondNote: 'Đổi kết cấu đài' }).expect(200);
    const beyond = (await http().post(`/design-changes/${change.id}/submit`).set('Cookie', design).expect(201)).body;
    const asked = await ctx.prisma.approvalRequest.findUniqueOrThrow({ where: { id: beyond.requestId }, include: { steps: true } });
    expect([asked.ruleCode, asked.steps.map((s) => s.positionCode)]).toEqual(['DESIGN_CHANGE_BEYOND', ['HOME-BOD-01']]);
    await http().post(`/approvals/${beyond.requestId}/approve`).set('Cookie', boss).send({}).expect(200);
    expect((await http().get('/design-changes?project=12').set('Cookie', design).expect(200)).body[0]).toMatchObject({ status: 'APPROVED', drawings: [{ code: 'G01-KC-101', revision: 'B' }] });
    expect(await ctx.prisma.notification.count({ where: { userId: qsUser.id, link: `/thay-doi-thiet-ke?project=12&change=${change.id}` } })).toBe(1);
    await http().delete(`/design-changes/${change.id}`).set('Cookie', design).expect(409);

    // A larger change inside the appraisal climbs to the second tier.
    const big = (await http().post('/design-changes').set('Cookie', design).send({ projectCode: '12', title: 'Đổi cọc', costImpact: '-600000000' }).expect(201)).body;
    const bigSent = (await http().post(`/design-changes/${big.id}/submit`).set('Cookie', design).expect(201)).body;
    expect((await ctx.prisma.approvalStep.findMany({ where: { requestId: bigSent.requestId }, orderBy: { order: 'asc' } })).map((s) => s.positionCode)).toEqual(['HOME-PMO-01', 'HOME-BOD-01']);

    // TK-02: both revisions side by side, the impact taken from changes on the newer one.
    const cmp = (await http().get(`/drawings/compare?a=${b.id}&b=${a.id}`).set('Cookie', site).expect(200)).body;
    expect([cmp.older.revision, cmp.newer.revision, cmp.newer.note]).toEqual(['A', 'B', 'Tăng thép đài móng']);
    expect(cmp.impact).toEqual({ cost: '200000000', days: 3, changes: 1 });
    const other = await ctx.prisma.drawing.create({ data: { projectCode: '12', code: 'G01-KT-201', name: 'Mặt bằng', discipline: 'Kiến trúc', revision: 'A' } });
    await http().get(`/drawings/compare?a=${a.id}&b=${other.id}`).set('Cookie', site).expect(400);

    // HD-06: the appendix of the lot's contract, approved on Điều 4's variation line, then signed.
    const contract = await ctx.prisma.contract.create({ data: { projectCode: '12', lotCode: 'G01', number: 'HĐ-G01', name: 'Thi công', contractor: 'Nhà thầu A', value: '10000000000', appendixValue: '50000000', status: 'ACTIVE' } });
    await http().post('/contract-appendices').set('Cookie', design).send({ contractId: contract.id, number: 'PL01', value: '1' }).expect(403);
    const appendix = (await http().post('/contract-appendices').set('Cookie', qs).send({ contractId: contract.id, designChangeId: change.id, number: 'PL01', value: '200000000', content: 'Tăng thép' }).expect(201)).body;
    await http().post('/contract-appendices').set('Cookie', qs).send({ contractId: contract.id, designChangeId: change.id, number: 'PL02', value: '1' }).expect(409);
    await http().post('/contract-appendices').set('Cookie', qs).send({ contractId: contract.id, designChangeId: big.id, number: 'PL02', value: '1' }).expect(409);
    await http().patch(`/contract-appendices/${appendix.id}`).set('Cookie', qs).send({ content: 'Tăng thép đài móng' }).expect(200);
    const pl = (await http().post(`/contract-appendices/${appendix.id}/submit`).set('Cookie', qs).expect(201)).body;
    const plRequest = await ctx.prisma.approvalRequest.findUniqueOrThrow({ where: { id: pl.requestId }, include: { steps: { orderBy: { order: 'asc' } } } });
    expect([plRequest.ruleCode, Number(plRequest.percent), plRequest.steps.map((s) => s.positionCode)]).toEqual(['VARIATION', 2, ['HOME-PMO-01', 'HOME-BOD-01']]);
    await http().post(`/contract-appendices/${appendix.id}/sign`).set('Cookie', qs).send({ signedOn: '2026-11-19' }).expect(409);
    await http().post(`/approvals/${pl.requestId}/approve`).set('Cookie', head).send({}).expect(200);
    await http().post(`/approvals/${pl.requestId}/approve`).set('Cookie', boss).send({}).expect(200);
    expect((await http().get(`/contract-appendices?contract=${contract.id}`).set('Cookie', site).expect(200)).body).toMatchObject([{ status: 'APPROVED', designChange: { number: 1 } }]);

    await http().post(`/contract-appendices/${appendix.id}/sign`).set('Cookie', qs).send({ signedOn: '2026-11-19' }).expect(400);
    await http().post('/files').set('Cookie', qs).field('ownerType', 'appendix').field('ownerId', appendix.id).attach('file', Buffer.from('pl'), 'PL01.pdf').expect(201);
    expect((await http().post(`/contract-appendices/${appendix.id}/sign`).set('Cookie', qs).send({ signedOn: '2026-11-19' }).expect(201)).body).toMatchObject({ status: 'SIGNED', signedOn: '2026-11-19' });
    expect((await ctx.prisma.contract.findUniqueOrThrow({ where: { id: contract.id } })).appendixValue?.toFixed(0)).toBe('250000000');

    // TT-11 still holds: taking the appendix back may not leave the settlement above value plus appendices.
    await ctx.prisma.contract.update({ where: { id: contract.id }, data: { settledValue: '10200000000' } });
    await http().post(`/contract-appendices/${appendix.id}/unsign`).set('Cookie', qs).expect(409);
    await ctx.prisma.contract.update({ where: { id: contract.id }, data: { settledValue: null } });
    expect((await http().post(`/contract-appendices/${appendix.id}/unsign`).set('Cookie', qs).expect(201)).body.status).toBe('APPROVED');
    expect((await ctx.prisma.contract.findUniqueOrThrow({ where: { id: contract.id } })).appendixValue?.toFixed(0)).toBe('50000000');
  });
});
