import { useApp } from './harness';

const { http, signInAs } = useApp();

describe('proposals to a chosen approver (bug log L49)', () => {
  it('sends a proposal to the seat the maker picks and runs it through the approval inbox', async () => {
    const { cookie: maker } = await signInAs('cv', ['HOME-PMO-02']);
    const { cookie: head } = await signInAs('tp', ['HOME-PMO-01']);

    const approvers = (await http().get('/proposals/approvers').set('Cookie', maker).expect(200)).body;
    expect(approvers.map((a: { seat: string }) => a.seat)).toContain('HOME-PMO-01');

    const send = (b: object, cookie = maker) => http().post('/proposals').set('Cookie', cookie).send({ department: 'Phòng Quản lý dự án', content: 'Chủ trương thuê đơn vị đo đạc lại mốc ranh dự án', ...b });
    await send({ approverSeat: 'HOME-PMO-01' }, head).expect(400);
    await send({ approverSeat: 'HOME-NOPE' }).expect(400);
    const { id, docRef } = (await send({ approverSeat: 'HOME-PMO-01', executor: 'Công ty đo đạc A', amount: 15_000_000, plannedOn: '2026-12-20' }).expect(201)).body;
    expect(docRef).toMatch(/^DX-\d{4}-\d{4}$/);

    const waiting = (await http().get('/approvals?box=waiting&rule=PROPOSAL').set('Cookie', head).expect(200)).body;
    expect(waiting.items.map((r: { id: string }) => r.id)).toContain(id);
    const detail = (await http().get(`/approvals/${id}`).set('Cookie', head).expect(200)).body;
    expect(detail.canDecide).toBe(true);
    expect(detail.content.facts).toEqual(expect.arrayContaining([['Nội dung', 'Chủ trương thuê đơn vị đo đạc lại mốc ranh dự án'], ['Đơn vị thực hiện', 'Công ty đo đạc A'], ['Số tiền', '15.000.000 đ']]));

    await http().post(`/approvals/${id}/approve`).set('Cookie', maker).send({}).expect(403);
    await http().post(`/approvals/${id}/approve`).set('Cookie', head).send({}).expect(200);
    expect((await http().get(`/approvals/${id}`).set('Cookie', maker).expect(200)).body.status).toBe('APPROVED');
  });
});
