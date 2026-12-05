import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();

describe('related calendar layers (NV-05)', () => {
  it('lays the line before mine, the next one, my lot, milestones and bonds around my work', async () => {
    const { cookie } = await signInAs('gs', ['HOME-PMO-05']);
    await ctx.prisma.project.create({ data: { code: '12', name: 'Hồng Lĩnh', search: 'hong linh', active: true } });
    const prior = await ctx.prisma.scheduleTask.create({ data: { projectCode: '12', track: 'CONSTRUCTION', name: 'Cốt thép móng', ownerPosition: 'HOME-PMO-04', lotCode: 'G01', endsOn: new Date('2026-12-03') } });
    const mine = await ctx.prisma.scheduleTask.create({ data: { projectCode: '12', track: 'CONSTRUCTION', name: 'Đổ bê tông móng', ownerPosition: 'HOME-PMO-05', lotCode: 'G01', endsOn: new Date('2026-12-10'), links: [{ id: prior.id, type: 'FS', lag: 0 }] } });
    await ctx.prisma.scheduleTask.create({ data: { projectCode: '12', track: 'CONSTRUCTION', name: 'Xây tường', ownerPosition: 'HOME-PMO-04', lotCode: 'G01', endsOn: new Date('2026-12-20'), links: [{ id: mine.id, type: 'FS', lag: 0 }] } });
    await ctx.prisma.scheduleTask.create({ data: { projectCode: '12', track: 'CONSTRUCTION', name: 'Lắp điện', ownerPosition: 'HOME-PMO-03', lotCode: 'G01', endsOn: new Date('2026-12-15') } });
    await ctx.prisma.scheduleTask.create({ data: { projectCode: '12', track: 'CONSTRUCTION', name: 'Khởi công G02', milestone: true, endsOn: new Date('2026-12-28') } });
    const contract = await ctx.prisma.contract.create({ data: { projectCode: '12', lotCode: 'G01', number: 'HĐ-01', name: 'Thi công', contractor: 'Nhà thầu A', value: '1', status: 'ACTIVE' } });
    await ctx.prisma.contractBond.create({ data: { contractId: contract.id, kind: 'PERFORMANCE', number: 'BL-01', expiresOn: new Date('2026-12-31') } });

    const got = (await http().get('/tasks/layers?from=2026-11-30&to=2027-01-03').set('Cookie', cookie).expect(200)).body as { layer: string; title: string }[];
    expect(got.map((e) => [e.layer, e.title])).toEqual([
      ['links', 'Việc trước: Cốt thép móng'],
      ['lot', 'G01: Lắp điện'],
      ['links', 'Việc sau: Xây tường'],
      ['milestones', 'Khởi công G02'],
      ['deadlines', 'Hết hạn bảo lãnh BL-01 · Nhà thầu A'],
    ]);
  });
});
