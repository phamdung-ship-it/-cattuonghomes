import { randomUUID } from 'node:crypto';
import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();

async function asBuilt(project: string, lot: string, uploader: string) {
  const lotFolder = await ctx.prisma.dossierFolder.create({ data: { projectCode: project, name: `${lot} - Thi công`, fixed: false } });
  const folder = await ctx.prisma.dossierFolder.create({ data: { projectCode: project, parentId: lotFolder.id, code: '09', name: 'Bản vẽ hoàn công' } });
  await ctx.prisma.storedFile.create({ data: { ownerType: 'dossier', ownerId: folder.id, documentId: randomUUID(), version: 1, name: `HC-${lot}.pdf`, mime: 'application/pdf', size: 1, sha256: 'x', storageKey: randomUUID(), uploadedById: uploader } });
}

describe('final accounts, contractor ratings and infrastructure hand-over (TT-07, TT-08, HD-07, PL-07)', () => {
  it('settles a contract once gate C-10 is clear, closes it on approval, then settles the project', async () => {
    const { cookie: qs, user: qsUser } = await signInAs('qs', ['HOME-PMO-04']);
    const { cookie: fin } = await signInAs('ktt', ['HOME-FIN-01']);
    const { cookie: boss } = await signInAs('gd', ['HOME-BOD-01']);
    const { user: site } = await signInAs('gs', ['HOME-PMO-05']);

    await ctx.prisma.project.create({ data: { code: '12', name: 'Hồng Lĩnh', search: 'hong linh' } });
    await ctx.prisma.lot.create({ data: { projectCode: '12', code: 'G01', name: 'Thi công nhà A', startMonth: 1, endMonth: 12 } });
    const contract = await ctx.prisma.contract.create({ data: { projectCode: '12', lotCode: 'G01', number: 'HĐ-G01', name: 'Thi công', contractor: 'Nhà thầu A', value: '1000000000', paid: '80000000', status: 'ACTIVE', retentionRate: 5 } });
    const item = await ctx.prisma.contractItem.create({ data: { contractId: contract.id, code: 'BT-01', name: 'Bê tông', unit: 'm3', quantity: '1200', unitPrice: '1850000' } });
    await ctx.prisma.inspection.create({ data: { projectCode: '12', number: 1, lotCode: 'G01', location: 'Móng', activity: 'Bê tông', itemId: item.id, quantity: '50', status: 'PASSED', signedAt: new Date(), requestedById: site.id } });
    await ctx.prisma.inspection.create({ data: { projectCode: '12', number: 2, lotCode: 'G01', location: 'Cột', activity: 'Bê tông', status: 'FAILED', requestedById: site.id, ncrNumber: 'NCR-01', checkedAt: new Date() } });

    const draft = (await http().post(`/settlements/contract/${contract.id}`).set('Cookie', qs).send({ extraPenalty: '2500000' }).expect(201)).body;
    // 50 m3 × 1.850.000 = 92.500.000; less 2.500.000 penalty and 80.000.000 paid; 5% retention waits for the warranty.
    expect([draft.works, draft.penalty, draft.balance, draft.retention]).toEqual(['92500000', '2500000', '10000000', '4625000']);
    const blocked = await http().post(`/settlements/${draft.id}/submit`).set('Cookie', qs).expect(409);
    expect(blocked.body.message).toContain('phiếu không phù hợp');
    expect(blocked.body.message).toContain('bản vẽ hoàn công');
    expect((await http().get('/control/12/gates').set('Cookie', qs).expect(200)).body.gates.find((g: { code: string }) => g.code === 'C-10')).toMatchObject({ state: 'blocking', items: ['HĐ-G01'] });

    await ctx.prisma.inspection.updateMany({ where: { ncrNumber: 'NCR-01' }, data: { ncrClosedAt: new Date() } });
    await asBuilt('12', 'G01', qsUser.id);
    expect((await http().get(`/settlements/contract/${contract.id}`).set('Cookie', qs).expect(200)).body.blockers).toEqual([]);
    const sent = (await http().post(`/settlements/${draft.id}/submit`).set('Cookie', qs).expect(201)).body;
    expect((await ctx.prisma.approvalStep.findMany({ where: { requestId: sent.requestId }, orderBy: { order: 'asc' } })).map((s) => s.positionCode)).toEqual(['HOME-FIN-01', 'HOME-BOD-01']);
    await http().post(`/settlements/contract/${contract.id}`).set('Cookie', qs).send({}).expect(409);

    // The whole project cannot be settled while a contract is still open.
    await http().post('/settlements/project/12').set('Cookie', qs).send({}).expect(201);
    expect((await http().post('/settlements/project/12/submit').set('Cookie', qs).expect(409)).body.message).toContain('HĐ-G01');

    for (const who of [fin, boss]) await http().post(`/approvals/${sent.requestId}/approve`).set('Cookie', who).send({}).expect(200);
    expect(await ctx.prisma.contract.findUniqueOrThrow({ where: { id: contract.id } })).toMatchObject({ status: 'CLOSED' });
    expect((await ctx.prisma.contract.findUniqueOrThrow({ where: { id: contract.id } })).settledValue?.toFixed(0)).toBe('90000000');

    const project = (await http().post('/settlements/project/12').set('Cookie', qs).send({ note: 'Quyết toán vốn' }).expect(201)).body;
    expect([project.contracts, project.total]).toEqual(['90000000', '90000000']);
    const projectSent = (await http().post('/settlements/project/12/submit').set('Cookie', qs).expect(201)).body;
    expect(projectSent.status).toBe('PENDING');
  });

  it('scores a contractor from its record and freezes the quarter once confirmed', async () => {
    const { cookie: qs } = await signInAs('qs', ['HOME-PMO-04']);
    const { user: site } = await signInAs('gs', ['HOME-PMO-05']);
    await ctx.prisma.project.create({ data: { code: '12', name: 'Hồng Lĩnh', search: 'hong linh' } });
    await ctx.prisma.lot.create({ data: { projectCode: '12', code: 'G01', name: 'Thi công nhà A', startMonth: 1, endMonth: 12 } });
    await ctx.prisma.contract.create({ data: { projectCode: '12', lotCode: 'G01', number: 'HĐ-G01', name: 'Thi công', contractor: 'Nhà thầu A', value: '1000000000', status: 'ACTIVE' } });
    // Due 01/10/2026, finished 31/10: 30 days behind; one severe nonconformity, closed after its due date.
    await ctx.prisma.scheduleTask.create({ data: { projectCode: '12', track: 'CONSTRUCTION', name: 'Móng nhà A', lotCode: 'G01', endsOn: new Date('2026-10-01'), actualFinish: new Date('2026-10-31') } });
    await ctx.prisma.inspection.create({ data: { projectCode: '12', number: 1, lotCode: 'G01', location: 'Móng', activity: 'Cốt thép', status: 'FAILED', requestedById: site.id, ncrNumber: 'NCR-01', ncrSevere: true, checkedAt: new Date('2026-10-05'), ncrDue: new Date('2026-10-10'), ncrClosedAt: new Date('2026-10-20') } });

    const list = (await http().get('/contractor-ratings?project=12&period=2026-Q3').set('Cookie', qs).expect(200)).body;
    expect(list.rows).toMatchObject([{ contractor: 'Nhà thầu A', figures: { slipDays: 30, ncrs: 1, severe: 1, lateFixes: 1 }, points: { schedule: 30, quality: 20, fixing: 12, safety: 15 }, score: 77, grade: 'Khá', confirmed: null }]);
    await http().post('/contractor-ratings/confirm').set('Cookie', qs).send({ projectCode: '12', period: '2026-Q3', contractor: 'Nhà thầu A' }).expect(201);
    await http().post('/contractor-ratings/confirm').set('Cookie', qs).send({ projectCode: '12', period: '2026-Q3', contractor: 'Nhà thầu A' }).expect(409);
    expect((await http().get('/contractor-ratings?project=12&period=2026-Q3').set('Cookie', qs).expect(200)).body.rows[0].confirmed).toMatchObject({ score: 77, grade: 'Khá' });
  });

  it('hands infrastructure to the authority only with as-built papers and signed minutes', async () => {
    const { cookie: legal, user: legalUser } = await signInAs('pl', ['HOME-PMO-02']);
    const { cookie: head } = await signInAs('tp', ['HOME-PMO-01']);
    const { cookie: boss } = await signInAs('gd', ['HOME-BOD-01']);
    await ctx.prisma.project.create({ data: { code: '12', name: 'Hồng Lĩnh', search: 'hong linh' } });
    for (const code of ['G07', 'G08']) await ctx.prisma.lot.create({ data: { projectCode: '12', code, name: `Hạ tầng ${code}`, startMonth: 1, endMonth: 12 } });

    const h = (await http().post('/infra-handovers').set('Cookie', legal).send({ projectCode: '12', title: 'Đường nội bộ và điện', lotCodes: ['G07', 'G08'], recipient: 'UBND xã Yên Trung' }).expect(201)).body;
    expect((await http().post(`/infra-handovers/${h.id}/submit`).set('Cookie', legal).expect(409)).body.message).toContain('G07, G08');
    await asBuilt('12', 'G07', legalUser.id);
    await asBuilt('12', 'G08', legalUser.id);
    expect((await http().get('/infra-handovers/papers?project=12&lots=G07,G08').set('Cookie', legal).expect(200)).body.map((p: { name: string }) => p.name)).toEqual(['HC-G07.pdf', 'HC-G08.pdf']);
    const sent = (await http().post(`/infra-handovers/${h.id}/submit`).set('Cookie', legal).expect(201)).body;
    expect(sent.papers).toHaveLength(2);
    await http().post(`/infra-handovers/${h.id}/handed`).set('Cookie', legal).send({ handedOn: '2026-12-01' }).expect(409);
    for (const who of [head, boss]) await http().post(`/approvals/${sent.requestId}/approve`).set('Cookie', who).send({}).expect(200);
    await http().post(`/infra-handovers/${h.id}/handed`).set('Cookie', legal).send({ handedOn: '2026-12-01' }).expect(400);
    await http().post('/files').set('Cookie', legal).field('ownerType', 'infra-handover').field('ownerId', h.id).attach('file', Buffer.from('bb'), 'BB.pdf').expect(201);
    expect((await http().post(`/infra-handovers/${h.id}/handed`).set('Cookie', legal).send({ handedOn: '2026-12-01' }).expect(201)).body.handedOn).toBe('2026-12-01');
  });
});
