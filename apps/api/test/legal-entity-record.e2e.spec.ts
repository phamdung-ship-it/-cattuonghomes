import { legalReminders } from '../src/legal/reminders';
import { NotificationsService } from '../src/notifications/notifications.service';
import { PrismaService } from '../src/prisma.service';
import { vnDay } from '../src/positions/positions';
import { addDays } from '../src/schedule/plan';
import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();

describe('legal entity record, registration changes and signing authorities (spec v3 §5)', () => {
  const t = vnDay(new Date());

  async function seats() {
    await ctx.prisma.legalEntity.create({ data: { code: 'CT', name: 'Công ty Cát Tường' } });
    const legal = await signInAs('phapche', ['HOME-ADM-02']);
    const head = await signInAs('truongphc', ['HOME-ADM-01']);
    const it = await signInAs('quantri', ['HOME-ADM-04']);
    const sales = await signInAs('kinhdoanh', ['HOME-SAL-01']);
    const signer = await signInAs('nguoiky', ['HOME-PMO-01']);
    return { legal, head, it, sales, signer };
  }

  /** Pháp chế prepares, the head of Pháp chế approves through the matrix: only then is the record written. */
  async function confirm(cookie: string, head: string, id: string, effectiveOn: string) {
    const { approvalId } = (await http().post(`/legal-entity-changes/${id}/submit`).set('Cookie', cookie).send({ effectiveOn }).expect(200)).body;
    await http().post(`/approvals/${approvalId}/approve`).set('Cookie', head).send({ note: 'Đồng ý' }).expect(200);
    return approvalId as string;
  }

  const record = async (cookie: string, on?: string) => (await http().get(`/legal-entities/CT/record${on ? `?on=${on}` : ''}`).set('Cookie', cookie).expect(200)).body;

  it('keeps every version by date, writes changes only once the head confirms, and hides shareholders (PN-02, PN-03, PN-05)', async () => {
    const { legal, head, it, sales, signer } = await seats();
    const L = legal.cookie;

    // The current facts are entered as an update with nothing filed.
    await http().post('/legal-entities/CT/changes').set('Cookie', sales.cookie).send({ title: 'Nhập', types: ['INFO'], filing: false }).expect(403);
    const c1 = (await http().post('/legal-entities/CT/changes').set('Cookie', L).send({ title: 'Nhập thông tin hiện hành', types: ['INFO'], filing: false }).expect(201)).body;
    expect(c1).toMatchObject({ code: expect.stringMatching(/^DKDN-\d{4}-0001$/), status: 'DRAFT' });
    const line = (id: string, b: object) => http().post(`/legal-entity-changes/${id}/lines`).set('Cookie', L).send(b);
    await line(c1.id, { kind: 'PROFILE', action: 'SET', field: 'charterCapital', value: '10 tỷ', proofSource: 'ERC' }).expect(400);
    await line(c1.id, { kind: 'PROFILE', action: 'SET', field: 'address', value: 'Số 1 Lê Lợi, Quận 1', proofSource: 'ERC' }).expect(201);
    await line(c1.id, { kind: 'PROFILE', action: 'SET', field: 'charterCapital', value: '10000000000', proofSource: 'ERC' }).expect(201);
    await line(c1.id, { kind: 'PROFILE', action: 'SET', field: 'form', value: 'JSC', proofSource: 'ERC' }).expect(201);
    await line(c1.id, { kind: 'OFFICER', action: 'ADD', role: 'LEGAL_REP', name: 'Nguyễn Văn Ký', userId: signer.user.id, idNumber: '079123456789', decision: '01/QĐ-HĐQT', proofSource: 'RESOLUTION' }).expect(201);
    await line(c1.id, { kind: 'MEMBER', action: 'ADD', memberKind: 'ORG', name: 'Tập đoàn Cát Tường', pct: 60, capital: '6000000000', proofSource: 'SHARE_REGISTER' }).expect(201);
    await line(c1.id, { kind: 'MEMBER', action: 'ADD', memberKind: 'PERSON', name: 'Trần Thị B', idNumber: '079000000001', pct: 40, capital: '4000000000', proofSource: 'SHARE_REGISTER' }).expect(201);

    // The preparer cannot confirm their own change; nothing reaches the record before the head approves.
    const { approvalId } = (await http().post(`/legal-entity-changes/${c1.id}/submit`).set('Cookie', L).send({ effectiveOn: '2024-01-15' }).expect(200)).body;
    await http().post(`/approvals/${approvalId}/approve`).set('Cookie', L).send({ note: 'tự duyệt' }).expect(403);
    expect((await record(L)).profile).toBeNull();
    await http().post(`/approvals/${approvalId}/approve`).set('Cookie', head.cookie).send({ note: 'Đồng ý' }).expect(200);
    const r1 = await record(L);
    expect(r1.profile.data).toMatchObject({ address: 'Số 1 Lê Lợi, Quận 1', charterCapital: '10000000000', form: 'JSC' });
    expect(r1.officers).toHaveLength(1);
    expect(r1.members.map((m: { data: { name: string } }) => m.data.name)).toEqual(['Tập đoàn Cát Tường', 'Trần Thị B']);
    expect((await http().get(`/legal-entity-changes/${c1.id}`).set('Cookie', L).expect(200)).body.status).toBe('APPLIED');
    await line(c1.id, { kind: 'PROFILE', action: 'SET', field: 'address', value: 'x', proofSource: 'ERC' }).expect(409);

    // PN-02: a capital change filed with the registry; the filing in progress never moves the official figure.
    const c2 = (await http().post('/legal-entities/CT/changes').set('Cookie', L).send({ title: 'Tăng vốn điều lệ lên 20 tỷ', types: ['CAPITAL'], filing: true }).expect(201)).body;
    await line(c2.id, { kind: 'PROFILE', action: 'SET', field: 'charterCapital', value: '20000000000', proofSource: 'ERC', proofNote: 'GCN thay đổi lần 3, trang 1' }).expect(201);
    await http().post(`/legal-entity-changes/${c2.id}/submit`).set('Cookie', L).send({ effectiveOn: '2025-03-01' }).expect(409);
    const step = (to: string, extra: object = {}) => http().post(`/legal-entity-changes/${c2.id}/status`).set('Cookie', L).send({ to, ...extra });
    await step('RESULT').expect(409);
    await step('FILED', { on: '2025-02-10', receiptNo: 'BN-123', authority: 'Sở Tài chính TP.HCM' }).expect(200);
    expect((await record(L)).profile.data.charterCapital).toBe('10000000000');
    await step('NEEDS_INFO').expect(400);
    await step('NEEDS_INFO', { note: 'Bổ sung biên bản họp' }).expect(200);
    await step('FILED').expect(200);
    await step('RESULT', { on: '2025-02-25' }).expect(200);
    expect((await record(L)).profile.data.charterCapital).toBe('10000000000');
    // The head sends it back once; it returns to «Có kết quả» with the reason.
    const back = (await http().post(`/legal-entity-changes/${c2.id}/submit`).set('Cookie', L).send({ effectiveOn: '2025-03-01' }).expect(200)).body;
    await http().post(`/approvals/${back.approvalId}/reject`).set('Cookie', head.cookie).send({ note: 'Sai ngày hiệu lực' }).expect(200);
    expect((await http().get(`/legal-entity-changes/${c2.id}`).set('Cookie', L).expect(200)).body).toMatchObject({ status: 'RESULT', returnNote: 'Sai ngày hiệu lực', receiptNo: 'BN-123' });
    await confirm(L, head.cookie, c2.id, '2025-03-01');
    expect((await record(L, '2025-02-28')).profile.data.charterCapital).toBe('10000000000');
    expect((await record(L)).profile.data.charterCapital).toBe('20000000000');

    // PN-05: the address moved in 2026; asking for 2025 still gives the old one.
    const c3 = (await http().post('/legal-entities/CT/changes').set('Cookie', L).send({ title: 'Đổi địa chỉ trụ sở', types: ['ADDRESS'], filing: true }).expect(201)).body;
    await line(c3.id, { kind: 'PROFILE', action: 'SET', field: 'address', value: 'Số 9 Nguyễn Huệ, Quận 1', proofSource: 'ERC' }).expect(201);
    await http().post(`/legal-entity-changes/${c3.id}/status`).set('Cookie', L).send({ to: 'FILED' }).expect(200);
    await http().post(`/legal-entity-changes/${c3.id}/status`).set('Cookie', L).send({ to: 'RESULT' }).expect(200);
    await confirm(L, head.cookie, c3.id, '2026-06-01');
    expect((await record(L, '2025-06-30')).profile.data).toMatchObject({ address: 'Số 1 Lê Lợi, Quận 1', charterCapital: '20000000000' });
    expect((await record(L)).profile.data.address).toBe('Số 9 Nguyễn Huệ, Quận 1');

    // PN-03: a shareholder leaves and another comes in from the share register, without a new certificate.
    const before = await record(L);
    const leaving = before.members.find((m: { data: { name: string } }) => m.data.name === 'Trần Thị B');
    const c4 = (await http().post('/legal-entities/CT/changes').set('Cookie', L).send({ title: 'Chuyển nhượng cổ phần', types: ['MEMBERS'], filing: false }).expect(201)).body;
    await line(c4.id, { kind: 'MEMBER', action: 'END', key: leaving.key, proofSource: 'SHARE_REGISTER' }).expect(201);
    await line(c4.id, { kind: 'MEMBER', action: 'ADD', memberKind: 'PERSON', name: 'Lê Văn C', pct: 40, capital: '8000000000', proofSource: 'SHARE_REGISTER', proofNote: 'Sổ cổ đông trang 4' }).expect(201);
    await http().post(`/legal-entity-changes/${c4.id}/status`).set('Cookie', L).send({ to: 'FILED' }).expect(409);
    await confirm(L, head.cookie, c4.id, '2026-09-01');
    const now = await record(L);
    expect(now.members.map((m: { data: { name: string }; proof: string }) => [m.data.name, m.proof])).toEqual([['Tập đoàn Cát Tường', 'Sổ đăng ký thành viên / cổ đông'], ['Lê Văn C', 'Sổ đăng ký thành viên / cổ đông']]);
    expect((await record(L, '2026-08-31')).members.map((m: { data: { name: string } }) => m.data.name)).toEqual(['Tập đoàn Cát Tường', 'Trần Thị B']);

    // Nothing was overwritten: every version is still there, and the database refuses to edit one.
    const versions = await ctx.prisma.legalEntityVersion.findMany({ where: { entityCode: 'CT', kind: 'PROFILE' }, orderBy: { validFrom: 'asc' } });
    expect(versions.map((v) => (v.data as { address: string }).address)).toEqual(['Số 1 Lê Lợi, Quận 1', 'Số 1 Lê Lợi, Quận 1', 'Số 9 Nguyễn Huệ, Quận 1']);
    await expect(ctx.prisma.legalEntityVersion.update({ where: { id: versions[0]!.id }, data: { proofNote: 'sửa' } })).rejects.toThrow(/append-only/);
    await expect(ctx.prisma.legalEntityVersion.delete({ where: { id: versions[0]!.id } })).rejects.toThrow(/append-only/);
    expect(now.history.length).toBe(8);
    await http().delete('/legal-entities/CT').set('Cookie', it.cookie).expect(409);

    // §5.5: shareholders and ID numbers stay with Pháp chế and leadership; the system admin sees the rest.
    const admin = await record(it.cookie);
    expect(admin.members).toBeNull();
    expect(admin.officers[0].data).not.toHaveProperty('idNumber');
    expect(admin.history.every((v: { kind: string }) => v.kind !== 'MEMBER')).toBe(true);
    expect((await http().get(`/legal-entity-changes/${c4.id}`).set('Cookie', it.cookie).expect(200)).body.lines.every((l: { hidden: boolean; after: unknown }) => l.hidden && l.after === null)).toBe(true);
    expect(now.officers[0].data.idNumber).toBe('079123456789');
    await http().get('/legal-entities/CT/record').set('Cookie', sales.cookie).expect(403);

    const overview = (await http().get('/legal-entities/overview').set('Cookie', L).expect(200)).body;
    expect(overview.items[0]).toMatchObject({ code: 'CT', formLabel: 'Công ty cổ phần', charterCapital: '20000000000', legalRep: 'Nguyễn Văn Ký', openChanges: 0 });

    // A draft may go; one already filed is cancelled instead.
    const c5 = (await http().post('/legal-entities/CT/changes').set('Cookie', L).send({ title: 'Nháp', types: ['OTHER'], filing: true }).expect(201)).body;
    await http().post(`/legal-entity-changes/${c5.id}/status`).set('Cookie', L).send({ to: 'FILED' }).expect(200);
    await http().delete(`/legal-entity-changes/${c5.id}`).set('Cookie', L).expect(409);
    await http().post(`/legal-entity-changes/${c5.id}/status`).set('Cookie', L).send({ to: 'CANCELLED', note: 'Nộp nhầm' }).expect(200);
    await http().delete(`/legal-entity-changes/${c1.id}`).set('Cookie', L).expect(409);
  });

  it('checks a signer against the legal representative and the powers of attorney, and reminds before they end (PN-04)', async () => {
    const { legal, head, sales, signer } = await seats();
    const L = legal.cookie;
    const c = (await http().post('/legal-entities/CT/changes').set('Cookie', L).send({ title: 'Người đại diện', types: ['LEGAL_REP'], filing: false }).expect(201)).body;
    await http().post(`/legal-entity-changes/${c.id}/lines`).set('Cookie', L).send({ kind: 'OFFICER', action: 'ADD', role: 'LEGAL_REP', name: 'Trưởng phòng', userId: head.user.id, proofSource: 'ERC' }).expect(201);
    await confirm(L, head.cookie, c.id, '2024-01-01');

    const check = async (userId: string, on: string, amount?: string) =>
      (await http().get(`/signing-authorities/check?userId=${userId}&entityCode=CT&on=${on}${amount ? `&amount=${amount}` : ''}`).set('Cookie', sales.cookie).expect(200)).body;
    expect(await check(head.user.id, '2026-03-01')).toMatchObject({ ok: true, basis: 'Người đại diện theo pháp luật' });
    expect(await check(signer.user.id, '2026-03-01')).toMatchObject({ ok: false, basis: '' });

    const poa = { number: '05/2026/UQ-CT', entityCode: 'CT', grantor: 'Trưởng phòng – Người đại diện theo pháp luật', granteeId: signer.user.id, granteeName: 'nguoiky', scope: 'Ký hợp đồng thi công', amountLimit: '5000000000', validFrom: '2026-01-01', validTo: '2026-06-30' };
    await http().post('/signing-authorities').set('Cookie', sales.cookie).send(poa).expect(403);
    await http().post('/signing-authorities').set('Cookie', L).send({ ...poa, validTo: '2025-12-01' }).expect(400);
    const a = (await http().post('/signing-authorities').set('Cookie', L).send(poa).expect(201)).body;
    expect(a).toMatchObject({ code: expect.stringMatching(/^UQ-\d{4}-0001$/), amountLimit: 5_000_000_000, verified: false });
    // Not a basis to sign until the head of Pháp chế verifies it; the one who entered it cannot.
    expect(await check(signer.user.id, '2026-03-01')).toMatchObject({ ok: false, basis: '' });
    await http().post(`/signing-authorities/${a.id}/verify`).set('Cookie', L).expect(403);
    await http().post(`/signing-authorities/${a.id}/verify`).set('Cookie', head.cookie).expect(200);

    expect(await check(signer.user.id, '2026-03-01')).toMatchObject({ ok: true, basis: 'Ủy quyền số 05/2026/UQ-CT' });
    expect(await check(signer.user.id, '2026-06-30')).toMatchObject({ ok: true });
    expect((await check(signer.user.id, '2026-03-01', '6000000000')).message).toContain('vượt hạn mức');
    // PN-04: past its end the picker warns.
    const late = await check(signer.user.id, '2026-07-15');
    expect(late).toMatchObject({ ok: false, authorityId: a.id });
    expect(late.message).toContain('đã hết hạn ngày 30/06/2026');

    await http().delete(`/signing-authorities/${a.id}`).set('Cookie', L).expect(409);
    await http().post(`/signing-authorities/${a.id}/revoke`).set('Cookie', L).send({ revokedOn: '2026-04-01' }).expect(400);
    await http().post(`/signing-authorities/${a.id}/revoke`).set('Cookie', L).send({ revokedOn: '2026-04-01', reason: 'Thay đổi nhân sự' }).expect(200);
    expect((await check(signer.user.id, '2026-05-01')).message).toContain('đã bị thu hồi từ 01/04/2026');
    expect(await check(signer.user.id, '2026-03-15')).toMatchObject({ ok: true });
    await http().patch(`/signing-authorities/${a.id}`).set('Cookie', L).send(poa).expect(409);

    // Reminders at 14 days and the day after the end go to the holder and Pháp chế, once each.
    const soon = (await http().post('/signing-authorities').set('Cookie', L).send({ ...poa, number: '06/2026/UQ-CT', validFrom: addDays(t, -30), validTo: addDays(t, 14) }).expect(201)).body;
    const gone = (await http().post('/signing-authorities').set('Cookie', L).send({ ...poa, number: '07/2026/UQ-CT', validFrom: addDays(t, -60), validTo: addDays(t, -1) }).expect(201)).body;
    const future = (await http().post('/signing-authorities').set('Cookie', L).send({ ...poa, number: '08/2026/UQ-CT', validFrom: addDays(t, 5), validTo: addDays(t, 90) }).expect(201)).body;
    const run = () => legalReminders(ctx.app.get(PrismaService), ctx.app.get(NotificationsService), new Date());
    await run();
    await run();
    const bells = (await ctx.prisma.notification.findMany({ where: { userId: signer.user.id } })).map((n) => n.title).sort();
    expect(bells).toEqual(['Ủy quyền số 06/2026/UQ-CT còn 14 ngày, hết hạn ' + addDays(t, 14).split('-').reverse().join('/'), `Ủy quyền số 07/2026/UQ-CT đã hết hạn ngày ${addDays(t, -1).split('-').reverse().join('/')}`]);
    expect(await ctx.prisma.notification.count({ where: { userId: legal.user.id, title: { startsWith: 'Ủy quyền số' } } })).toBe(2);

    const list = (await http().get('/signing-authorities').set('Cookie', L).expect(200)).body;
    expect(Object.fromEntries(list.items.map((x: { id: string; state: string }) => [x.id, x.state]))).toEqual({ [a.id]: 'revoked', [soon.id]: 'soon', [gone.id]: 'expired', [future.id]: 'pending' });
    await http().delete(`/signing-authorities/${future.id}`).set('Cookie', L).expect(200);
    await http().get('/signing-authorities').set('Cookie', sales.cookie).expect(403);
  });
});
