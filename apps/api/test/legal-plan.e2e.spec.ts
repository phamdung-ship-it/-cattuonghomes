import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();

async function project() {
  await ctx.prisma.project.create({ data: { code: '08', name: 'Đại Hưng Phát', search: 'dai hung phat' } });
  await ctx.prisma.legalProcedure.deleteMany({ where: { code: 'TT-GIAODAT' } });
  await ctx.prisma.legalProcedure.create({ data: { code: 'TT-GIAODAT', name: 'Giao đất', authority: 'UBND tỉnh', statutoryDays: 20, papers: [{ name: 'Đơn xin giao đất', kind: 'DRAFT', required: true, basis: 'Luật Đất đai' }, { name: 'Quyết định giao đất', kind: 'RESULT', required: true }], documents: ['Đơn xin giao đất', 'Quyết định giao đất'] } });
}

describe('legal plan (SCR-T5-22…24)', () => {
  it('plans steps along dependencies, freezes the baseline and tracks papers, extensions and causes', async () => {
    await project();
    const { cookie: legal } = await signInAs('phaply', ['HOME-PMO-02']);
    const { cookie: head } = await signInAs('truongphong', ['HOME-PMO-01']);
    const { cookie: site } = await signInAs('giamsat', ['HOME-PMO-05']);

    await http().post('/projects/08/legal-plan/steps').set('Cookie', site).send({ name: 'Đo đạc', phase: 'GD2' }).expect(403);
    const a = (await http().post('/projects/08/legal-plan/steps').set('Cookie', legal).send({ name: 'Đo đạc', phase: 'GD2', prepDays: 5, procDays: 10 }).expect(201)).body.id;
    const b = (await http().post('/projects/08/legal-plan/steps').set('Cookie', legal).send({ name: 'Giao đất', phase: 'GD2', procedureCode: 'TT-GIAODAT', deps: [a] }).expect(201)).body.id;
    await http().patch(`/projects/08/legal-plan/steps/${a}`).set('Cookie', legal).send({ deps: [b] }).expect(400);

    await http().post('/projects/08/legal-plan/schedule').set('Cookie', legal).send({ mode: 'PLAN' }).expect(400);
    expect((await http().post('/projects/08/legal-plan/schedule').set('Cookie', legal).send({ mode: 'PLAN', start: '2026-01-05' }).expect(201)).body.moved).toBe(2);
    await http().post('/projects/08/legal-plan/schedule').set('Cookie', legal).send({ mode: 'BASELINE' }).expect(403);
    await http().post('/projects/08/legal-plan/schedule').set('Cookie', head).send({ mode: 'BASELINE' }).expect(201);

    const plan = (await http().get('/projects/08/legal-plan').set('Cookie', site).expect(200)).body;
    const [sa, sb] = [plan.steps.find((s: { id: string }) => s.id === a), plan.steps.find((s: { id: string }) => s.id === b)];
    expect(sa).toMatchObject({ planStart: '2026-01-05', planSubmit: '2026-01-10', planEnd: '2026-01-20', baselineEnd: '2026-01-20', lateKind: 'OVERDUE' });
    // From the template: working days, the authority's 20 days and its two papers.
    expect(sb).toMatchObject({ planStart: '2026-01-21', workdays: true, agency: 'UBND tỉnh', reqN: 2, reqOk: 0 });
    expect(plan.items.filter((i: { stepId: string }) => i.stepId === b).map((i: { name: string; state: string }) => i.name)).toEqual(['Đơn xin giao đất', 'Quyết định giao đất']);

    const item = plan.items.find((i: { stepId: string }) => i.stepId === b);
    await http().post(`/projects/08/legal-plan/items/${item.id}/done`).set('Cookie', legal).send({ done: true }).expect(201);
    await http().post(`/projects/08/legal-plan/steps/${b}/items`).set('Cookie', legal).send({ kind: 'INPUT', name: 'Bản đồ địa chính', supplement: true }).expect(400);
    await http().post(`/projects/08/legal-plan/steps/${b}/items`).set('Cookie', legal).send({ kind: 'INPUT', name: 'Bản đồ địa chính', supplement: true, reason: 'Sở yêu cầu bổ sung', requestedBy: 'Sở Nông nghiệp và Môi trường' }).expect(201);
    // Their «Danh mục hồ sơ» register: number, issuer, date and the form kept on file.
    const reg = (await http().post(`/projects/08/legal-plan/steps/${b}/items`).set('Cookie', legal).send({ kind: 'RESULT', name: 'Quyết định thu hồi đất', required: false }).expect(201)).body;
    await http().patch(`/projects/08/legal-plan/items/${reg.id}`).set('Cookie', legal).send({ paperForm: 'FAX' }).expect(400);
    await http().patch(`/projects/08/legal-plan/items/${reg.id}`).set('Cookie', legal).send({ docNumber: '125/QĐ-UBND', issuer: 'UBND huyện', issuedOn: '2026-05-04', paperForm: 'COPY', note: 'Bản sao công chứng' }).expect(200);
    const kept = (await http().get('/projects/08/legal-plan').set('Cookie', legal).expect(200)).body.items.find((i: { id: string }) => i.id === reg.id);
    expect(kept).toMatchObject({ docNumber: '125/QĐ-UBND', issuer: 'UBND huyện', issuedOn: '2026-05-04', paperForm: 'COPY', note: 'Bản sao công chứng' });
    await http().put('/projects/08/legal-plan/issues').set('Cookie', legal).send({ stepId: a, issueKind: 'CO_QUAN', issueText: 'Chờ UBND xã ký xác nhận' }).expect(200);

    const ov = (await http().get('/projects/08/legal-plan/overview').set('Cookie', site).expect(200)).body;
    expect(ov).toMatchObject({ total: 2, status: 'LATE', counts: { late: 2 } });
    expect(ov.causes).toEqual(expect.arrayContaining([{ kind: 'CO_QUAN', label: 'Chờ cơ quan giải quyết', n: 1, none: false }, { kind: 'NONE', label: 'Chưa ghi nguyên nhân', n: 2, none: true }]));
    expect(ov.blocked.steps[0]).toMatchObject({ id: a, down: 1 });

    const ext = (await http().post('/projects/08/legal-plan/extensions').set('Cookie', legal).send({ stepId: a, newDue: '2027-03-01', reason: 'Chờ cơ quan trả lời' }).expect(201)).body.id;
    await http().post('/projects/08/legal-plan/extensions').set('Cookie', legal).send({ stepId: a, newDue: '2027-03-02', reason: 'Lần nữa' }).expect(409);
    await http().post(`/projects/08/legal-plan/extensions/${ext}/decide`).set('Cookie', head).send({ approve: false }).expect(400);
    await http().post(`/projects/08/legal-plan/extensions/${ext}/decide`).set('Cookie', head).send({ approve: true }).expect(201);
    const after = (await http().get(`/projects/08/legal-plan/steps/${b}`).set('Cookie', site).expect(200)).body;
    expect(after.planStart).toBe('2027-03-02');
    expect(after.depSteps).toEqual([{ id: a, name: 'Đo đạc', status: 'TODO' }]);

    await http().patch(`/projects/08/legal-plan/steps/${a}`).set('Cookie', legal).send({ status: 'DONE' }).expect(200);
    await http().delete(`/projects/08/legal-plan/steps/${a}?reason=nhap%20nham`).set('Cookie', legal).expect(409);
    await http().delete(`/projects/08/legal-plan/steps/${b}`).set('Cookie', legal).expect(400);
    await http().delete(`/projects/08/legal-plan/steps/${b}?reason=nhap%20nham`).set('Cookie', legal).expect(200);
  });

  it('keeps the requester from deciding their own extension', async () => {
    await project();
    const { cookie: head } = await signInAs('truongphong', ['HOME-PMO-01']);
    const s = (await http().post('/projects/08/legal-plan/steps').set('Cookie', head).send({ name: 'Đo đạc', phase: 'GD2', planStart: '2026-01-01', planEnd: '2026-01-02' }).expect(201)).body.id;
    const e = (await http().post('/projects/08/legal-plan/extensions').set('Cookie', head).send({ stepId: s, newDue: '2026-02-01', reason: 'Chờ cơ quan' }).expect(201)).body.id;
    await http().post(`/projects/08/legal-plan/extensions/${e}/decide`).set('Cookie', head).send({ approve: true }).expect(403);
    await http().post(`/projects/08/legal-plan/extensions/${e}/withdraw`).set('Cookie', head).expect(201);
  });
});

