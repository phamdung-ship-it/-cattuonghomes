import { applyUnits } from '../scripts/load-khach-units';
import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();

describe('blocks of a project and units still missing from the Khối app', () => {
  it('lists every block the units name, keeps what is typed about it, and refuses to delete one with units', async () => {
    const { cookie: head } = await signInAs('tpkd', ['HOME-SAL-01']);
    await ctx.prisma.project.create({ data: { code: '07', name: 'Dự án Mẫu A' } });
    await ctx.prisma.saleUnit.createMany({ data: [
      { projectCode: '07', block: 'K', code: 'CTS-K-0201', kind: 'Căn hộ', floor: 2, status: 'AVAILABLE' },
      { projectCode: '07', block: 'K', code: 'CTS-K-0901', kind: 'Căn hộ', floor: 9, status: 'CONTRACTED' },
      { projectCode: '07', block: 'OTM.1', code: 'CTS-OTM.1-01', kind: 'Nhà liền kề', status: 'NOT_LAUNCHED' },
    ] });
    const list = (await http().get('/sale/buildings?project=07').set('Cookie', head).expect(200)).body;
    expect(list.items.find((b: { code: string }) => b.code === 'K')).toMatchObject({ name: 'Tòa K', kind: 'APARTMENT', floors: 9, units: 2, available: 1, sold: 1, id: null });
    expect(list.items.find((b: { code: string }) => b.code === 'OTM.1')).toMatchObject({ kind: 'ROW_HOUSE' });

    await http().put('/sale/buildings').set('Cookie', head).send({ projectCode: '07', code: 'K', name: 'Tòa K – Cát Tường Smart City', kind: 'APARTMENT', floors: 12 }).expect(200);
    await http().put('/sale/buildings').set('Cookie', head).send({ projectCode: '07', code: 'Z', kind: 'APARTMENT' }).expect(200);
    const after = (await http().get('/sale/buildings?project=07').set('Cookie', head).expect(200)).body.items;
    expect(after.find((b: { code: string }) => b.code === 'K')).toMatchObject({ name: 'Tòa K – Cát Tường Smart City', floors: 12 });
    const k = after.find((b: { code: string }) => b.code === 'K'), z = after.find((b: { code: string }) => b.code === 'Z');
    await http().delete(`/sale/buildings/${k.id}`).set('Cookie', head).expect(409);
    await http().delete(`/sale/buildings/${z.id}`).set('Cookie', head).expect(200);
  });

  it('creates the units still for sale that only the Khối app has, never the sold ones', async () => {
    await ctx.prisma.project.create({ data: { code: '06', name: 'Dự án Mẫu B' } });
    await ctx.prisma.saleUnit.create({ data: { projectCode: '06', block: 'H', code: 'TNS-H-0201', kind: 'Căn hộ', status: 'AVAILABLE' } });
    const spec = (code: string, block: string, state: string) => ({ code, floor: 3, bedrooms: 2, floorArea: 55.5, landArea: null, direction: 'TB', listPrice: 900000000.4, project: 'TNS', block, state });
    const r = await applyUnits(ctx.prisma as never, [spec('TNS-H-0201', 'H', 'con_ban'), spec('TNS-G-0301', 'G', 'con_ban'), spec('TNS-A-0301', 'A', 'chua_mo_ban'), spec('TNS-A-0302', 'A', 'da_ban_giao')], true, true);
    expect(r).toEqual({ matched: 1, theirsOnly: 3, created: 2 });
    expect(await ctx.prisma.saleUnit.findUniqueOrThrow({ where: { projectCode_code: { projectCode: '06', code: 'TNS-G-0301' } } })).toMatchObject({ block: 'G', status: 'AVAILABLE', kind: 'Căn hộ' });
    expect(await ctx.prisma.saleUnit.count({ where: { code: 'TNS-A-0302' } })).toBe(0);
  });
});
