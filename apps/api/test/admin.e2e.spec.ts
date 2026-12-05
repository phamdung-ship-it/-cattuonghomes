import { cookies, eventually, PASSWORD, useApp } from './harness';

const { ctx, http, createUser, signInAs } = useApp();
const ctxHold = (userId: string, positionCode: string) => ctx.prisma.positionHolder.create({ data: { userId, positionCode, startsOn: new Date('2026-01-01') } });
const admin = () => signInAs('quantri', [], { systemAdmin: true });

describe('accounts', () => {
  it('pages, searches without accents and never sends password hashes', async () => {
    const { cookie } = await admin();
    for (let i = 0; i < 25; i++) await createUser(`nv${String(i).padStart(2, '0')}`, { fullName: `Nhân viên ${i}`, search: `nv${i} nhan vien ${i}` });
    await createUser('dung', { fullName: 'Phạm Dũng', search: 'dung pham dung' });

    const first = await http().get('/accounts?size=10&sort=username:asc').set('Cookie', cookie).expect(200);
    expect(first.body.total).toBe(27);
    expect(first.body.items).toHaveLength(10);
    expect(first.body.items[0]).not.toHaveProperty('passwordHash');
    const last = await http().get('/accounts?size=10&page=2').set('Cookie', cookie).expect(200);
    expect(last.body.items).toHaveLength(7);
    const found = await http().get('/accounts?q=Dũng').set('Cookie', cookie).expect(200);
    expect(found.body.items.map((u: { username: string }) => u.username)).toEqual(['dung']);
  });

  it('creates, edits, resets and deletes only an account never used', async () => {
    const { cookie } = await admin();
    const created = await http().post('/accounts').set('Cookie', cookie)
      .send({ username: ' KeToan ', fullName: 'Kế toán', password: 'tam-thoi-123', positions: ['HOME-FIN-02'] }).expect(201);
    expect(created.body).toMatchObject({ username: 'ketoan', mustChangePassword: true });
    await http().post('/accounts').set('Cookie', cookie).send({ username: 'ketoan', fullName: 'Trùng', password: 'tam-thoi-123', positions: ['HOME-FIN-02'] }).expect(409);
    await http().post('/accounts').set('Cookie', cookie).send({ username: 'yeu', fullName: 'Yếu', password: '12345678', positions: ['HOME-FIN-02'] }).expect(400);
    await http().post('/accounts').set('Cookie', cookie).send({ username: 'khongvitri', fullName: 'Chưa có vị trí', password: 'tam-thoi-123' }).expect(400);

    await http().patch(`/accounts/${created.body.id}`).set('Cookie', cookie).send({ fullName: 'Kế toán tổng hợp', email: '' }).expect(200);
    await http().post(`/accounts/${created.body.id}/reset-password`).set('Cookie', cookie).send({ password: 'mat-khau-moi-1' }).expect(200);
    await http().post('/auth/login').send({ username: 'ketoan', password: 'mat-khau-moi-1' }).expect(200);

    await http().delete(`/accounts/${created.body.id}`).set('Cookie', cookie).expect(409);
    const unused = await createUser('chuadung');
    await http().delete(`/accounts/${unused.id}`).set('Cookie', cookie).expect(200);

    // A deleted account waits in the bin and comes back whole, seats included.
    const bin = (await http().get('/accounts/deleted/list').set('Cookie', cookie).expect(200)).body;
    expect(bin).toEqual([expect.objectContaining({ id: unused.id, username: 'chuadung' })]);
    await http().post(`/accounts/deleted/${unused.id}/restore`).set('Cookie', cookie).expect(201);
    expect(await ctx.prisma.user.findUnique({ where: { id: unused.id }, select: { username: true } })).toEqual({ username: 'chuadung' });
    expect((await http().get('/accounts/deleted/list').set('Cookie', cookie).expect(200)).body).toEqual([]);
  });

  it('signs a disabled account out of every device', async () => {
    const { cookie } = await admin();
    const user = await createUser('nghiviec');
    const login = await http().post('/auth/login').send({ username: 'nghiviec', password: PASSWORD }).expect(200);
    const access = `home_at=${cookies(login).home_at}`;
    await http().get('/me').set('Cookie', access).expect(200);
    await http().patch(`/accounts/${user.id}`).set('Cookie', cookie).send({ status: 'DISABLED' }).expect(200);
    await http().post('/auth/refresh').set('Cookie', `home_rt=${cookies(login).home_rt}`).expect(401);
    // The access token still has minutes to run, yet the data is closed to it at once (QA 02/12).
    await http().get('/me').set('Cookie', access).expect(401);
  });

  it('refuses people without the right, and admins locking themselves out', async () => {
    const { cookie: staff } = await signInAs('ketoan', ['HOME-FIN-02']);
    await http().get('/accounts').set('Cookie', staff).expect(403);
    const { user, cookie } = await admin();
    await http().patch(`/accounts/${user.id}`).set('Cookie', cookie).send({ status: 'DISABLED' }).expect(400);
    await http().delete(`/accounts/${user.id}`).set('Cookie', cookie).expect(400);
  });
});

