import { DHP_SOURCES, moneyText, seedSources } from '../src/catalog/sources.controller';
import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();

describe('reconciling what papers say (BD-08)', () => {
  it('lists fields the papers disagree on until one value is chosen with its basis', async () => {
    const { cookie } = await signInAs('tp', ['HOME-PMO-01']);
    const { cookie: site } = await signInAs('gs', ['HOME-PMO-05']);
    await ctx.prisma.project.create({ data: { code: '08', name: 'Đại Hưng Phát', search: 'dai hung phat' } });
    expect(await seedSources(ctx.prisma, '08', DHP_SOURCES)).toBe(14);
    expect(await seedSources(ctx.prisma, '08', DHP_SOURCES)).toBe(0);

    const list = (await http().get('/source-values?project=08').set('Cookie', cookie).expect(200)).body as { field: string; conflict: boolean; values: { id: string; value: string }[] }[];
    expect(list.filter((f) => f.conflict)).toHaveLength(6);
    const tmdt = list.find((f) => f.field === 'Tổng mức đầu tư')!;
    const pick = tmdt.values.find((v) => v.value === '3.862 tỷ')!;
    await http().post(`/source-values/${pick.id}/choose`).set('Cookie', site).send({ basis: 'x' }).expect(403);
    await http().post(`/source-values/${pick.id}/choose`).set('Cookie', cookie).send({ basis: 'QĐ phê duyệt chủ trương 2025' }).expect(201);
    expect((await ctx.prisma.project.findUniqueOrThrow({ where: { code: '08' } })).totalInvestment?.toFixed(0)).toBe('3862000000000');
    expect(await ctx.prisma.masterChange.findFirst({ where: { projectCode: '08', field: 'Tổng mức đầu tư' } })).toMatchObject({ after: '3.862 tỷ' });
    const after = (await http().get('/source-values?project=08').set('Cookie', cookie).expect(200)).body as { field: string; conflict: boolean }[];
    expect(after.filter((f) => f.conflict)).toHaveLength(5);
    await http().delete(`/source-values/${pick.id}`).set('Cookie', cookie).expect(409);
    expect([moneyText('2.700 tỷ (dự kiến)'), moneyText('Xã Tam Đa')]).toEqual(['2700000000000', null]);

    // BD-02: the governance map's blocks, each with its figure and the screen it opens.
    const blocks = (await http().get('/control/08/governance').set('Cookie', cookie).expect(200)).body as { key: string; href: string; alert: boolean }[];
    expect(blocks.map((b) => b.key)).toEqual(['contacts', 'process', 'people', 'schedule', 'cost', 'contracts', 'quality', 'risks', 'reports']);
    expect(blocks.find((b) => b.key === 'people')).toMatchObject({ alert: true, href: '/phan-cong?project=08' });
  });
});