describe('legal drafts (SCR-T5-25)', () => {
  it('drafts a step paper, counts the blanks, locks it when final and reopens it with a reason', async () => {
    await project();
    const { cookie: legal } = await signInAs('phaply', ['HOME-PMO-02']);
    const { cookie: site } = await signInAs('giamsat', ['HOME-PMO-05']);
    const s = (await http().post('/projects/08/legal-plan/steps').set('Cookie', legal).send({ name: 'Giao đất', phase: 'GD2', procedureCode: 'TT-GIAODAT' }).expect(201)).body.id;
    let list = (await http().get('/projects/08/legal-plan/drafts').set('Cookie', site).expect(200)).body;
    expect(list.pending.map((i: { name: string }) => i.name)).toEqual(['Đơn xin giao đất']);
    await http().post('/projects/08/legal-plan/drafts').set('Cookie', site).send({ itemId: list.pending[0].id }).expect(403);
    const id = (await http().post('/projects/08/legal-plan/drafts').set('Cookie', legal).send({ itemId: list.pending[0].id }).expect(201)).body.id;
    await http().patch(`/projects/08/legal-plan/drafts/${id}`).set('Cookie', legal).send({ body: 'Đề nghị giao [cần bổ sung: diện tích] m² tại [cần bổ sung: địa điểm].' }).expect(200);
    list = (await http().get('/projects/08/legal-plan/drafts').set('Cookie', site).expect(200)).body;
    expect(list.pending).toEqual([]);
    expect(list.drafts[0]).toMatchObject({ subject: 'Đơn xin giao đất', recipients: ['UBND tỉnh'], blanks: 2, stepId: s });
    await http().post(`/projects/08/legal-plan/drafts/${id}/finalize`).set('Cookie', legal).expect(201);
    await http().patch(`/projects/08/legal-plan/drafts/${id}`).set('Cookie', legal).send({ body: 'Sửa' }).expect(409);
    await http().post(`/projects/08/legal-plan/drafts/${id}/reopen`).set('Cookie', legal).expect(400);
    await http().post(`/projects/08/legal-plan/drafts/${id}/reopen?reason=sai%20dien%20tich`).set('Cookie', legal).expect(201);
    await http().delete(`/projects/08/legal-plan/drafts/${id}?reason=lap%20lai`).set('Cookie', legal).expect(200);
  });
});