describe('positions and holders', () => {
  it('fills a seat over a period, and the holder gets its rights at the next sign-in', async () => {
    const { cookie } = await signInAs('truongphong', ['HOME-ADM-01']);
    const person = await createUser('kiemsoat');
    const added = await http().post('/positions/HOME-IC-01/holders').set('Cookie', cookie).send({ userId: person.id, startsOn: '2026-01-01' }).expect(201);
    await http().post('/positions/HOME-IC-01/holders').set('Cookie', cookie).send({ userId: person.id, startsOn: '2026-02-01', endsOn: '2026-01-01' }).expect(400);

    const login = await http().post('/auth/login').send({ username: 'kiemsoat', password: PASSWORD }).expect(200);
    const ic = `home_at=${cookies(login).home_at}`;
    await http().get('/audit-log').set('Cookie', ic).expect(200);
    await http().post('/legal-entities').set('Cookie', ic).send({ code: 'CT', name: 'Cát Tường' }).expect(403);

    await http().patch(`/position-holders/${added.body.id}`).set('Cookie', cookie).send({ endsOn: '2026-03-31' }).expect(200);
    const history = await http().get('/positions/HOME-IC-01/holders').set('Cookie', cookie).expect(200);
    expect(history.body[0]).toMatchObject({ endsOn: '2026-03-31T00:00:00.000Z', user: { id: person.id } });
    await http().delete(`/position-holders/${added.body.id}`).set('Cookie', cookie).expect(200);
    await http().delete(`/position-holders/${added.body.id}`).set('Cookie', cookie).expect(404);
  });
});

describe('one person, one seat at a time', () => {
  it('refuses the same person twice in a seat for overlapping periods', async () => {
    const { cookie } = await admin();
    const created = await http().post('/accounts').set('Cookie', cookie)
      .send({ username: 'giamdoc', fullName: 'Giám đốc', password: 'tam-thoi-123', positions: ['HOME-BOD-01'] }).expect(201);
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' });
    const twice = await http().post('/positions/HOME-BOD-01/holders').set('Cookie', cookie).send({ userId: created.body.id, startsOn: today }).expect(409);
    expect(twice.body.message).toContain('Giám đốc đã giữ vị trí HOME-BOD-01');

    const other = await createUser('cu');
    const past = await http().post('/positions/HOME-BOD-01/holders').set('Cookie', cookie).send({ userId: other.id, startsOn: '2025-01-01', endsOn: '2025-06-30' }).expect(201);
    await http().post('/positions/HOME-BOD-01/holders').set('Cookie', cookie).send({ userId: other.id, startsOn: '2025-07-01', endsOn: '2025-12-31' }).expect(201);
    await http().patch(`/position-holders/${past.body.id}`).set('Cookie', cookie).send({ endsOn: '2025-08-01' }).expect(409);
  });
});

