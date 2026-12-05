import { DocumentReader } from '../src/intake/reader';
import { DeadlineReminders } from '../src/notifications/deadlines';
import { vnDay } from '../src/positions/positions';
import { addDays } from '../src/schedule/plan';
import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();

describe('records office (QT-HC-01, QC-10)', () => {
  it('registers a letter in, reads it, routes a state letter, assigns it and answers it with a signed letter out', async () => {
    await ctx.prisma.project.create({ data: { code: '08', name: 'Đại Hưng Phát', search: 'dai hung phat' } });
    const today = vnDay(new Date());
    const year = Number(today.slice(0, 4));
    const { cookie: vt } = await signInAs('vanthu', ['HOME-ADM-03']);
    const { cookie: gd } = await signInAs('gd', ['HOME-BOD-01']);
    const { cookie: tp } = await signInAs('tpqlda', ['HOME-PMO-01']);
    const { cookie: pl, user: plUser } = await signInAs('phaply', ['HOME-PMO-02']);
    const { cookie: pc, user: pcUser } = await signInAs('phapche', ['HOME-ADM-02']);
    const { cookie: kd } = await signInAs('kd', ['HOME-SAL-02']);
    const approve = async (rule: string, ...cookies: string[]) => {
      const r = await ctx.prisma.approvalRequest.findFirstOrThrow({ where: { ruleCode: rule, status: 'PENDING' } });
      for (const c of cookies) await http().post(`/approvals/${r.id}/approve`).set('Cookie', c).send({}).expect(200);
    };

    // Step 1: only the office registers; the register number runs per year.
    const blank = { receivedOn: today, kind: 'LETTER', fromState: false, urgent: false, confidential: false };
    await http().post('/office/letters/in').set('Cookie', kd).send(blank).expect(403);
    const { id, seq } = (await http().post('/office/letters/in').set('Cookie', vt).send(blank).expect(201)).body;
    expect(seq).toBe(1);
    expect((await http().post('/office/letters/in').set('Cookie', vt).send({ ...blank, confidential: true, counterpart: 'Ngân hàng', subject: 'Thông báo lãi suất' }).expect(201)).body.seq).toBe(2);

    // The AI reads the scan: sender, subject, project, and that it is a state body's letter → PMO-02 and Pháp chế hear at once.
    const reader = ctx.app.get(DocumentReader);
    vi.spyOn(reader, 'configured').mockReturnValue(true);
    await http().post(`/office/letters/${id}/read`).set('Cookie', vt).expect(400);
    await http().post('/files').set('Cookie', vt).field('ownerType', 'letter').field('ownerId', id).attach('file', Buffer.from('SỞ XÂY DỰNG. V/v giao đất dự án Đại Hưng Phát'), 'cv-2974.txt').expect(201);
    vi.spyOn(reader, 'letter').mockResolvedValue({
      kind: 'LETTER', number: '2974/SXD-QLN', issuedOn: addDays(today, -3), counterpart: 'Sở Xây dựng', subject: 'V/v giao đất dự án Đại Hưng Phát', summary: 'Sở đề nghị bổ sung hồ sơ giao đất trong 5 ngày.',
      fromState: true, urgent: false, projectCode: '08', seat: 'HOME-PMO-02', reason: 'Pháp lý dự án', dueDays: 5,
    });
    const read = (await http().post(`/office/letters/${id}/read`).set('Cookie', vt).expect(200)).body;
    expect(read).toMatchObject({ counterpart: 'Sở Xây dựng', number: '2974/SXD-QLN', projectCode: '08', fromState: true, issuedOn: addDays(today, -3) });
    expect(await ctx.prisma.notification.count({ where: { userId: { in: [plUser.id, pcUser.id] }, title: { contains: 'cơ quan nhà nước' } } })).toBe(2);
    expect((await http().get(`/office/letters/${id}`).set('Cookie', pl).expect(200)).body.suggested).toMatchObject({ seat: 'HOME-PMO-02', people: [{ value: plUser.id }] });

    // A confidential letter stays out of other people's view; full text search finds the summary.
    expect((await http().get('/office/letters').set('Cookie', pl).expect(200)).body.letters).toHaveLength(1);
    expect((await http().get('/office/letters?q=giao dat 5 ngay').set('Cookie', vt).expect(200)).body.letters.map((l: { id: string }) => l.id)).toEqual([id]);

    // Step 2: BOD-01 assigns; not assigned the day it came, it is chased.
    await ctx.prisma.letter.update({ where: { id }, data: { receivedOn: new Date(addDays(today, -1)) } });
    expect((await ctx.app.get(DeadlineReminders).deadlines(today)).some((d) => d.key === `letter-assign:${id}`)).toBe(true);
    expect((await http().get('/office/overdue').set('Cookie', vt).expect(200)).body.unassigned).toHaveLength(1);
    const assign = { assigneeId: plUser.id, helperIds: [pcUser.id], due: addDays(today, 5) };
    await http().post(`/office/letters/${id}/assign`).set('Cookie', vt).send(assign).expect(403);
    await http().post(`/office/letters/${id}/assign`).set('Cookie', gd).send(assign).expect(200);

    // Step 3: the handler writes the answer; head checks, Pháp chế reviews, BOD-01 signs.
    const draft = { kind: 'LETTER', counterpart: 'Sở Xây dựng', subject: 'V/v bổ sung hồ sơ giao đất', projectCode: '08', replyToId: id, urgent: false, confidential: false, legalReview: true };
    await http().post('/office/letters/out').set('Cookie', kd).send(draft).expect(404);
    const out = (await http().post('/office/letters/out').set('Cookie', pl).send(draft).expect(201)).body.id;
    await http().post(`/office/letters/${out}/submit`).set('Cookie', pl).expect(400);
    await http().put(`/office/letters/${out}/out`).set('Cookie', pl).send({ ...draft, body: 'Công ty xin gửi bổ sung hồ sơ giao đất gồm các tài liệu sau…' }).expect(200);
    await http().post(`/office/letters/${out}/submit`).set('Cookie', pl).expect(200);
    // The Word file follows the Khối's brand form for the chosen issuing entity: letterhead, Số, Về việc, no national motto.
    await ctx.prisma.legalEntity.upsert({ where: { code: 'CT' }, update: {}, create: { code: 'CT', name: 'Công ty CP Cát Tường', search: 'cat tuong' } });
    await ctx.prisma.letter.update({ where: { id: out }, data: { entityCode: 'CT' } });
    const word = await http().get(`/office/letters/${out}/docx`).set('Cookie', pl).buffer(true).parse((res, cb) => { const c: Buffer[] = []; res.on('data', (d: Buffer) => c.push(d)); res.on('end', () => cb(null, Buffer.concat(c))); }).expect(200);
    const { unzipSync, strFromU8 } = await import('fflate');
    const files = unzipSync(new Uint8Array(word.body as Buffer));
    expect(strFromU8(files['word/header1.xml']!)).toContain('CÔNG TY CP CÁT TƯỜNG');
    const doc = strFromU8(files['word/document.xml']!);
    expect(doc).toContain('Về việc: bổ sung hồ sơ giao đất');
    expect(doc).not.toContain('CỘNG HÒA');
    await http().put(`/office/letters/${out}/out`).set('Cookie', pl).send(draft).expect(409);
    expect((await ctx.prisma.approvalRequest.findFirstOrThrow({ where: { ruleCode: 'LETTER_OUT_LEGAL' }, include: { steps: true } })).steps.map((s) => s.positionCode)).toEqual(['HOME-PMO-01', 'HOME-ADM-02', 'HOME-BOD-01']);
    await approve('LETTER_OUT_LEGAL', tp, pc, gd);
    expect((await ctx.prisma.letter.findUniqueOrThrow({ where: { id: out } })).status).toBe('SIGNED');

    // Step 4: the office numbers [loại]-[số]/[năm]-HOME, seals it, and the letter in is answered.
    await http().post(`/office/letters/${out}/issue`).set('Cookie', pl).send({ issuedOn: today, stamped: true }).expect(403);
    const issued = (await http().post(`/office/letters/${out}/issue`).set('Cookie', vt).send({ issuedOn: today, stamped: true, copies: 2 }).expect(200)).body;
    expect(issued.number).toBe(`CV-001/${year}-HOME`);
    expect((await ctx.prisma.letter.findUniqueOrThrow({ where: { id } })).status).toBe('ANSWERED');
    expect((await http().get('/office/seal').set('Cookie', vt).expect(200)).body).toMatchObject([{ letterId: out, copies: 2, signer: expect.stringContaining('gd') }]);
    await http().post(`/office/letters/${out}/issue`).set('Cookie', vt).send({ issuedOn: today, stamped: true }).expect(409);
  });

  it('keeps a yearly list of record files and destroys one past its term only with council minutes and approval', async () => {
    const { cookie: vt } = await signInAs('vanthu', ['HOME-ADM-03']);
    const { cookie: tphc } = await signInAs('tphc', ['HOME-ADM-01']);
    const { cookie: gd } = await signInAs('gd', ['HOME-BOD-01']);
    const year = Number(vnDay(new Date()).slice(0, 4));

    const old = (await http().post('/office/records').set('Cookie', vt).send({ year: year - 3, title: 'Công văn đi, đến hành chính', department: 'ADM', retentionYears: 2, place: 'Tủ 1' }).expect(201)).body;
    expect(old.code).toBe(`HS-${year - 3}-ADM-001`);
    await http().post('/office/records').set('Cookie', vt).send({ year: year - 3, title: 'Hồ sơ pháp lý dự án', department: 'PMO', projectCode: '08' }).expect(201);
    expect((await http().post('/office/records/copy').set('Cookie', vt).send({ from: year - 3, to: year - 2 }).expect(200)).body.added).toBe(2);
    expect((await http().post('/office/records/copy').set('Cookie', vt).send({ from: year - 3, to: year - 2 }).expect(200)).body.added).toBe(0);

    // Open, not destroyable; closed and past its term, it needs the council's minutes, then ADM-01 checks and BOD-01 approves.
    await http().post(`/office/records/${old.id}/destroy`).set('Cookie', vt).send({ council: 'Trưởng phòng HCTH, Pháp chế, Kế toán trưởng' }).expect(409);
    await http().post(`/office/records/${old.id}/close`).set('Cookie', vt).expect(200);
    await http().post(`/office/records/${old.id}/destroy`).set('Cookie', vt).send({ council: 'Hội đồng huỷ' }).expect(400);
    await http().post('/files').set('Cookie', vt).field('ownerType', 'record').field('ownerId', old.id).attach('file', Buffer.from('Biên bản huỷ'), 'bien-ban-huy.txt').expect(201);
    await http().post(`/office/records/${old.id}/destroy`).set('Cookie', vt).send({ council: 'Hội đồng huỷ' }).expect(200);
    const r = await ctx.prisma.approvalRequest.findFirstOrThrow({ where: { ruleCode: 'RECORD_DESTROY' } });
    for (const c of [tphc, gd]) await http().post(`/approvals/${r.id}/approve`).set('Cookie', c).send({}).expect(200);
    const list = (await http().get(`/office/records?year=${year - 3}`).set('Cookie', vt).expect(200)).body.records;
    expect(list.map((x: { state: string }) => x.state).sort()).toEqual(['DESTROYED', 'OPEN']);
  });
});
