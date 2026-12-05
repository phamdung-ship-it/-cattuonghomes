import { vnDay } from '../src/positions/positions';
import { addDays } from '../src/schedule/plan';
import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();
const today = vnDay(new Date());
const pdf = Buffer.from('%PDF-1.4 minutes');

describe('site, quality and payment (spec 6.2, 6.4, 6.5, 6.7, 8.2)', () => {
  let contractId: string;
  beforeEach(async () => {
    await ctx.prisma.project.create({ data: { code: '08', name: 'Đại Hưng Phát', search: 'dai hung phat' } });
    await ctx.prisma.lot.create({ data: { projectCode: '08', code: 'G07', name: 'Hạ tầng kỹ thuật', startMonth: 2, endMonth: 46, startOrderedOn: new Date(addDays(today, -10)) } });
    const c = await ctx.prisma.contract.create({
      data: { projectCode: '08', lotCode: 'G07', number: 'HĐ-G07', name: 'Thi công hạ tầng', contractor: 'Nhà thầu A', value: '1000000000', status: 'ACTIVE', signedOn: new Date(today), advanceRate: 15, recoveryRate: 20, retentionRate: 5, maxPayRate: 95, bonds: { create: [{ kind: 'PERFORMANCE', expiresOn: new Date(addDays(today, 200)) }] } },
    });
    contractId = c.id;
  });

  it('logs the day, gates acceptance, counts signed quantity and pays it by spec 7.3', async () => {
    const { cookie: site } = await signInAs('gs', ['HOME-PMO-06']);
    const { cookie: chief } = await signInAs('gst', ['HOME-PMO-05']);
    const { cookie: qs } = await signInAs('qs', ['HOME-PMO-04']);
    const { cookie: head } = await signInAs('tp', ['HOME-PMO-01']);

    const item = (await http().post(`/payments/${contractId}/items`).set('Cookie', qs).send({ code: 'DN-01', name: 'Đào nền đường', unit: 'm3', quantity: '1000', unitPrice: '100000' }).expect(201)).body;
    await http().post(`/payments/${contractId}/items`).set('Cookie', site).send({ code: 'X', name: 'X', unit: 'm', quantity: '1', unitPrice: '1' }).expect(403);

    // NK-01 / NK-02: the lot is under way, so until it logs it shows as missing; the reporter cannot confirm his own line.
    expect((await http().get('/site-logs?project=08').set('Cookie', site).expect(200)).body.missing).toEqual([{ code: 'G07', name: 'Hạ tầng kỹ thuật' }]);
    const log = (await http().post('/site-logs').set('Cookie', site).send({ projectCode: '08', lotCode: 'G07', weather: 'Nắng', itemId: item.id, quantity: '420', labour: 18 }).expect(201)).body;
    expect(log).toMatchObject({ activity: 'Đào nền đường', unit: 'm3', status: 'SUBMITTED' });
    await http().post('/site-logs').set('Cookie', site).send({ projectCode: '08', lotCode: 'G07', activity: 'Đào', on: addDays(today, 1) }).expect(400);
    expect((await http().get('/site-logs/days?project=08').set('Cookie', site).expect(200)).body).toEqual([expect.objectContaining({ on: today, weather: 'Nắng', engineers: null, workers: 18, photos: 0 })]);
    await http().post(`/site-logs/${log.id}/confirm`).set('Cookie', site).send({}).expect(403);
    expect((await http().post(`/site-logs/${log.id}/confirm`).set('Cookie', chief).send({ confirmedQuantity: '400' }).expect(201)).body).toMatchObject({ status: 'CONFIRMED', confirmedQuantity: '400' });

    // Gate C-06: only a released drawing may be picked; releasing needs its file.
    const dwg = (await http().post('/drawings').set('Cookie', head).send({ projectCode: '08', lotCode: 'G07', code: 'G07-HT-01', revision: 'A', name: 'Mặt bằng đường', discipline: 'Hạ tầng' }).expect(201)).body;
    await http().post(`/drawings/${dwg.id}/status`).set('Cookie', head).send({ status: 'ISSUED' }).expect(400);
    await http().post('/inspections').set('Cookie', site).send({ projectCode: '08', lotCode: 'G07', location: 'Km0+100', itemId: item.id, quantity: '600', drawingId: dwg.id }).expect(400);
    await http().post('/files').set('Cookie', head).field('ownerType', 'drawing').field('ownerId', dwg.id).attach('file', pdf, 'G07-HT-01.pdf').expect(201);
    await http().post(`/drawings/${dwg.id}/status`).set('Cookie', head).send({ status: 'ISSUED' }).expect(201);

    const first = (await http().post('/inspections').set('Cookie', site).send({ projectCode: '08', lotCode: 'G07', location: 'Km0+100', itemId: item.id, quantity: '600', drawingId: dwg.id }).expect(201)).body;
    // Gate C-02: the first request at that place is not checked yet.
    const blocked = await http().post('/inspections').set('Cookie', site).send({ projectCode: '08', lotCode: 'G07', location: 'km0+100', activity: 'Lu lèn' }).expect(409);
    expect(blocked.body.message).toContain('chưa được kiểm tra');
    // The site asks Trưởng phòng QLDA for the exception; the request is made once she approves.
    expect((await http().post('/inspections').set('Cookie', site).send({ projectCode: '08', lotCode: 'G07', location: 'Km0+100', activity: 'Đắp cát', override: 'Gấp' }).expect(201)).body).toEqual({ pending: true });
    const asked = await ctx.prisma.approvalRequest.findFirstOrThrow({ where: { ruleCode: 'INSPECTION_OVERRIDE' } });
    await http().post(`/approvals/${asked.id}/approve`).set('Cookie', head).send({}).expect(200);
    const excepted = await ctx.prisma.inspection.findFirstOrThrow({ where: { activity: 'Đắp cát' } });
    expect(excepted.override).toContain('Gấp');
    await ctx.prisma.inspection.delete({ where: { id: excepted.id } });
    const forced = (await http().post('/inspections').set('Cookie', head).send({ projectCode: '08', lotCode: 'G07', location: 'Km0+100', activity: 'Lu lèn', override: 'Mưa sắp tới' }).expect(201)).body;
    expect(forced.override).toContain('Mưa sắp tới');

    await http().post(`/inspections/${first.id}/result`).set('Cookie', site).send({ status: 'PASSED' }).expect(201);
    // C-03: minutes count only once signed with the file; the requester cannot sign his own request.
    await http().post(`/inspections/${first.id}/sign`).set('Cookie', chief).expect(400);
    await http().post('/files').set('Cookie', site).field('ownerType', 'inspection').field('ownerId', first.id).attach('file', pdf, 'BB-001.pdf').expect(201);
    await http().post(`/inspections/${first.id}/sign`).set('Cookie', chief).expect(201);

    // CL-03: a failed check raises its nonconformity, which then blocks the place.
    const failed = (await http().post(`/inspections/${forced.id}/result`).set('Cookie', site).send({ status: 'FAILED', result: 'Độ chặt chưa đạt', severe: true }).expect(201)).body;
    expect(failed).toMatchObject({ ncrNumber: 'KPH-001', ncrSevere: true });
    expect((await http().get('/inspections/check?project=08&lot=G07&location=Km0%2B100').set('Cookie', site).expect(200)).body).toEqual(['Còn phiếu không phù hợp KPH-001 mở tại vị trí này']);

    // C-04: a request past the ceiling cannot be signed.
    const over = (await http().post('/inspections').set('Cookie', site).send({ projectCode: '08', lotCode: 'G07', location: 'Km0+200', itemId: item.id, quantity: '500' }).expect(201)).body;
    await http().post(`/inspections/${over.id}/result`).set('Cookie', site).send({ status: 'PASSED' }).expect(201);
    await http().post('/files').set('Cookie', site).field('ownerType', 'inspection').field('ownerId', over.id).attach('file', pdf, 'BB-003.pdf').expect(201);
    expect((await http().post(`/inspections/${over.id}/sign`).set('Cookie', chief).expect(409)).body.message).toContain('vượt khối lượng hợp đồng');

    // TT-02: 600 m3 × 100.000 = 60 tr; D = 20% (capped by the 150 tr advance), E = 5%.
    const book = (await http().get(`/payments/${contractId}`).set('Cookie', qs).expect(200)).body;
    expect(book.items[0]).toMatchObject({ accepted: '600', used: 0.6, state: 'ok' });
    const claim = (await http().post(`/payments/${contractId}/claims`).set('Cookie', qs).send({}).expect(201)).body;
    expect(claim).toMatchObject({ number: 1, completed: '60000000', previous: '0', current: '60000000', recovery: '12000000', retention: '3000000', requested: '45000000', status: 'SUBMITTED' });
    await http().post(`/payments/${contractId}/claims`).set('Cookie', qs).send({}).expect(409);
    await http().post(`/payments/claims/${claim.id}/approve`).set('Cookie', qs).expect(409);
    await http().post(`/payments/claims/${claim.id}/confirm`).set('Cookie', chief).expect(201);
    expect((await http().post(`/payments/claims/${claim.id}/approve`).set('Cookie', qs).expect(201)).body.status).toBe('APPROVED');
    // Nothing new signed since: no second claim.
    await http().post(`/payments/${contractId}/claims`).set('Cookie', qs).send({}).expect(400);

    const gates = (await http().get('/control/08/gates').set('Cookie', site).expect(200)).body;
    expect(gates.gates).toHaveLength(10);
    expect(gates.gates.find((g: { code: string }) => g.code === 'C-02')).toMatchObject({ state: 'blocking', count: 1 });
    expect(gates.gates.find((g: { code: string }) => g.code === 'C-03')).toMatchObject({ count: 1 });
    expect(gates.exceptions).toEqual([expect.objectContaining({ gate: 'C-02', what: 'Yêu cầu nghiệm thu số 2' })]);
  });

  it('numbers a bill line left blank, tells the supervisor, reads one place however it is typed, signs with a filed paper', async () => {
    const { cookie: site } = await signInAs('gs', ['HOME-PMO-06']);
    const { cookie: chief, user: chiefUser } = await signInAs('gst', ['HOME-PMO-05']);
    const { cookie: qs } = await signInAs('qs', ['HOME-PMO-04']);

    const item = (await http().post(`/payments/${contractId}/items`).set('Cookie', qs).send({ name: 'Bê tông móng', unit: 'm³', quantity: '1200', unitPrice: '1850000' }).expect(201)).body;
    expect(item.code).toBe('CV-001');

    await http().post('/site-logs').set('Cookie', site).send({ projectCode: '08', lotCode: 'G07', location: 'Tháp A · Móng trục 1–5', itemId: item.id, quantity: '45' }).expect(201);
    expect(await ctx.prisma.notification.count({ where: { userId: chiefUser.id, title: { contains: 'chờ xác nhận' } } })).toBe(1);
    expect((await http().get('/site-logs/places?project=08&lot=G07').set('Cookie', site).expect(200)).body.used).toEqual(['Tháp A · Móng trục 1–5']);

    const req = (await http().post('/inspections').set('Cookie', site).send({ projectCode: '08', lotCode: 'G07', location: 'Tháp A · Móng trục 1–5', itemId: item.id, quantity: '45' }).expect(201)).body;
    expect(await ctx.prisma.notification.count({ where: { userId: chiefUser.id, title: { contains: 'chờ kiểm tra' } } })).toBe(1);
    await http().post(`/inspections/${req.id}/result`).set('Cookie', chief).send({ status: 'FAILED', result: 'Sai cốt đai' }).expect(201);
    // Another dash, no accents, spaces around it: still the same place, still blocked.
    expect((await http().get(`/inspections/check?project=08&lot=G07&location=${encodeURIComponent('thap a · mong truc 1 - 5')}`).set('Cookie', site).expect(200)).body).toEqual(['Còn phiếu không phù hợp KPH-001 mở tại vị trí này']);

    // The minutes came in through the inbox: picked from the dossier, not uploaded again.
    const ok = (await http().post('/inspections').set('Cookie', site).send({ projectCode: '08', lotCode: 'G07', location: 'Tháp B · Móng', itemId: item.id, quantity: '30' }).expect(201)).body;
    await http().post(`/inspections/${ok.id}/result`).set('Cookie', chief).send({ status: 'PASSED' }).expect(201);
    const folder = (await http().get('/dossier/08').set('Cookie', chief).expect(200)).body.folders.find((f: { code: string; parentId: string | null }) => f.code === '00' && !f.parentId);
    const filed = (await http().post('/files').set('Cookie', chief).field('ownerType', 'dossier').field('ownerId', folder.id).attach('file', pdf, 'BB-nghiem-thu-G07.pdf').expect(201)).body;
    await ctx.prisma.intakeItem.updateMany({ where: { documentId: filed.documentId }, data: { status: 'FILED', docType: 'ACCEPTANCE', result: { filed: { lotCode: 'G07' } } } });
    const papers = (await http().get(`/inspections/${ok.id}/papers`).set('Cookie', site).expect(200)).body;
    expect(papers).toEqual([{ id: filed.id, name: 'BB-nghiem-thu-G07.pdf' }]);
    await http().post(`/inspections/${ok.id}/papers/${filed.id}`).set('Cookie', site).expect(201);
    await http().post(`/inspections/${ok.id}/sign`).set('Cookie', chief).expect(201);
  });

  it('fills the paper form of the day and picks its machines from «Máy thi công» (L34)', async () => {
    const { cookie: site } = await signInAs('gs', ['HOME-PMO-06']);
    const { cookie: head } = await signInAs('tp', ['HOME-PMO-01']);
    const base = { projectCode: '08', lotCode: 'G07', activity: 'Đổ bê tông móng M1' };

    // An empty catalogue still lets the site name a machine.
    const typed = (await http().post('/site-logs').set('Cookie', site).send({ ...base, equipment: [{ name: 'Máy khoan', quantity: 1, unit: 'chiếc' }] }).expect(201)).body;
    expect(typed).toMatchObject({ machines: '1 Máy khoan', equipment: [{ machineCode: null, name: 'Máy khoan', quantity: 1, unit: 'chiếc' }] });

    await http().post('/site-machines').set('Cookie', site).send({ code: 'MBB', name: 'Máy bơm bê tông' }).expect(403);
    await http().post('/site-machines').set('Cookie', head).send({ code: 'MBB', name: 'Máy bơm bê tông', unit: 'xe' }).expect(201);
    await http().post('/site-machines').set('Cookie', head).send({ code: 'MDD', name: 'Máy đầm dùi' }).expect(201);
    await http().post('/site-machines').set('Cookie', head).send({ code: 'MDD', name: 'Trùng' }).expect(409);
    await http().patch('/site-machines/MDD').set('Cookie', head).send({ sortOrder: 2 }).expect(200);
    expect((await http().get('/site-machines?active=true').set('Cookie', site).expect(200)).body).toMatchObject({ total: 2, items: [{ code: 'MBB' }, { code: 'MDD', unit: 'chiếc' }] });

    // Once there is a list, a typed or unknown machine is refused.
    await http().post('/site-logs').set('Cookie', site).send({ ...base, equipment: [{ name: 'Máy khoan', quantity: 1 }] }).expect(400);
    await http().post('/site-logs').set('Cookie', site).send({ ...base, equipment: [{ machineCode: 'XX', quantity: 1 }] }).expect(400);
    await http().post('/site-logs').set('Cookie', site).send({ ...base, ratings: { safety: 'OK' } }).expect(400);

    const log = (await http().post('/site-logs').set('Cookie', site).send({
      ...base, weather: 'Mưa', engineers: 3, workers: 25,
      equipment: [{ machineCode: 'MBB', quantity: 1, name: 'ignored', unit: 'ignored' }, { machineCode: 'MDD', quantity: 4 }],
      progress: 'Đổ bê tông móng M1 trục 1–3\nĐạt 60% kế hoạch tuần', acceptedWork: 'Cốt thép móng M1', samples: '6 mẫu bê tông', materialsAccepted: 'Thép D16 Hoà Phát', stageAccepted: '',
      ratings: { method: 'GOOD', materials: 'GOOD', quality: 'FAIR', progress: 'POOR', environment: 'FAIR', safety: 'GOOD' }, note: 'Mưa chiều, dừng đổ 1 giờ',
    }).expect(201)).body;
    expect(log).toMatchObject({
      weather: 'Mưa', engineers: 3, workers: 25, labour: 25, machines: '1 Máy bơm bê tông, 4 Máy đầm dùi',
      equipment: [{ machineCode: 'MBB', name: 'Máy bơm bê tông', quantity: 1, unit: 'xe' }, { machineCode: 'MDD', name: 'Máy đầm dùi', quantity: 4, unit: 'chiếc' }],
      progress: 'Đổ bê tông móng M1 trục 1–3\nĐạt 60% kế hoạch tuần', acceptedWork: 'Cốt thép móng M1', samples: '6 mẫu bê tông', materialsAccepted: 'Thép D16 Hoà Phát',
      ratings: { method: 'GOOD', materials: 'GOOD', quality: 'FAIR', progress: 'POOR', environment: 'FAIR', safety: 'GOOD' },
    });
    // An older screen's head count is the workers.
    await http().post('/site-logs').set('Cookie', site).send({ ...base, labour: 5 }).expect(201);
    expect((await http().get('/site-logs/days?project=08').set('Cookie', site).expect(200)).body).toEqual([expect.objectContaining({ on: today, engineers: 3, workers: 30 })]);
    await http().delete('/site-machines/MDD').set('Cookie', head).expect(200);
  });

  it('keeps the risk register and lists the Khối views', async () => {
    const { cookie: head } = await signInAs('tp', ['HOME-PMO-01']);
    const { cookie: site } = await signInAs('gs', ['HOME-PMO-06']);
    await http().post('/risks').set('Cookie', site).send({ projectCode: '08', title: 'X' }).expect(403);
    const r = (await http().post('/risks').set('Cookie', head).send({ projectCode: '08', title: 'Chọn thầu chậm', level: 'HIGH', ownerPosition: 'HOME-PMO-04' }).expect(201)).body;
    await http().patch(`/risks/${r.id}`).set('Cookie', head).send({ status: 'CLOSED' }).expect(200);
    expect((await http().get('/risks?project=08').set('Cookie', site).expect(200)).body.risks).toEqual([expect.objectContaining({ title: 'Chọn thầu chậm', status: 'CLOSED' })]);
    // A risk tied to a live signal takes its level from the data; a hot signal with no risk watching it is suggested.
    const watch = (await http().post('/risks').set('Cookie', head).send({ projectCode: '08', title: 'Pháp lý chậm', level: 'HIGH', indicator: 'legal_overdue' }).expect(201)).body;
    const live = (await http().get('/risks?project=08').set('Cookie', site).expect(200)).body;
    expect(live.risks.find((x: { id: string }) => x.id === watch.id)).toMatchObject({ level: 'LOW', live: { note: 'Không có bước quá hạn' } });
    expect(live.signals).toHaveLength(5);
    await http().post(`/risks/${watch.id}/confirm`).set('Cookie', site).expect(403);
    await http().post(`/risks/${watch.id}/confirm`).set('Cookie', head).expect(200);

    await ctx.prisma.scheduleTask.create({ data: { projectCode: '08', track: 'LEGAL', name: 'Soạn hồ sơ', ownerPosition: 'HOME-PMO-02', aiStaff: 'HOME-AI-07 Chuyên viên pháp lý dự án số', doer: 'Nhân sự số', endsOn: new Date(addDays(today, 5)) } });
    const load = (await http().get('/khoi/workload').set('Cookie', head).expect(200)).body;
    expect(load.rows.find((x: { code: string }) => x.code === 'HOME-PMO-02')).toMatchObject({ open: 1, soon: 1, rating: 'vacant' });
    const assign = (await http().get('/khoi/assignments').set('Cookie', head).expect(200)).body;
    expect(assign.rows.find((x: { code: string }) => x.code === 'HOME-PMO-02').cells['08'].state).toBe('missing');
    expect(assign.rows.find((x: { code: string }) => x.code === 'HOME-PMO-01').cells['08'].state).toBe('all');
    expect(assign.holdings.find((h: { seat: string }) => h.seat === 'HOME-PMO-01')).toMatchObject({ state: 'active', endsOn: null });
    expect(assign.rows.find((x: { code: string }) => x.code === 'Nhà thầu')).toMatchObject({ external: true, cells: { '08': expect.objectContaining({ lots: ['G07'] }) } });
    const staff = (await http().get('/digital-staff').set('Cookie', head).expect(200)).body;
    expect(staff.rows.find((x: { code: string }) => x.code === 'HOME-AI-07')).toMatchObject({ lines: 1, whole: 1, projects: ['08'] });
    expect(staff).toMatchObject({ waiting: 0, unchangedRate: null });
  });
});
