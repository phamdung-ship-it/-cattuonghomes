import { createLocalJWKSet, jwtVerify } from 'jose';
import { AUDIENCE, ISSUER } from '../src/auth/token.service';
import { codeAt, stepAt } from '../src/auth/totp';
import { cookies, eventually, PASSWORD, useApp } from './harness';

const { ctx, http, createUser: create, signInAs } = useApp();
const createUser = (username: string, password: string, extra: Record<string, unknown> = {}) => create(username, extra, password);

describe('sign-in', () => {
  it('signs in and the token carries the positions held today, own and delegated', async () => {
    const user = await createUser('ketoantruong', 'dung-mat-khau');
    const now = Date.now();
    await ctx.prisma.positionHolder.createMany({
      data: [
        { userId: user.id, positionCode: 'HOME-FIN-01', startsOn: new Date('2026-01-01') },
        { userId: user.id, positionCode: 'HOME-FIN-02', startsOn: new Date('2026-01-01'), endsOn: new Date('2026-02-01') },
      ],
    });
    await ctx.prisma.delegation.create({
      data: { toUserId: user.id, positionCode: 'HOME-BOD-01', startsAt: new Date(now - 60_000), endsAt: new Date(now + 86_400_000), reason: 'Đi công tác', createdBy: user.id },
    });

    const login = await http().post('/auth/login').send({ username: 'KeToanTruong', password: 'dung-mat-khau' }).expect(200);
    const { home_at, home_rt } = cookies(login);
    expect(home_at && home_rt).toBeTruthy();

    const jwks = await http().get('/.well-known/jwks.json').expect(200);
    const { payload } = await jwtVerify(home_at, createLocalJWKSet(jwks.body), { issuer: ISSUER, audience: AUDIENCE });
    expect(payload.sub).toBe(user.id);
    expect(payload.positions).toEqual(['HOME-BOD-01', 'HOME-FIN-01']);

    const me = await http().get('/me').set('Cookie', `home_at=${home_at}`).expect(200);
    expect(me.body.positions.map((p: { code: string }) => p.code)).toEqual(['HOME-BOD-01', 'HOME-FIN-01']);

    const audit = await eventually(() => ctx.prisma.auditLog.findMany(), (rows) => rows.length > 0);
    expect(audit).toMatchObject([{ method: 'POST', path: '/auth/login', status: 200 }]);
  });

  it('gives the same answer for an unknown username and a wrong password', async () => {
    await createUser('ketoan', 'dung-mat-khau');
    const wrong = await http().post('/auth/login').send({ username: 'ketoan', password: 'sai' }).expect(401);
    const unknown = await http().post('/auth/login').send({ username: 'khongco', password: 'sai' }).expect(401);
    expect(wrong.body.message).toBe(unknown.body.message);
  });

  it('locks the account after too many wrong passwords, even for the right one', async () => {
    await createUser('ketoan', 'dung-mat-khau');
    for (let i = 0; i < 3; i++) {
      await http().post('/auth/login').send({ username: 'ketoan', password: 'sai' }).expect(401);
    }
    const locked = await http().post('/auth/login').send({ username: 'ketoan', password: 'dung-mat-khau' }).expect(401);
    expect(locked.body.message).toContain('tạm khoá');
  });

  it('refuses a disabled account', async () => {
    await createUser('danghi', 'dung-mat-khau', { status: 'DISABLED' });
    await http().post('/auth/login').send({ username: 'danghi', password: 'dung-mat-khau' }).expect(401);
  });

  it('rejects a malformed sign-in body before touching the database', async () => {
    await http().post('/auth/login').send({ username: 'ketoan' }).expect(400);
    await http().post('/auth/login').send({ username: 'ketoan', password: 'x', role: 'admin' }).expect(400);
  });

  it('refuses /me without a token', async () => {
    await http().get('/me').expect(401);
  });
});

