import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();

describe('coordination meetings and the letters register (NK-07, PL-06)', () => {
  beforeEach(async () => {
    await ctx.prisma.project.create({ data: { code: '08', name: 'Đại Hưng Phát', search: 'dai hung phat' } });
  });

  it('issues minutes, tells each owner, carries open actions and lets the owner report them done', async () => {
    const { cookie: site } = await signInAs('ks', ['HOME-PMO-05']);
    const { cookie: qsCookie, user: qs } = await signInAs('qs', ['HOME-PMO-04']);
    const people = (await http().get('/meetings/people?q=qs').set('Cookie', site).expect(200)).body;
    expect(people[0]).toMatchObject({ value: qs.id });

    const m = (await http().post('/meetings/project/08').set('Cookie', site).send({ heldOn: '2026-11-19', title: 'Giao ban tuần 47', attendees: 'Ban QLDA, nhà thầu', actions: [{ content: 'Gửi bảng khối lượng móng', ownerId: qs.id, dueOn: '2026-11-25' }] }).expect(201)).body;
    await http().post('/meetings/project/08').set('Cookie', qsCookie).send({ heldOn: '2026-11-19', title: 'x', actions: [] }).expect(403);
    await http().post(`/meetings/${m.id}/issue`).set('Cookie', site).expect(200);
    expect(await ctx.prisma.notification.count({ where: { userId: qs.id, title: { contains: 'giao ban số 1' } } })).toBe(1);
    await http().patch(`/meetings/${m.id}`).set('Cookie', site).send({ heldOn: '2026-11-19', title: 'Sửa', actions: [] }).expect(409);

    const list = (await http().get('/meetings/project/08').set('Cookie', qsCookie).expect(200)).body;
    expect(list.open).toHaveLength(1);
    const action = list.open[0];
    await http().post(`/meetings/actions/${action.id}/done`).set('Cookie', qsCookie).send({ note: 'Đã gửi' }).expect(200);
    await http().post(`/meetings/${m.id}/reopen`).set('Cookie', site).expect(409);
    await http().post(`/meetings/actions/${action.id}/undo`).set('Cookie', qsCookie).expect(200);
    await http().post(`/meetings/${m.id}/reopen`).set('Cookie', site).expect(200);
    await http().delete(`/meetings/${m.id}`).set('Cookie', site).expect(200);
  });

  it('keeps a letter in open until a letter out answers it, and reopens it when the answer is deleted', async () => {
    const { cookie: legal, user: me } = await signInAs('pl', ['HOME-PMO-02']);
    const letter = (await http().post('/letters').set('Cookie', legal).send({ projectCode: '08', direction: 'IN', number: '125/UBND', issuedOn: '2026-11-18', counterpart: 'UBND xã Thụy Hòa', subject: 'Đề nghị báo cáo tiến độ GPMB', needsReply: true, replyDue: '2026-11-28', assigneeId: me.id }).expect(201)).body;
    expect(letter.status).toBe('OPEN');
    expect(await ctx.prisma.notification.count({ where: { userId: me.id, title: { contains: 'UBND xã Thụy Hòa' } } })).toBe(1);
    const out = (await http().post(`/letters/${letter.id}/reply`).set('Cookie', legal).send({ number: '45/CV-DHP', issuedOn: '2026-11-20', subject: 'Báo cáo tiến độ GPMB' }).expect(201)).body;
    let rows = (await http().get('/letters?project=08').set('Cookie', legal).expect(200)).body.letters;
    expect(rows.find((r: { id: string }) => r.id === letter.id)).toMatchObject({ status: 'ANSWERED', answeredBy: ['45/CV-DHP'] });
    await http().delete(`/letters/${letter.id}`).set('Cookie', legal).expect(409);
    await http().delete(`/letters/${out.id}`).set('Cookie', legal).expect(200);
    rows = (await http().get('/letters?project=08').set('Cookie', legal).expect(200)).body.letters;
    expect(rows).toHaveLength(1);
    expect(rows[0].status).toBe('OPEN');
    await http().post(`/letters/${letter.id}/close`).set('Cookie', legal).send({ note: 'Đã trả lời qua điện thoại' }).expect(200);
    await http().post(`/letters/${letter.id}/reopen`).set('Cookie', legal).expect(200);
  });
});