describe('account seats', () => {
  it('gives a new account its seats from today and moves them without losing history', async () => {
    const { cookie } = await admin();
    const created = await http().post('/accounts').set('Cookie', cookie)
      .send({ username: 'qs.an', fullName: 'Chuyên viên QS', password: 'tam-thoi-123', positions: ['HOME-PMO-04'] }).expect(201);
    const listed = await http().get('/accounts?position=HOME-PMO-04').set('Cookie', cookie).expect(200);
    expect(listed.body.items.map((u: { username: string; positions: string[] }) => [u.username, u.positions])).toEqual([['qs.an', ['HOME-PMO-04']]]);

    const old = await createUser('lau');
    await http().put(`/accounts/${created.body.id}/positions`).set('Cookie', cookie).send({ positions: ['HOME-PMO-01'] }).expect(200);
    // Taken today by mistake, so the PMO-04 row is gone rather than ended.
    expect(await http().get('/positions/HOME-PMO-04/holders').set('Cookie', cookie).then((r) => r.body)).toEqual([]);

    await http().post('/positions/HOME-PMO-03/holders').set('Cookie', cookie).send({ userId: old.id, startsOn: '2026-01-01' }).expect(201);
    await http().put(`/accounts/${old.id}/positions`).set('Cookie', cookie).send({ positions: [] }).expect(200);
    const history = await http().get('/positions/HOME-PMO-03/holders').set('Cookie', cookie).expect(200);
    expect(history.body).toHaveLength(1);
    expect(history.body[0].endsOn).not.toBeNull();
    await http().put(`/accounts/${old.id}/positions`).set('Cookie', cookie).send({ positions: ['NOPE'] }).expect(400);
  });
});

describe('positions as data', () => {
  it('adds a seat with its own rights, and the holder signs in with them', async () => {
    const { cookie } = await signInAs('truongphong', ['HOME-ADM-01']);
    await http().post('/departments').set('Cookie', cookie).send({ code: 'qc', name: 'Quản lý chất lượng' }).expect(201);
    await http().post('/positions').set('Cookie', cookie)
      .send({ code: 'home-qc-01', title: 'Chuyên viên QA/QC', department: 'QC', level: 'L3', reportsTo: 'HOME-PMO-01', permissions: ['catalog.items'] }).expect(201);
    await http().post('/positions').set('Cookie', cookie).send({ code: 'MANAGER', title: 'x', department: 'QC', level: 'L3' }).expect(400);
    await http().post('/positions').set('Cookie', cookie).send({ code: 'HOME-QC-02', title: 'x', department: 'NONE', level: 'L3' }).expect(409);
    await http().post('/positions').set('Cookie', cookie).send({ code: 'HOME-QC-03', title: 'x', department: 'QC', level: 'L3', permissions: ['no.such'] }).expect(400);

    const { cookie: qc } = await signInAs('qaqc', ['HOME-QC-01']);
    await http().post('/standard-items').set('Cookie', qc).send({}).expect(400);

    const page = await http().get('/positions?department=QC&q=chuyen vien qa').set('Cookie', cookie).expect(200);
    expect(page.body.items).toEqual([expect.objectContaining({ code: 'HOME-QC-01', departmentName: 'Quản lý chất lượng', holders: [expect.objectContaining({ fullName: 'qaqc' })] })]);
  });

  it('refuses a loop in the chart and deleting a seat with history', async () => {
    const { cookie } = await signInAs('truongphong', ['HOME-ADM-01']);
    await http().patch('/positions/HOME-BOD-01').set('Cookie', cookie).send({ reportsTo: 'HOME-PMO-01' }).expect(400);
    await http().delete('/positions/HOME-ADM-01').set('Cookie', cookie).expect(409);
    await http().delete('/positions/HOME-PMO-01').set('Cookie', cookie).expect(409);
    await http().delete('/positions/HOME-PMO-07').set('Cookie', cookie).expect(200);
    await http().delete('/departments/PMO').set('Cookie', cookie).expect(409);
  });

  it('takes the approval role from the seat', async () => {
    const { cookie } = await signInAs('truongphong', ['HOME-ADM-01']);
    await http().patch('/positions/HOME-IC-01').set('Cookie', cookie).send({ approvalRole: 'APPROVE', permissions: [] }).expect(200);
    const { cookie: ic } = await signInAs('kiemsoat', ['HOME-IC-01']);
    await http().get('/audit-log').set('Cookie', ic).expect(403);
  });
});