describe('sessions', () => {
  it('rotates the refresh token: the old one stops working', async () => {
    await createUser('ketoan', 'dung-mat-khau');
    const login = await http().post('/auth/login').send({ username: 'ketoan', password: 'dung-mat-khau' }).expect(200);
    const first = cookies(login).home_rt;

    const refreshed = await http().post('/auth/refresh').set('Cookie', `home_rt=${first}`).expect(200);
    expect(cookies(refreshed).home_rt).not.toBe(first);
    await http().post('/auth/refresh').set('Cookie', `home_rt=${first}`).expect(401);
  });

  it("keeps the session when another environment's cookies come along under the same names", async () => {
    await createUser('stg', 'dung-mat-khau');
    const login = await http().post('/auth/login').send({ username: 'stg', password: 'dung-mat-khau' }).expect(200);
    const mine = cookies(login);
    // Production's parent-domain cookies reach staging first, under the same names.
    await http().get('/me').set('Cookie', `home_at=from-production; home_at=${mine.home_at}`).expect(200);
    const r = await http().post('/auth/refresh').set('Cookie', `home_rt=from-production; home_rt=${mine.home_rt}`).expect(200);
    expect(cookies(r).home_rt).toBeTruthy();
  });

  it('logs out: the refresh token is revoked', async () => {
    await createUser('ketoan', 'dung-mat-khau');
    const login = await http().post('/auth/login').send({ username: 'ketoan', password: 'dung-mat-khau' }).expect(200);
    const rt = cookies(login).home_rt;
    await http().post('/auth/logout').set('Cookie', `home_rt=${rt}`).expect(200);
    await http().post('/auth/refresh').set('Cookie', `home_rt=${rt}`).expect(401);
  });

  it('stops refreshing once the account is disabled', async () => {
    const user = await createUser('ketoan', 'dung-mat-khau');
    const login = await http().post('/auth/login').send({ username: 'ketoan', password: 'dung-mat-khau' }).expect(200);
    await ctx.prisma.user.update({ where: { id: user.id }, data: { status: 'DISABLED' } });
    await http().post('/auth/refresh').set('Cookie', `home_rt=${cookies(login).home_rt}`).expect(401);
  });
});

describe('positions', () => {
  it('lists every position with who holds it today', async () => {
    const user = await createUser('ketoan', 'dung-mat-khau', { fullName: 'Nguyễn Văn An' });
    await ctx.prisma.positionHolder.create({ data: { userId: user.id, positionCode: 'HOME-FIN-02', startsOn: new Date('2026-01-01') } });
    const login = await http().post('/auth/login').send({ username: 'ketoan', password: 'dung-mat-khau' }).expect(200);
    const res = await http().get('/positions?size=50').set('Cookie', `home_at=${cookies(login).home_at}`).expect(200);
    expect(res.body.total).toBe(28);
    expect(res.body.items.find((p: { code: string }) => p.code === 'HOME-FIN-02').holders).toEqual([{ id: user.id, fullName: 'Nguyễn Văn An', employeeCode: 'KETOAN' }]);
    await http().get('/positions').expect(401);
  });
});

describe('two-factor sign-in', () => {
  it('asks for a code once enabled, never takes the same code twice, and can be reset by an admin', async () => {
    const { user, cookie } = await signInAs('ketoan');
    const setup = await http().post('/auth/2fa/setup').set('Cookie', cookie).expect(200);
    expect(setup.body.qr).toMatch(/^data:image\/png;base64,/);
    await http().post('/auth/2fa/enable').set('Cookie', cookie).send({ otp: '000000' }).expect(400);
    const now = stepAt(new Date());
    await http().post('/auth/2fa/enable').set('Cookie', cookie).send({ otp: codeAt(setup.body.secret, now) }).expect(200);

    const asked = await http().post('/auth/login').send({ username: 'ketoan', password: PASSWORD }).expect(401);
    expect(asked.body.needOtp).toBe(true);
    // The code that enabled it is spent; the next step's code is not.
    await http().post('/auth/login').send({ username: 'ketoan', password: PASSWORD, otp: codeAt(setup.body.secret, now) }).expect(401);
    const next = codeAt(setup.body.secret, now + 1);
    await http().post('/auth/login').send({ username: 'ketoan', password: PASSWORD, otp: next }).expect(200);
    await http().post('/auth/login').send({ username: 'ketoan', password: PASSWORD, otp: next }).expect(401);

    const admin = await signInAs('quantri', [], { systemAdmin: true });
    await http().post(`/accounts/${user.id}/reset-2fa`).set('Cookie', admin.cookie).expect(200);
    await http().post('/auth/login').send({ username: 'ketoan', password: PASSWORD }).expect(200);
  });
});