describe('document register (SCR-CM-11)', () => {
  it('pages and filters the register, logs changes, and approves only by someone else', async () => {
    await project();
    const { cookie: legal } = await signInAs('phaply', ['HOME-PMO-02']);
    const { cookie: head } = await signInAs('truongphong', ['HOME-PMO-01']);
    const { cookie: site } = await signInAs('kinhdoanh', ['HOME-SAL-02']);

    await http().post('/projects/08/register').set('Cookie', site).send({ docType: 'LVB-QD', summary: 'Giao đất' }).expect(403);
    await http().post('/projects/08/register').set('Cookie', legal).send({ docType: 'LVB-XX', summary: 'Giao đất' }).expect(400);
    const one = (await http().post('/projects/08/register').set('Cookie', legal).send({ docType: 'LVB-QD', summary: 'Giao đất', number: '12/QĐ-UBND', issuedOn: '2026-03-01', issuer: 'UBND tỉnh Bắc Ninh' }).expect(201)).body;
    expect(one.code).toBe('VB-08-00001');
    await http().post('/projects/08/register').set('Cookie', legal).send({ docType: 'LVB-CV', summary: 'Đề nghị giao đất', unsigned: true, reliability: 'SUY_LUAN' }).expect(201);
    await ctx.prisma.lawDocument.deleteMany({ where: { number: '31/2013/QH13' } });
    await ctx.prisma.lawDocument.create({ data: { number: '31/2013/QH13', title: 'Luật Đất đai 2013', docType: 'LUAT', validTo: new Date('2024-08-01'), createdById: (await ctx.prisma.user.findFirstOrThrow()).id } });
    await http().put(`/projects/08/register/${one.id}/bases`).set('Cookie', legal).send({ bases: [{ lawNumber: '31/2013/QH13', article: 'Điều 52' }] }).expect(200);

    let page = (await http().get('/projects/08/register?size=1').set('Cookie', site).expect(200)).body;
    expect(page).toMatchObject({ total: 2, cards: { total: 2, approved: 0, withFile: 0, expiredBasis: 1 } });
    expect(page.items).toHaveLength(1);
    page = (await http().get('/projects/08/register?unsigned=true').set('Cookie', site).expect(200)).body;
    expect(page.items.map((d: { summary: string }) => d.summary)).toEqual(['Đề nghị giao đất']);
    page = (await http().get('/projects/08/register?q=12%2FQD').set('Cookie', site).expect(200)).body;
    expect(page.total).toBe(1);

    // «Cờ», «Tình trạng bản lưu», «Chỉ mục Trợ lý»: filters and the columns behind them.
    page = (await http().get('/projects/08/register?flag=EXPIRED_BASIS').set('Cookie', site).expect(200)).body;
    expect(page.items.map((d: { number: string }) => d.number)).toEqual(['12/QĐ-UBND']);
    expect((await http().get('/projects/08/register?flag=LOW_RELIABILITY,UNSIGNED').set('Cookie', site).expect(200)).body.items.map((d: { summary: string }) => d.summary)).toEqual(['Đề nghị giao đất']);
    expect((await http().get('/projects/08/register?copyKind=BAN_GOC').set('Cookie', site).expect(200)).body.total).toBe(0);
    expect((await http().get('/projects/08/register?copyKind=CHUA_CO').set('Cookie', site).expect(200)).body.total).toBe(2);
    await ctx.prisma.aiKnowledgeSource.deleteMany({ where: { ref: `doc:${one.id}` } });
    await ctx.prisma.aiKnowledgeSource.create({ data: { ref: `doc:${one.id}`, kind: 'PROJECT_DOC', title: 'Giao đất', projectCode: '08', status: 'LOADED' } });
    await ctx.prisma.projectDocumentLink.create({ data: { documentId: one.id, targetKind: 'REQUIRED_DOC', label: 'Quyết định giao đất', role: 'KET_QUA' } });
    page = (await http().get('/projects/08/register?indexed=true').set('Cookie', site).expect(200)).body;
    expect(page.items).toMatchObject([{ number: '12/QĐ-UBND', indexStatus: 'LOADED', requiredLines: ['Quyết định giao đất'], copyKind: 'CHUA_CO' }]);
    expect((await http().get('/projects/08/register?indexed=false').set('Cookie', site).expect(200)).body.items.map((d: { indexStatus: string | null }) => d.indexStatus)).toEqual([null]);

    await http().patch(`/projects/08/register/${one.id}`).set('Cookie', legal).send({ docStatus: 'Hết hạn', number: '12/QĐ-UBND' }).expect(200);
    await http().post(`/projects/08/register/${one.id}/submit`).set('Cookie', legal).expect(201);
    await http().patch(`/projects/08/register/${one.id}`).set('Cookie', legal).send({ summary: 'Sửa' }).expect(409);
    await http().post(`/projects/08/register/${one.id}/approve`).set('Cookie', legal).send({}).expect(403);
    await http().post(`/projects/08/register/${one.id}/approve`).set('Cookie', head).send({}).expect(201);

    const rev = (await http().post(`/projects/08/register/${one.id}/revise`).set('Cookie', legal).expect(201)).body;
    expect(rev.version).toBe(2);
    const detail = (await http().get(`/projects/08/register/${rev.id}`).set('Cookie', site).expect(200)).body;
    expect(detail.versions.map((v: { version: number; current: boolean }) => [v.version, v.current])).toEqual([[2, false], [1, true]]);
    expect(detail.bases[0]).toMatchObject({ lawNumber: '31/2013/QH13', valid: false });
    const first = (await http().get(`/projects/08/register/${one.id}`).set('Cookie', site).expect(200)).body;
    expect(first.changes.map((c: { field: string; after: string }) => [c.field, c.after])).toEqual([['Trạng thái văn bản', 'Hết hạn']]);
    await http().delete(`/projects/08/register/${one.id}`).set('Cookie', legal).expect(409);
  });
});
