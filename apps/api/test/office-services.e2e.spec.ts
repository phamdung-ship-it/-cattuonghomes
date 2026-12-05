import { useApp } from './harness';

const { http, signInAs } = useApp();

describe('HCNS office services: meeting rooms and parcels', () => {
  it('books a room, refuses an overlapping slot, lets Hành chính approve and close it', async () => {
    const { cookie: hc } = await signInAs('hc', ['HOME-ADM-03']);
    const { cookie: ks } = await signInAs('ks', ['HOME-PMO-05']);
    await http().post('/rooms').set('Cookie', ks).send({ code: 'P1', name: 'Phòng họp 1' }).expect(403);
    const room = (await http().post('/rooms').set('Cookie', hc).send({ code: 'P1', name: 'Phòng họp 1', capacity: 10 }).expect(201)).body;
    await http().post('/rooms').set('Cookie', hc).send({ code: 'P1', name: 'Trùng mã' }).expect(409);

    const slot = { roomId: room.id, startsAt: '2027-01-05T02:00:00Z', endsAt: '2027-01-05T03:00:00Z', purpose: 'Họp giao ban' };
    const b = (await http().post('/rooms/bookings').set('Cookie', ks).send(slot).expect(201)).body;
    expect(b.code).toMatch(/^PH-/);
    await http().post('/rooms/bookings').set('Cookie', hc).send({ ...slot, startsAt: '2027-01-05T02:30:00Z', endsAt: '2027-01-05T04:00:00Z' }).expect(409);
    await http().post('/rooms/bookings').set('Cookie', hc).send({ ...slot, startsAt: '2027-01-05T03:00:00Z', endsAt: '2027-01-05T04:00:00Z' }).expect(201);
    await http().post(`/rooms/bookings/${b.id}/approve`).set('Cookie', ks).expect(403);
    await http().post(`/rooms/bookings/${b.id}/approve`).set('Cookie', hc).expect(200);
    await http().delete(`/rooms/bookings/${b.id}`).set('Cookie', ks).expect(409);
    expect((await http().post(`/rooms/bookings/${b.id}/close`).set('Cookie', hc).send({ cleaned: true }).expect(200)).body).toMatchObject({ status: 'DONE', cleaned: true });
    await http().delete(`/rooms/${room.id}`).set('Cookie', hc).expect(409);
    const list = (await http().get('/rooms/bookings?status=DONE').set('Cookie', ks).expect(200)).body;
    expect(list.items.map((x: { code: string }) => x.code)).toEqual([b.code]);
  });

  it('takes a parcel from its sender to delivery, and keeps others’ parcels from a staff member', async () => {
    const { cookie: hc } = await signInAs('hc', ['HOME-ADM-03']);
    const { cookie: ks } = await signInAs('ks', ['HOME-PMO-05']);
    const { cookie: pm } = await signInAs('pm', ['HOME-PMO-01']);
    const m = (await http().post('/mail').set('Cookie', ks).send({ sentOn: '2027-01-05', content: 'Hồ sơ dự thầu', recipient: 'Ban QLDA', destination: 'Hà Nội' }).expect(201)).body;
    expect((await http().get('/mail').set('Cookie', pm).expect(200)).body.items).toEqual([]);
    await http().post(`/mail/${m.id}/status`).set('Cookie', ks).send({ status: 'SENT', carrier: 'VNPost' }).expect(403);
    await http().post(`/mail/${m.id}/status`).set('Cookie', hc).send({ status: 'SENT' }).expect(400);
    await http().post(`/mail/${m.id}/status`).set('Cookie', hc).send({ status: 'SENT', carrier: 'VNPost', billNo: 'EB123', fee: 35000 }).expect(200);
    await http().delete(`/mail/${m.id}`).set('Cookie', ks).expect(403);
    const done = (await http().post(`/mail/${m.id}/status`).set('Cookie', hc).send({ status: 'DELIVERED', deliveredOn: '2027-01-06' }).expect(200)).body;
    expect(done).toMatchObject({ status: 'DELIVERED', carrier: 'VNPost', billNo: 'EB123' });
    const mine = (await http().get('/mail').set('Cookie', ks).expect(200)).body;
    expect(mine.items[0]).toMatchObject({ code: m.code, deliveredOn: '2027-01-06', fee: 35000 });
  });
});