describe('legal entities', () => {
  it('runs the whole catalogue cycle with paging and readable refusals', async () => {
    const { cookie } = await admin();
    await http().post('/legal-entities').set('Cookie', cookie).send({ code: 'ct', name: 'Công ty CP Cát Tường', taxCode: '2300123456' }).expect(201);
    await http().post('/legal-entities').set('Cookie', cookie).send({ code: 'CT', name: 'Trùng' }).expect(409);
    await http().post('/legal-entities').set('Cookie', cookie).send({ code: 'TN', name: 'Công ty CP TM và ĐTPT Thống Nhất', taxCode: '123' }).expect(400);
    await http().post('/legal-entities').set('Cookie', cookie).send({ code: 'TN', name: 'Công ty CP TM và ĐTPT Thống Nhất' }).expect(201);

    const page = await http().get('/legal-entities?size=1&q=thong nhat').set('Cookie', cookie).expect(200);
    expect(page.body).toEqual({ total: 1, items: [expect.objectContaining({ code: 'TN', taxCode: null })] });
    await http().patch('/legal-entities/TN').set('Cookie', cookie).send({ active: false }).expect(200);
    await http().delete('/legal-entities/TN').set('Cookie', cookie).expect(200);
    await http().delete('/legal-entities/TN').set('Cookie', cookie).expect(404);
  });
});

describe('delegations', () => {
  it('lends a seat for a time, shows it in the token, and keeps the record once revoked', async () => {
    const { cookie } = await admin();
    const deputy = await createUser('phogiamdoc');
    const now = Date.now();
    const created = await http().post('/delegations').set('Cookie', cookie).send({
      positionCode: 'HOME-BOD-01', toUserId: deputy.id, reason: 'Giám đốc Khối đi công tác',
      startsAt: new Date(now - 60_000).toISOString(), endsAt: new Date(now + 86_400_000).toISOString(),
    }).expect(201);

    const login = await http().post('/auth/login').send({ username: 'phogiamdoc', password: PASSWORD }).expect(200);
    const me = await http().get('/me').set('Cookie', `home_at=${cookies(login).home_at}`).expect(200);
    expect(me.body.positions.map((p: { code: string }) => p.code)).toEqual(['HOME-BOD-01']);

    const running = await http().get('/delegations?state=running').set('Cookie', cookie).expect(200);
    expect(running.body.total).toBe(1);
    await http().delete(`/delegations/${created.body.id}`).set('Cookie', cookie).expect(409);
    await http().post(`/delegations/${created.body.id}/revoke`).set('Cookie', cookie).expect(200);
    const ended = await http().get('/delegations?state=ended').set('Cookie', cookie).expect(200);
    expect(ended.body.items[0]).toMatchObject({ id: created.body.id, toUser: { id: deputy.id } });
  });

  it('refuses a period that ends before it starts', async () => {
    const { cookie } = await admin();
    const deputy = await createUser('phogiamdoc');
    await http().post('/delegations').set('Cookie', cookie).send({
      positionCode: 'HOME-BOD-01', toUserId: deputy.id, reason: 'x', startsAt: '2027-02-02T00:00:00Z', endsAt: '2027-02-01T00:00:00Z',
    }).expect(400);
  });
});

describe('audit log', () => {
  it('records each change with who did it, newest first, paged', async () => {
    const { cookie, user } = await admin();
    await http().post('/legal-entities').set('Cookie', cookie).send({ code: 'CT', name: 'Cát Tường' }).expect(201);
    await http().post('/legal-entities').set('Cookie', cookie).send({ code: 'CT', name: 'Cát Tường' }).expect(409);
    const res = await eventually(() => http().get('/audit-log?size=2&path=/legal-entities').set('Cookie', cookie).expect(200), (r) => r.body.total === 2);
    expect(res.body.total).toBe(2);
    expect(res.body.items.map((r: { status: number }) => r.status)).toEqual([409, 201]);
    expect(res.body.items[0]).toMatchObject({ userId: user.id, userName: 'quantri', method: 'POST' });
  });
});

