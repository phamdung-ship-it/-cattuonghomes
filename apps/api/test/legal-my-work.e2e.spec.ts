import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();

describe('Pháp chế «Việc của tôi», accounts and rights matrix', () => {
  beforeEach(() => ctx.prisma.$executeRawUnsafe('TRUNCATE "law_bulletin" CASCADE'));

  it('lists a legal approval waiting on my seat and, once returned, back on the sender with the reason', async () => {
    const { cookie: legal, user: legalUser } = await signInAs('phapche', ['HOME-ADM-02']);
    const { cookie: head } = await signInAs('tphc', ['HOME-ADM-01']);
    const b = await ctx.prisma.lawBulletin.create({ data: { code: 'BT-2026-0009', title: 'Bản tin thử', items: [{ headline: 'Luật mới', summary: 'Tóm tắt', points: ['Điểm 1'], advice: '' }], createdById: legalUser.id } });
    await http().post(`/legal/bulletins/${b.id}/submit`).set('Cookie', legal).expect(200);

    const waiting = (await http().get('/legal/my-work').set('Cookie', head).expect(200)).body;
    expect(waiting.waiting).toEqual([expect.objectContaining({ code: 'BT-2026-0009', sender: legalUser.fullName, status: 'PENDING' })]);
    expect(waiting.newLaws).toBe(0);
    const sent = (await http().get('/legal/my-work').set('Cookie', legal).expect(200)).body;
    expect(sent.waiting).toEqual([]);
    expect(sent.mine).toEqual([expect.objectContaining({ code: 'BT-2026-0009', status: 'PENDING' })]);

    await http().post(`/approvals/${waiting.waiting[0].id}/reject`).set('Cookie', head).send({ note: 'Thiếu nguồn' }).expect(200);
    expect((await http().get('/legal/my-work').set('Cookie', legal).expect(200)).body.mine).toEqual([expect.objectContaining({ status: 'REJECTED', returnNote: 'Thiếu nguồn' })]);
    expect((await http().get('/legal/my-work').set('Cookie', head).expect(200)).body.waiting).toEqual([]);
  });

  it('shows legal roles and the matrix to the head of Pháp chế only', async () => {
    const { cookie: other } = await signInAs('kinhdoanh', ['HOME-SAL-01']);
    const { cookie: head } = await signInAs('tphc', ['HOME-ADM-01']);
    await signInAs('phapche', ['HOME-ADM-02']);
    await http().get('/legal/roles').set('Cookie', other).expect(403);
    await http().get('/legal/rights-matrix').set('Cookie', other).expect(403);
    const roles = (await http().get('/legal/roles').set('Cookie', head).expect(200)).body as { username: string; roles: string[] }[];
    expect(roles.find((r) => r.username === 'phapche')?.roles).toContain('PCCV');
    expect(roles.find((r) => r.username === 'tphc')?.roles).toContain('PCTP');
    expect(roles.find((r) => r.username === 'kinhdoanh')?.roles).toEqual(['NDV']);
    const m = (await http().get('/legal/rights-matrix').set('Cookie', head).expect(200)).body;
    expect(m.roles.map((r: { code: string }) => r.code)).toEqual(['LD', 'NDV', 'NKY', 'PCCV', 'PCTP', 'QTHT']);
  });
});
