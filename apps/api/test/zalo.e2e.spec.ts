import { createHash } from 'node:crypto';
import { ZaloController } from '../src/zalo/zalo.controller';
import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();

const APP_ID = '1234567890';
const APP_SECRET = 'app-secret-xyz';
const OA_SECRET = 'oa-secret-abc';

/** Zalo in memory: token endpoint, OA info, user profiles, eSMS balance; records each call. */
function fakeZalo(profiles: Record<string, { display_name: string; shared_info?: { name?: string; phone?: string } }> = {}) {
  const calls: string[] = [];
  let n = 0;
  const json = (v: unknown) => new Response(JSON.stringify(v), { status: 200, headers: { 'content-type': 'application/json' } });
  const fn = async (url: string, init: RequestInit = {}) => {
    const u = new URL(url);
    if (u.pathname === '/v4/oa/access_token') {
      const form = new URLSearchParams(String(init.body));
      calls.push(`token ${form.get('grant_type')} ${(init.headers as Record<string, string>).secret_key === APP_SECRET ? 'secret-ok' : 'secret-bad'} ${form.get('code_verifier') ? 'pkce' : ''}`.trim());
      n++;
      return json({ access_token: `at${n}`, refresh_token: `rt${n}`, expires_in: '90000' });
    }
    if (u.pathname === '/v2.0/oa/getoa') return json({ error: 0, data: { oa_id: 'OA-1', name: 'Cát Tường Group Bắc Ninh' } });
    if (u.pathname === '/v3.0/oa/user/detail') {
      const uid = (JSON.parse(u.searchParams.get('data')!) as { user_id: string }).user_id;
      calls.push(`profile ${uid}`);
      return json({ error: 0, data: profiles[uid] ?? { display_name: '' } });
    }
    if (u.hostname === 'rest.esms.vn') {
      const b = JSON.parse(String(init.body)) as { ApiKey: string; SecretKey: string };
      return json(b.SecretKey === 'esms-secret' ? { CodeResponse: '100', Balance: 250000 } : { CodeResponse: '101', ErrorMessage: 'Sai khóa' });
    }
    throw new Error(`unexpected ${url}`);
  };
  return { fn, calls };
}

const sign = (raw: string, timestamp: string, secret = OA_SECRET) => `mac=${createHash('sha256').update(APP_ID + raw + timestamp + secret).digest('hex')}`;
const event = (name: string, uid: string, text = '', ts = '1764900000000') => ({ app_id: APP_ID, event_name: name, timestamp: ts, sender: { id: uid }, recipient: { id: 'OA-1' }, message: { text, msg_id: `m${Math.random()}` } });
const post = (b: object, secret = OA_SECRET) => {
  const raw = JSON.stringify(b);
  return http().post('/zalo/webhook').set('Content-Type', 'application/json').set('X-ZEvent-Signature', sign(raw, String((b as { timestamp: string }).timestamp), secret)).send(raw);
};