describe('quick search', () => {
  it('finds data without accents and hides kinds the person may not open', async () => {
    const { cookie } = await admin();
    await createUser('dung', { fullName: 'Phạm Dũng', search: 'dung pham dung' });
    const hits = await http().get('/search?q=pham dung').set('Cookie', cookie).expect(200);
    expect(hits.body).toContainEqual({ kind: 'Tài khoản', title: 'Phạm Dũng', detail: 'dung', href: '/tai-khoan?q=dung' });
    const rule = await http().get('/search?q=tạm ứng').set('Cookie', cookie).expect(200);
    expect(rule.body.some((h: { href: string }) => h.href.startsWith('/ma-tran-duyet/'))).toBe(true);

    const { cookie: staff } = await signInAs('ketoan', ['HOME-FIN-02']);
    const limited = await http().get('/search?q=pham dung').set('Cookie', staff).expect(200);
    expect(limited.body.filter((h: { kind: string }) => h.kind === 'Tài khoản')).toEqual([]);
    await http().get('/search?q=pham').expect(401);
  });
});

describe('account managers cannot widen their own rights', () => {
  it('keeps system admin and other people\'s seats out of reach of an IT seat', async () => {
    const it4 = await signInAs('it.thu', ['HOME-ADM-04']);
    const boss = await createUser('quantri.goc', { systemAdmin: true });
    const staff = await createUser('nv.thu');

    await http().post('/accounts').set('Cookie', it4.cookie).send({ username: 'nv.moi', fullName: 'Nhân viên mới', password: 'tam-thoi-123', systemAdmin: true }).expect(403);
    await http().patch(`/accounts/${it4.user.id}`).set('Cookie', it4.cookie).send({ systemAdmin: true }).expect(403);
    await http().patch(`/accounts/${staff.id}`).set('Cookie', it4.cookie).send({ systemAdmin: true }).expect(403);
    await http().post(`/accounts/${boss.id}/reset-password`).set('Cookie', it4.cookie).send({ password: 'chiem-quyen-1' }).expect(403);
    await http().post(`/accounts/${boss.id}/reset-2fa`).set('Cookie', it4.cookie).expect(403);
    await http().patch(`/accounts/${boss.id}`).set('Cookie', it4.cookie).send({ status: 'DISABLED' }).expect(403);

    await http().put(`/accounts/${it4.user.id}/positions`).set('Cookie', it4.cookie).send({ positions: ['HOME-ADM-04', 'HOME-BOD-01'] }).expect(403);
    await http().post('/positions/HOME-BOD-01/holders').set('Cookie', it4.cookie).send({ userId: it4.user.id, startsOn: '2026-12-01' }).expect(403);
    const from = new Date(Date.now() + 60_000).toISOString(), to = new Date(Date.now() + 86_400_000).toISOString();
    await http().post('/delegations').set('Cookie', it4.cookie).send({ positionCode: 'HOME-BOD-01', toUserId: it4.user.id, startsAt: from, endsAt: to, reason: 'Tự ủy quyền' }).expect(403);

    // The ordinary job still works: seats and delegations for someone else.
    await http().put(`/accounts/${staff.id}/positions`).set('Cookie', it4.cookie).send({ positions: ['HOME-FIN-02'] }).expect(200);
    await http().post('/delegations').set('Cookie', it4.cookie).send({ positionCode: 'HOME-FIN-02', toUserId: staff.id, startsAt: from, endsAt: to, reason: 'Nghỉ phép' }).expect(201);

    const root = await admin();
    await http().patch(`/accounts/${staff.id}`).set('Cookie', root.cookie).send({ systemAdmin: true }).expect(200);
  });

  it('sends the rights of a new seat to the director like a change to an existing one', async () => {
    await ctx.prisma.parameter.update({ where: { code: 'TS-QUYEN-CAN-DUYET' }, data: { value: 'true' } });
    await createUser('gd.khoi').then((u) => ctxHold(u.id, 'HOME-BOD-01'));
    const it4 = await signInAs('it.vitri', ['HOME-ADM-04']);
    const res = await http().post('/positions').set('Cookie', it4.cookie)
      .send({ code: 'HOME-ADM-09', title: 'Chuyên viên thử', department: 'ADM', level: 'L3', permissions: ['system.accounts'] }).expect(202);
    expect(res.body.permissions).toEqual([]);
    expect(res.body.accessChange.status).toBe('PENDING');
  });
});
