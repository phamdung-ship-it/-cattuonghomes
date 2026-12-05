import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();

describe('legal matters (CTG One SCR-P05-06/07)', () => {
  it('keeps the loss tied to its basis, has the head approve the assessment and never rewrites the decision log', async () => {
    await ctx.prisma.legalEntity.create({ data: { code: 'CT', name: 'Công ty Cát Tường' } });
    const { cookie: legal } = await signInAs('phapche', ['HOME-ADM-02']);
    const { cookie: head } = await signInAs('truongphong', ['HOME-ADM-01']);
    const base = { matterKind: 'INSPECTION', title: 'Thanh tra thuế năm 2025', entityCode: 'CT', agency: 'Cục Thuế', receivedOn: '2026-11-02', kind: 'AUTHORITY', side: 'RESPONDENT', counterparty: 'Cục Thuế' };
    await http().post('/legal/matters').set('Cookie', legal).send({ ...base, exposureAmount: '500000000' }).expect(400);
    await http().post('/legal/matters').set('Cookie', legal).send({ ...base, matterStatus: 'CLOSED' }).expect(400);
    const m = (await http().post('/legal/matters').set('Cookie', legal).send({ ...base, summary: 'Rủi ro truy thu thuế GTGT', exposureAmount: '500000000', exposureBasis: 'Biên bản làm việc ngày 02/11' }).expect(201)).body;

    const list = (await http().get('/legal/matters').set('Cookie', legal).expect(200)).body.items;
    expect(list[0]).toMatchObject({ code: m.code, kindLabel: 'Thanh tra', statusLabel: 'Mới mở', assessmentStatus: 'DRAFT', exposure: '500000000' });

    await http().post(`/legal/matters/${m.id}/events`).set('Cookie', legal).send({ kind: 'HEARING', eventOn: '2026-11-03', description: 'Làm việc với đoàn', deadlineOn: '2026-12-01', legalDeadline: true }).expect(201);
    expect((await http().get('/legal/matters').set('Cookie', legal).expect(200)).body.items[0].milestone).toMatchObject({ on: '2026-12-01', legal: true });

    await http().post(`/legal/matters/${m.id}/assessment/submit`).set('Cookie', legal).expect(200);
    await http().post(`/legal/matters/${m.id}/assessment/approve`).set('Cookie', legal).expect(403);
    await http().post(`/legal/matters/${m.id}/assessment/approve`).set('Cookie', head).expect(200);

    const d = (await http().post(`/legal/matters/${m.id}/decisions`).set('Cookie', legal).send({ decidedOn: '2026-11-04', decision: 'Nộp bổ sung hồ sơ' }).expect(201)).body;
    await expect(ctx.prisma.legalCaseDecision.update({ where: { id: d.id }, data: { decision: 'Sửa' } })).rejects.toThrow();

    const ev = (await http().post(`/legal/matters/${m.id}/evidence`).set('Cookie', legal).send({ factSupported: 'Đã kê khai đúng hạn', relevance: 'DIRECT' }).expect(201)).body;
    await http().post(`/legal/matters/evidence/${ev.id}/verify`).set('Cookie', legal).expect(403);
    const one = (await http().get(`/legal/matters/${m.id}`).set('Cookie', legal).expect(200)).body;
    expect(one).toMatchObject({ full: true, assessmentStatus: 'APPROVED', decisions: [{ decision: 'Nộp bổ sung hồ sơ' }], parties: [{ role: 'AGENCY', name: 'Cục Thuế' }] });
  });
});