describe('Kết nối Zalo', () => {
  it('keeps keys on the server, logs in with PKCE, and turns messages into customers and contact logs', async () => {
    const { cookie: it } = await signInAs('it', ['HOME-ADM-04']);
    const { cookie: sale } = await signInAs('kd', ['HOME-SAL-02']);
    await http().get('/zalo/settings').set('Cookie', sale).expect(403);
    await http().post('/zalo/oas').set('Cookie', sale).send({ label: 'x', appId: APP_ID, appSecret: 's' }).expect(403);

    const zalo = fakeZalo({ u2: { display_name: 'Lan', shared_info: { name: 'Nguyễn Thị Lan', phone: '84912345678' } } });
    const api = ctx.app.get(ZaloController);
    api.http = zalo.fn;

    await http().post('/zalo/oas').set('Cookie', it).send({ label: 'Bắc Ninh', appId: APP_ID }).expect(400);
    const saved = (await http().post('/zalo/oas').set('Cookie', it).send({ label: 'Bắc Ninh', appId: APP_ID, appSecret: APP_SECRET, oaSecret: OA_SECRET }).expect(201)).body;
    expect(JSON.stringify(saved)).not.toContain(APP_SECRET);
    expect(JSON.stringify(saved)).not.toContain(OA_SECRET);
    expect(saved.webhookUrl).toMatch(/\/api\/zalo\/webhook$/);
    const oa = saved.oas[0];
    expect(oa).toMatchObject({ appId: APP_ID, hasAppSecret: true, hasOaSecret: true, connected: false });

    // «Kết nối Zalo OA» → Zalo → our callback with the code and the state we signed.
    const { url } = (await http().get(`/zalo/oas/${oa.id}/connect`).set('Cookie', it).expect(200)).body as { url: string };
    const q = new URL(url).searchParams;
    expect(q.get('app_id')).toBe(APP_ID);
    expect(q.get('code_challenge')).toBeTruthy();
    await http().get(`/zalo/oauth/callback?code=c1&state=forged`).expect(302).expect('Location', /loi=/);
    await http().get(`/zalo/oauth/callback?code=c1&state=${encodeURIComponent(q.get('state')!)}`).expect(302).expect('Location', /ket-noi=ok/);
    expect(zalo.calls).toContain('token authorization_code secret-ok pkce');
    const after = (await http().get('/zalo/settings').set('Cookie', it).expect(200)).body;
    expect(after.oas[0]).toMatchObject({ connected: true, oaId: 'OA-1', oaName: 'Cát Tường Group Bắc Ninh' });
    expect(JSON.stringify(after)).not.toMatch(/"at1"|"rt1"/);
    expect((await http().post(`/zalo/oas/${oa.id}/check`).set('Cookie', it).expect(200)).body).toEqual({ oaId: 'OA-1', name: 'Cát Tường Group Bắc Ninh' });

    // A forged or unsigned event is refused.
    await post(event('user_send_text', 'u1', 'Xin giá căn 2 ngủ'), 'wrong').expect(403);
    await http().post('/zalo/webhook').set('Content-Type', 'application/json').send(JSON.stringify(event('user_send_text', 'u1', 'x'))).expect(403);

    // A new person: a customer from Zalo, one contact-log line per day.
    await post(event('user_send_text', 'u1', 'Xin giá căn 2 ngủ')).expect(200);
    await post(event('user_send_image', 'u1')).expect(200);
    // Someone already a customer by phone (shared with the OA) is linked, not created again.
    const known = await ctx.prisma.saleCustomer.create({ data: { code: 'KH-2026-0900', name: 'Nguyễn Thị Lan', phone: '0912345678', search: 'lan' } });
    await post(event('user_send_text', 'u2', 'Khi nào bàn giao?')).expect(200);
    await api.settled();

    const fromZalo = await ctx.prisma.saleCustomer.findMany({ where: { source: 'ZALO' } });
    expect(fromZalo).toHaveLength(1);
    expect(fromZalo[0]!.name).toBe('Khách Zalo u1');
    const logs = await ctx.prisma.saleInteraction.findMany({ where: { customerId: fromZalo[0]!.id } });
    expect(logs).toHaveLength(1);
    expect(logs[0]!.kind).toBe('MESSAGE');
    expect(logs[0]!.content).toMatch(/^Zalo OA Cát Tường Group Bắc Ninh\n\d\d:\d\d Xin giá căn 2 ngủ\n\d\d:\d\d \[Gửi ảnh\]$/);
    expect(await ctx.prisma.saleInteraction.count({ where: { customerId: known.id } })).toBe(1);
    expect(await ctx.prisma.zaloFollower.findFirst({ where: { uid: 'u2' } })).toMatchObject({ customerId: known.id });
    expect((await http().get('/zalo/settings').set('Cookie', it).expect(200)).body.oas[0].followers).toBe(2);

    // eSMS keys for ZNS: saved sealed, checked by the account balance.
    const z = (await http().put('/zalo/zns').set('Cookie', it).send({ apiKey: 'esms-key', secretKey: 'bad', oaId: 'OA-1', sandbox: true }).expect(200)).body;
    expect(z.zns).toEqual({ hasApiKey: true, hasSecretKey: true, oaId: 'OA-1', sandbox: true });
    await http().post('/zalo/zns/check').set('Cookie', it).expect(400).expect((r) => expect(r.body.message).toMatch(/Sai khóa/));
    await http().put('/zalo/zns').set('Cookie', it).send({ secretKey: 'esms-secret', oaId: 'OA-1', sandbox: false }).expect(200);
    expect((await http().post('/zalo/zns/check').set('Cookie', it).expect(200)).body).toEqual({ balance: 250000 });
    const stored = await ctx.prisma.znsSetting.findUnique({ where: { id: 1 } });
    expect(stored!.secretKey).not.toBe('esms-secret');
  });
});
