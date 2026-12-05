import { DeadlineReminders } from '../src/notifications/deadlines';
import { vnDay } from '../src/positions/positions';
import { addDays } from '../src/schedule/plan';
import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();

describe('assets and vehicles (QT-HC-03, QC-12)', () => {
  it('records, hands over with confirmation, services, dispatches a car, counts and disposes', async () => {
    const today = vnDay(new Date());
    const year = Number(today.slice(0, 4));
    const { cookie: hc } = await signInAs('hcns', ['HOME-ADM-03']);
    const { cookie: tphc } = await signInAs('tphc', ['HOME-ADM-01']);
    const { cookie: gd } = await signInAs('gd', ['HOME-BOD-01']);
    const { cookie: kt } = await signInAs('ketoan', ['HOME-FIN-02']);
    const { cookie: ks, user: ksUser } = await signInAs('ks', ['HOME-PMO-05']);
    const approve = async (rule: string, ...cookies: string[]) => {
      const r = await ctx.prisma.approvalRequest.findFirstOrThrow({ where: { ruleCode: rule, status: 'PENDING' } });
      for (const c of cookies) await http().post(`/approvals/${r.id}/approve`).set('Cookie', c).send({}).expect(200);
    };

    // Step 1: recorded with a code by kind; only the office records.
    const laptop = { kind: 'IT', name: 'Laptop Dell Latitude 5440', serial: 'DL5440-001', purchasedOn: today, cost: 25_000_000, serviceEveryDays: 180 };
    await http().post('/assets').set('Cookie', ks).send(laptop).expect(403);
    const { id, code } = (await http().post('/assets').set('Cookie', hc).send(laptop).expect(201)).body;
    expect(code).toBe('TS-IT-0001');
    const car = (await http().post('/assets').set('Cookie', hc).send({ kind: 'VEHICLE', name: 'Toyota Fortuner', plate: '99A-123.45', fuelNorm: 10, cost: 1_100_000_000 }).expect(201)).body.id;

    // QC-12 Điều 2: handed over; the receiver confirms the record and sees it as theirs.
    await http().post(`/assets/${id}/handover`).set('Cookie', hc).send({ toUserId: ksUser.id, on: today }).expect(200);
    const mine = (await http().get('/assets').set('Cookie', ks).expect(200)).body;
    expect(mine.rows).toHaveLength(1);
    await http().post(`/assets/events/${mine.rows[0].toConfirm}/confirm`).set('Cookie', hc).expect(403);
    await http().post(`/assets/events/${mine.rows[0].toConfirm}/confirm`).set('Cookie', ks).expect(200);
    // The holder reads the hand-over papers but cannot file them.
    const paper = (await http().post('/files').set('Cookie', hc).field('ownerType', 'asset').field('ownerId', id).attach('file', Buffer.from('Biên bản giao nhận'), 'giao-nhan.txt').expect(201)).body.id;
    expect((await http().get(`/files?ownerType=asset&ownerId=${id}`).set('Cookie', ks).expect(200)).body.total).toBe(1);
    await http().post('/files').set('Cookie', ks).field('ownerType', 'asset').field('ownerId', id).attach('file', Buffer.from('x'), 'x.txt').expect(403);
    await http().delete(`/files/${paper}`).set('Cookie', hc).expect(200);

    // Step 2: a service sets the next one from the interval; it is chased on that day.
    await http().post(`/assets/${id}/service`).set('Cookie', hc).send({ kind: 'SERVICE', on: today, cost: 500_000, note: 'Vệ sinh máy' }).expect(200);
    expect((await ctx.prisma.asset.findUniqueOrThrow({ where: { id } })).nextServiceOn).toEqual(new Date(addDays(today, 180)));
    expect((await ctx.app.get(DeadlineReminders).deadlines(addDays(today, 180))).some((d) => d.key === `asset-service:${id}:${addDays(today, 180)}`)).toBe(true);

    // A vehicle order: dispatched to a free car, logged, fuel past the norm flagged.
    const ask = { purpose: 'Làm việc với Sở Xây dựng', destination: 'Sở Xây dựng Bắc Ninh', stateBody: true, startsAt: `${today}T01:00:00Z`, endsAt: `${today}T05:00:00Z`, passengers: 2 };
    const trip = (await http().post('/assets/trips').set('Cookie', ks).send(ask).expect(201)).body.id;
    const other = (await http().post('/assets/trips').set('Cookie', ks).send({ ...ask, startsAt: `${today}T03:00:00Z`, endsAt: `${today}T06:00:00Z` }).expect(201)).body.id;
    await http().post(`/assets/trips/${trip}/dispatch`).set('Cookie', hc).send({ assetId: id, driver: 'Anh Hùng' }).expect(400);
    await http().post(`/assets/trips/${trip}/dispatch`).set('Cookie', hc).send({ assetId: car, driver: 'Anh Hùng' }).expect(200);
    await http().post(`/assets/trips/${other}/dispatch`).set('Cookie', hc).send({ assetId: car, driver: 'Anh Hùng' }).expect(409);
    expect((await http().post(`/assets/trips/${trip}/log`).set('Cookie', ks).send({ startKm: 10_000, endKm: 10_100, fuelLiters: 14, fuelCost: 300_000 }).expect(200)).body).toMatchObject({ per100: 14, overNorm: true });
    expect((await http().get(`/assets/costs?year=${year}`).set('Cookie', kt).expect(200)).body.find((c: { id: string }) => c.id === car)).toMatchObject({ km: 100, litres: 14, fuel: 300_000 });

    // Step 4: the count; the laptop found, the car not; approved, the car is written off as lost.
    await http().post(`/assets/counts/${year}`).set('Cookie', hc).expect(201);
    await http().put(`/assets/counts/${year}/${id}`).set('Cookie', kt).send({ found: true, condition: 'Tốt' }).expect(200);
    await http().post(`/assets/counts/${year}/submit`).set('Cookie', hc).expect(400);
    await http().put(`/assets/counts/${year}/${car}`).set('Cookie', hc).send({ found: false, note: 'Không có ở bãi' }).expect(200);
    await http().post(`/assets/counts/${year}/submit`).set('Cookie', hc).expect(200);
    await approve('ASSET_COUNT', tphc, gd);
    expect((await ctx.prisma.asset.findUniqueOrThrow({ where: { id: car } })).state).toBe('LOST');

    // Step 5: disposal needs the council's minutes; 25 million goes to BOD-01 on the asset line of the matrix.
    await http().post(`/assets/${id}/return`).set('Cookie', hc).send({ on: today, broken: true, note: 'Hỏng mainboard' }).expect(200);
    await http().post(`/assets/${id}/dispose`).set('Cookie', hc).send({ value: 25_000_000, reason: 'Hỏng không sửa được' }).expect(400);
    await http().post('/files').set('Cookie', hc).field('ownerType', 'asset').field('ownerId', id).attach('file', Buffer.from('Biên bản hội đồng'), 'bien-ban.txt').expect(201);
    await http().post(`/assets/${id}/dispose`).set('Cookie', hc).send({ value: 25_000_000, reason: 'Hỏng không sửa được' }).expect(200);
    const req = await ctx.prisma.approvalRequest.findFirstOrThrow({ where: { ruleCode: 'ASSET' }, include: { steps: true } });
    expect(req.steps.map((s) => s.positionCode)).toEqual(['HOME-FIN-02', 'HOME-BOD-01']);
    await approve('ASSET', kt, gd);
    expect((await ctx.prisma.asset.findUniqueOrThrow({ where: { id } })).state).toBe('DISPOSED');
  });
});
