import { vnDay } from '../src/positions/positions';
import { addDays } from '../src/schedule/plan';
import { warrantyEnd } from '../src/site/warranty.controller';
import { weekOf } from '../src/site/safety.controller';
import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();
const today = vnDay(new Date());
const pdf = Buffer.from('%PDF-1.4 certificate');

describe('quality, safety and records (spec 6.5: CL-05, CL-07, CL-09, CL-10)', () => {
  beforeEach(async () => {
    await ctx.prisma.project.create({ data: { code: '08', name: 'Đại Hưng Phát', search: 'dai hung phat' } });
    await ctx.prisma.lot.create({ data: { projectCode: '08', code: 'G07', name: 'Hạ tầng kỹ thuật', startMonth: 2, endMonth: 46, startOrderedOn: new Date(addDays(today, -30)) } });
    await ctx.prisma.lot.create({ data: { projectCode: '08', code: 'G09', name: 'Nhà ở', startMonth: 10, endMonth: 46 } });
  });

  it('CL-05: computes the samples a delivery needs and flags a failed one to the supervisor', async () => {
    const { cookie: site } = await signInAs('gs', ['HOME-PMO-06']);
    const { cookie: chief, user: chiefUser } = await signInAs('gst', ['HOME-PMO-05']);
    const { cookie: clerk } = await signInAs('vt', []);

    await http().post('/materials').set('Cookie', clerk).send({ projectCode: '08', lotCode: 'G07', material: 'BT', quantity: '250', supplier: 'Bê tông A', deliveredOn: today }).expect(403);
    const m = (await http().post('/materials').set('Cookie', site).send({ projectCode: '08', lotCode: 'G07', material: 'BT', quantity: '250', supplier: 'Bê tông A', deliveredOn: today, samplesTaken: 2 }).expect(201)).body;
    expect(m).toMatchObject({ number: 1, unit: 'm³', status: 'PENDING' });
    let row = (await http().get('/materials?project=08').set('Cookie', site).expect(200)).body[0];
    expect(row).toMatchObject({ needed: 3, failed: false });

    // Under-sampled, then without the certificate, it cannot be confirmed; the recorder cannot confirm his own.
    await http().post(`/materials/${m.id}/confirm`).set('Cookie', site).expect(403);
    expect((await http().post(`/materials/${m.id}/confirm`).set('Cookie', chief).expect(409)).body.message).toContain('Cần lấy 3 tổ mẫu');
    await http().patch(`/materials/${m.id}`).set('Cookie', site).send({ samplesTaken: 3, samplesPassed: 2, samplesFailed: 1 }).expect(200);
    row = (await http().get('/materials?project=08').set('Cookie', site).expect(200)).body[0];
    expect(row.failed).toBe(true);
    const bell = await ctx.prisma.notification.findMany({ where: { userId: chiefUser.id } });
    expect(bell.some((n) => n.title.includes('1 tổ mẫu không đạt'))).toBe(true);
    expect((await http().post(`/materials/${m.id}/confirm`).set('Cookie', chief).expect(409)).body.message).toContain('mẫu không đạt');
    await http().post(`/materials/${m.id}/return`).set('Cookie', chief).send({ reason: 'Mẫu nén 7 ngày không đạt' }).expect(201);

    await http().patch(`/materials/${m.id}`).set('Cookie', site).send({ samplesTaken: 4, samplesPassed: 3, samplesFailed: 0 }).expect(200);
    await http().patch(`/materials/${m.id}`).set('Cookie', site).send({ samplesPassed: 5 }).expect(400);
    await http().post(`/materials/${m.id}/confirm`).set('Cookie', chief).expect(400);
    await http().post('/files').set('Cookie', site).field('ownerType', 'material').field('ownerId', m.id).attach('file', pdf, 'CQ-BT.pdf').expect(201);
    expect((await http().post(`/materials/${m.id}/confirm`).set('Cookie', chief).expect(201)).body.status).toBe('CONFIRMED');
    await http().delete(`/materials/${m.id}`).set('Cookie', site).expect(409);
  });

  it('CL-07: schedules weekly checks of started lots and drafts a stop order on a severe incident', async () => {
    const { cookie: site } = await signInAs('gs', ['HOME-PMO-06']);
    const { cookie: chief, user: chiefUser } = await signInAs('gst', ['HOME-PMO-05']);

    let o = (await http().get('/safety?project=08').set('Cookie', site).expect(200)).body;
    expect(o.schedule.map((s: { code: string }) => s.code)).toEqual(['G07']);
    expect(o.schedule[0].checked).toBe(false);
    expect(o.schedule[0].missed.length).toBeGreaterThanOrEqual(4);
    await http().post('/safety/checks').set('Cookie', site).send({ projectCode: '08', lotCode: 'G07', failed: ['PCCC', 'BHLD'] }).expect(201);
    await http().post('/safety/checks').set('Cookie', site).send({ projectCode: '08', lotCode: 'G07' }).expect(409);
    await http().post('/safety/checks').set('Cookie', site).send({ projectCode: '08', lotCode: 'G07', failed: ['XYZ'] }).expect(400);
    o = (await http().get('/safety?project=08').set('Cookie', site).expect(200)).body;
    expect(o.schedule[0].checked).toBe(true);
    expect(o.checks[0]).toMatchObject({ weekOf: weekOf(today), failed: ['PCCC', 'BHLD'] });

    const minor = (await http().post('/safety/incidents').set('Cookie', site).send({ projectCode: '08', lotCode: 'G07', occurredOn: today, severity: 'MINOR', description: 'Trầy tay' }).expect(201)).body;
    expect(minor.stopStatus).toBeNull();
    const severe = (await http().post('/safety/incidents').set('Cookie', site).send({ projectCode: '08', lotCode: 'G07', occurredOn: today, severity: 'SEVERE', description: 'Sập giàn giáo tầng 3' }).expect(201)).body;
    expect(severe).toMatchObject({ number: 2, stopStatus: 'DRAFT' });
    expect((await ctx.prisma.notification.findMany({ where: { userId: chiefUser.id } })).some((n) => n.title.includes('dự thảo lệnh dừng thi công'))).toBe(true);

    await http().post(`/safety/incidents/${severe.id}/stop`).set('Cookie', site).send({ action: 'issue' }).expect(403);
    await http().post(`/safety/incidents/${severe.id}/stop`).set('Cookie', chief).send({ action: 'lift' }).expect(409);
    expect((await http().post(`/safety/incidents/${severe.id}/stop`).set('Cookie', chief).send({ action: 'issue' }).expect(201)).body.stopStatus).toBe('ISSUED');
    await http().delete(`/safety/incidents/${severe.id}`).set('Cookie', site).expect(409);
    expect((await http().post(`/safety/incidents/${severe.id}/stop`).set('Cookie', chief).send({ action: 'lift' }).expect(201)).body.stopStatus).toBe('LIFTED');
  });

  it('CL-09: generates units, a defect holds a unit back and its fix lets it pass', async () => {
    const { cookie: site } = await signInAs('gs', ['HOME-PMO-06']);
    await ctx.prisma.work.create({ data: { code: '08.A', projectCode: '08', name: 'Tháp A' } });

    const gen = { projectCode: '08', workCode: '08.A', prefix: 'A', floorFrom: 2, floorTo: 4, perFloor: 5, rooms: ['Phòng khách', 'WC 1'] };
    expect((await http().post('/unit-checks/generate').set('Cookie', site).send(gen).expect(201)).body).toEqual({ created: 15, skipped: 0 });
    expect((await http().post('/unit-checks/generate').set('Cookie', site).send({ ...gen, floorTo: 5 }).expect(201)).body).toEqual({ created: 5, skipped: 15 });
    await http().post('/unit-checks/generate').set('Cookie', site).send({ ...gen, workCode: 'X' }).expect(400);

    const units = (await http().get('/unit-checks?project=08').set('Cookie', site).expect(200)).body;
    expect(units).toHaveLength(20);
    const unit = units.find((u: { code: string }) => u.code === 'A-03-05');
    expect(unit.status).toBe('UNCHECKED');

    await http().post(`/unit-checks/${unit.id}/rooms`).set('Cookie', site).send({ room: 'Phòng khách', passed: true }).expect(201);
    const defect = (await http().post(`/unit-checks/${unit.id}/defects`).set('Cookie', site).send({ room: 'WC 1', note: 'Thấm sàn' }).expect(201)).body;
    expect((await http().get(`/unit-checks/${unit.id}`).set('Cookie', site).expect(200)).body.status).toBe('OPEN');
    await http().post(`/unit-checks/${unit.id}/rooms`).set('Cookie', site).send({ room: 'WC 1', passed: true }).expect(409);
    await http().delete(`/unit-checks/${unit.id}`).set('Cookie', site).expect(409);
    expect((await http().post(`/unit-checks/defects/${defect.id}/fix`).set('Cookie', site).expect(201)).body.status).toBe('PASSED');
  });

  it('CL-10: dates a claim by its severity, routes it to the lot contractor and dates the retention release', async () => {
    const { cookie: site } = await signInAs('gs', ['HOME-PMO-06']);
    const { cookie: chief } = await signInAs('gst', ['HOME-PMO-05']);
    const { cookie: head } = await signInAs('tp', ['HOME-PMO-01']);
    const c = await ctx.prisma.contract.create({ data: { projectCode: '08', lotCode: 'G07', number: 'HĐ-G07', name: 'Thi công hạ tầng', contractor: 'Nhà thầu A', value: '1000000000', status: 'ACTIVE', signedOn: new Date(addDays(today, -400)), retentionRate: 5 } });
    // Sundays are the project's only day off by default; two working days from today.
    const working = (from: string, n: number) => { let d = from; while (n > 0) { d = addDays(d, 1); if (new Date(`${d}T00:00:00Z`).getUTCDay() !== 0) n--; } return d; };

    const urgent = (await http().post('/warranty').set('Cookie', site).send({ projectCode: '08', lotCode: 'G07', location: 'Đường D1', description: 'Lún mặt đường', severity: 'URGENT' }).expect(201)).body;
    expect(urgent).toMatchObject({ status: 'SENT', contractId: c.id });
    expect(urgent.dueOn.slice(0, 10)).toBe(working(today, 2));
    const normal = (await http().post('/warranty').set('Cookie', site).send({ projectCode: '08', lotCode: 'G09', location: 'Căn A-03-05', description: 'Bong tróc sơn' }).expect(201)).body;
    expect(normal).toMatchObject({ status: 'NEW', contractId: null });
    expect(normal.dueOn.slice(0, 10)).toBe(working(today, 7));
    expect((await http().get('/warranty?project=08').set('Cookie', site).expect(200)).body.find((r: { id: string }) => r.id === urgent.id).contract.contractor).toBe('Nhà thầu A');

    await http().post(`/warranty/${urgent.id}/close`).set('Cookie', chief).expect(409);
    // Sent to the contractor, a claim made by mistake is cancelled with a reason, not erased.
    const wrong = (await http().post('/warranty').set('Cookie', site).send({ projectCode: '08', lotCode: 'G07', location: 'Đường D2', description: 'Ghi nhầm gói' }).expect(201)).body;
    await http().delete(`/warranty/${wrong.id}`).set('Cookie', site).expect(409);
    expect((await http().post(`/warranty/${wrong.id}/cancel`).set('Cookie', site).send({ reason: 'Ghi nhầm, đã có yêu cầu số 1' }).expect(201)).body).toMatchObject({ status: 'CANCELLED', cancelReason: 'Ghi nhầm, đã có yêu cầu số 1' });
    await http().post(`/warranty/${urgent.id}/fixed`).set('Cookie', site).expect(201);
    await http().post(`/warranty/${urgent.id}/close`).set('Cookie', site).expect(403);
    expect((await http().post(`/warranty/${urgent.id}/close`).set('Cookie', chief).expect(201)).body.status).toBe('CLOSED');

    const handed = addDays(today, -350);
    await http().patch(`/warranty/contracts/${c.id}`).set('Cookie', site).send({ warrantyMonths: 12, handedOverOn: handed }).expect(403);
    await http().patch(`/warranty/contracts/${c.id}`).set('Cookie', head).send({ warrantyMonths: 12, handedOverOn: handed }).expect(200);
    const [row] = (await http().get('/warranty/contracts?project=08').set('Cookie', chief).expect(200)).body;
    expect(row).toMatchObject({ endsOn: warrantyEnd(handed, 12), releaseOn: warrantyEnd(handed, 12), retention: 50_000_000, endingSoon: true });
    expect(warrantyEnd('2026-01-31', 1)).toBe('2026-02-28');
    expect(warrantyEnd('2025-11-21', 24)).toBe('2027-11-21');
  });
});
