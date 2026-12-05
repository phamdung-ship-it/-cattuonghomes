import { DocumentReader } from '../src/intake/reader';
import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();

const ask = { question: 'Có được chuyển nhượng hợp đồng mua bán căn hộ trước khi nhận bàn giao không?', topic: 'REAL_ESTATE', occurredOn: '2026-11-20', wantedBy: '2026-12-05', priority: 'HIGH', facts: 'Khách hàng muốn chuyển nhượng cho người thân.', entityCode: 'CT' };
const letter = { title: 'Trả lời về chuyển nhượng hợp đồng', summary: 'Khách hỏi chuyển nhượng', analysis: 'Luật Kinh doanh bất động sản 2023, Điều 49', verdict: 'Được chuyển nhượng khi chưa nộp hồ sơ cấp giấy chứng nhận', advice: 'Lập văn bản chuyển nhượng theo mẫu' };

describe('legal advice requests (spec v3 §3)', () => {
  const bells = async (userId: string) => (await ctx.prisma.notification.findMany({ where: { userId }, orderBy: { createdAt: 'asc' } })).map((n) => n.title);

  it('runs a question from the requester through assignment, AI research, the head refusing then approving the letter', async () => {
    await ctx.prisma.legalEntity.create({ data: { code: 'CT', name: 'Công ty Cát Tường' } });
    const { cookie: asker, user: askerUser } = await signInAs('kinhdoanh', ['HOME-SAL-01']);
    const { cookie: head, user: headUser } = await signInAs('truongphc', ['HOME-ADM-01']);
    const { cookie: legal, user: legalUser } = await signInAs('phapche', ['HOME-ADM-02']);
    const { cookie: other } = await signInAs('ketoan', ['HOME-FIN-02']);

    await http().post('/legal/advice').set('Cookie', asker).send({ ...ask, priority: 'LOW' }).expect(400);
    await http().post('/legal/advice').set('Cookie', asker).send({ ...ask, wantedBy: '2026-11-01' }).expect(400);
    const a = (await http().post('/legal/advice').set('Cookie', asker).send(ask).expect(201)).body;
    expect(a).toMatchObject({ code: expect.stringMatching(/^TV-\d{4}-0001$/), status: 'NEW', priority: 'HIGH' });
    // TV-01: the whole receiving group is told before anyone is assigned.
    expect(await bells(headUser.id)).toEqual([`Yêu cầu tư vấn mới: ${a.code}`]);
    expect(await bells(legalUser.id)).toEqual([`Yêu cầu tư vấn mới: ${a.code}`]);

    await http().get(`/legal/advice/${a.id}`).set('Cookie', other).expect(403);
    expect((await http().get('/legal/advice').set('Cookie', other).expect(200)).body.items).toEqual([]);
    expect((await http().get('/legal/advice').set('Cookie', asker).expect(200)).body.items).toHaveLength(1);

    await http().post(`/legal/advice/${a.id}/assign`).set('Cookie', asker).send({ assigneeId: legalUser.id }).expect(403);
    await http().post(`/legal/advice/${a.id}/assign`).set('Cookie', head).send({ assigneeId: headUser.id }).expect(400);
    expect((await http().get('/legal/advice/specialists').set('Cookie', head).expect(200)).body).toEqual([{ value: legalUser.id, label: 'phapche' }]);
    await http().post(`/legal/advice/${a.id}/assign`).set('Cookie', head).send({ assigneeId: legalUser.id }).expect(200);
    expect(await bells(legalUser.id)).toContain(`Bạn được giao yêu cầu tư vấn ${a.code}`);

    // Pháp chế asks for more; the requester supplies it and the request goes back to the specialist.
    await http().post(`/legal/advice/${a.id}/ask-info`).set('Cookie', legal).send({ note: 'Gửi bản hợp đồng mua bán đã ký' }).expect(200);
    expect(await bells(askerUser.id)).toContain(`Pháp chế cần bổ sung: ${a.code}`);
    await http().post(`/legal/advice/${a.id}/ai`).set('Cookie', legal).send({ question: 'Điều kiện chuyển nhượng?' }).expect(409);
    await http().patch(`/legal/advice/${a.id}`).set('Cookie', asker).send({ ...ask, facts: 'Đã ký hợp đồng ngày 01/03/2026, đính kèm bản scan.' }).expect(200);
    expect((await http().get(`/legal/advice/${a.id}`).set('Cookie', legal).expect(200)).body).toMatchObject({ status: 'IN_PROGRESS', assignee: 'phapche' });
    await http().patch(`/legal/advice/${a.id}`).set('Cookie', asker).send(ask).expect(409);

    // §3.5: without an AI provider the flow is manual; the AI buttons refuse.
    const reader = ctx.app.get(DocumentReader);
    const configured = vi.spyOn(reader, 'configured').mockReturnValue(false);
    await http().post(`/legal/advice/${a.id}/ai`).set('Cookie', legal).send({ question: 'Điều kiện chuyển nhượng?' }).expect(409);
    configured.mockReturnValue(true);
    const brief = vi.spyOn(reader, 'brief').mockResolvedValue({ answer: '- Được, theo Điều 49', options: '- PA1: chuyển nhượng\n- PA2: thanh lý', unclear: 'Không có' });
    await http().post(`/legal/advice/${a.id}/ai`).set('Cookie', asker).send({ question: 'Tự trả lời' }).expect(403);
    const turned = (await http().post(`/legal/advice/${a.id}/ai`).set('Cookie', legal).send({ question: 'Điều kiện chuyển nhượng?' }).expect(200)).body;
    expect(turned.thread).toHaveLength(2);
    expect(brief.mock.calls[0]![0].facts).toContain('Đã ký hợp đồng ngày 01/03/2026');

    // TV-02: the letter is drafted from the settled option alone, never the thread.
    await http().post(`/legal/advice/${a.id}/letter/draft`).set('Cookie', legal).expect(409);
    await http().post(`/legal/advice/${a.id}/conclude`).set('Cookie', legal).send({ conclusion: 'Chọn PA1: chuyển nhượng hợp đồng theo Điều 49' }).expect(200);
    brief.mockResolvedValue({ title: '- Thư trả lời', summary: 's', analysis: 'Điều 49 Luật KDBĐS 2023', verdict: 'Được chuyển nhượng', advice: 'Lập văn bản' });
    const drafted = (await http().post(`/legal/advice/${a.id}/letter/draft`).set('Cookie', legal).expect(200)).body;
    expect(drafted.letterTitle).toBe('Thư trả lời');
    const facts = brief.mock.calls[1]![0].facts;
    expect(facts).toContain('Chọn PA1');
    expect(facts).not.toContain('Điều kiện chuyển nhượng?');

    await http().put(`/legal/advice/${a.id}/letter`).set('Cookie', legal).send(letter).expect(200);
    // The requester does not see the letter or the research before it is approved.
    const early = (await http().get(`/legal/advice/${a.id}`).set('Cookie', asker).expect(200)).body;
    expect(early).toMatchObject({ letter: null, thread: [], conclusion: '' });

    const sent = (await http().post(`/legal/advice/${a.id}/submit`).set('Cookie', legal).expect(200)).body;
    expect(sent.status).toBe('AWAITING_APPROVAL');
    await http().put(`/legal/advice/${a.id}/letter`).set('Cookie', legal).send(letter).expect(409);

    // TV-03: the head sends it back with a reason; it returns to drafting with the reason kept.
    await http().post(`/approvals/${sent.approvalId}/reject`).set('Cookie', head).send({ note: 'Bổ sung Nghị định hướng dẫn' }).expect(200);
    const back = (await http().get(`/legal/advice/${a.id}`).set('Cookie', legal).expect(200)).body;
    expect(back).toMatchObject({ status: 'IN_PROGRESS', returnNote: 'Bổ sung Nghị định hướng dẫn', canWork: true });

    const again = (await http().post(`/legal/advice/${a.id}/submit`).set('Cookie', legal).expect(200)).body;
    await http().post(`/approvals/${again.approvalId}/approve`).set('Cookie', head).send({ note: 'Đồng ý' }).expect(200);

    // TV-04: the requester is told and reads the approved letter.
    expect(await bells(askerUser.id)).toContain(`Pháp chế đã trả lời: ${a.code}`);
    const done = (await http().get(`/legal/advice/${a.id}`).set('Cookie', asker).expect(200)).body;
    expect(done).toMatchObject({ status: 'ANSWERED', statusLabel: 'Đã trả lời', letter: { title: letter.title, verdict: letter.verdict }, thread: [] });
    await http().post(`/legal/advice/${a.id}/cancel`).set('Cookie', asker).send({ note: 'Không cần nữa' }).expect(409);
  });

  it('lets the requester cancel a request still waiting, and refuses the letter without its sections', async () => {
    const { cookie: asker } = await signInAs('kinhdoanh', ['HOME-SAL-01']);
    const { cookie: legal } = await signInAs('phapche', ['HOME-ADM-02']);
    const { entityCode: _, ...noEntity } = ask;
    const a = (await http().post('/legal/advice').set('Cookie', asker).send(noEntity).expect(201)).body;
    await http().post(`/legal/advice/${a.id}/submit`).set('Cookie', legal).expect(409);
    const b = (await http().post('/legal/advice').set('Cookie', asker).send(noEntity).expect(201)).body;
    await http().post(`/legal/advice/${b.id}/cancel`).set('Cookie', asker).send({ note: 'Đã tự xử lý' }).expect(200);
    const list = (await http().get('/legal/advice').set('Cookie', legal).expect(200)).body;
    expect(list.items.map((i: { status: string }) => i.status).sort()).toEqual(['CANCELLED', 'NEW']);
    expect((await http().get('/legal/advice?q=chuyen nhuong').set('Cookie', legal).expect(200)).body.items).toHaveLength(2);
  });
});
