import ExcelJS from 'exceljs';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { importQlda } from '../scripts/import-qlda';
import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();

async function sheet(file: string, rows: unknown[][]) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('grdDetail');
  ws.addRow([]);
  ws.addRow([]);
  for (const r of rows) ws.addRow(r);
  await wb.xlsx.writeFile(file);
}

describe('projects, works, items and packages', () => {
  it('builds a cost code from its parts and refuses to delete what is in use', async () => {
    const { cookie } = await signInAs('pmo', ['HOME-PMO-01', 'HOME-PMO-04']);
    await http().post('/legal-entities').set('Cookie', (await signInAs('it', ['HOME-ADM-04'])).cookie).send({ code: 'CT', name: 'Cát Tường' }).expect(201);

    await http().post('/projects').set('Cookie', cookie).send({ code: '1', name: 'Sai mã' }).expect(400);
    await http().post('/projects').set('Cookie', cookie).send({ code: '11', name: 'Dự án mới', investorCode: 'XX' }).expect(409);
    await http().post('/projects').set('Cookie', cookie).send({ code: '11', name: 'Dự án mới', investorCode: 'CT', totalInvestment: 1_000_000_000, startsOn: '2027-01-01' }).expect(201);
    const work = await http().post('/works').set('Cookie', cookie).send({ projectCode: '11', part: '01', name: 'Nhà A', kind: 'CC' }).expect(201);
    expect(work.body.code).toBe('11.01');
    await http().post('/works').set('Cookie', cookie).send({ projectCode: '11', part: '01', name: 'Trùng' }).expect(409);
    await http().post('/standard-items').set('Cookie', cookie).send({ code: 'pc', name: 'Hệ thống PCCC' }).expect(201);

    const pkg = await http().post('/packages').set('Cookie', cookie).send({ workCode: '11.01', itemCode: 'PC', seq: '001', name: 'PCCC nhà A', budget: 2_500_000.5 }).expect(201);
    expect(pkg.body).toMatchObject({ code: '11.01.PC.001', status: 'PLANNED', budget: '2500000.5' });
    await http().patch('/packages/11.01.PC.001').set('Cookie', cookie).send({ status: 'TENDERING' }).expect(200);

    const found = await http().get('/packages?project=11&q=pccc&status=TENDERING').set('Cookie', cookie).expect(200);
    expect(found.body.total).toBe(1);
    expect(found.body.items[0].work.project).toMatchObject({ code: '11', name: 'Dự án mới' });
    const item = await http().get('/standard-items?project=11').set('Cookie', cookie).expect(200);
    expect(item.body.items.map((i: { code: string; projects: { code: string }[] }) => [i.code, i.projects.map((x) => x.code)])).toEqual([['PC', ['11']]]);

    await http().post('/projects').set('Cookie', cookie).send({ code: '13', name: 'Khu nhà ở xã hội dài dòng', displayName: 'Đông Tiến', stage: 'IN_PROGRESS' }).expect(201);
    const list = await http().get('/projects').set('Cookie', cookie).expect(200);
    expect(list.body.items[0].code).toBe('13');
    expect((await http().get('/projects?q=dong tien').set('Cookie', cookie).expect(200)).body.items.map((x: { code: string }) => x.code)).toEqual(['13']);
    await http().delete('/projects/13').set('Cookie', cookie).expect(200);
    await http().delete('/projects/11').set('Cookie', cookie).expect(409);
    await http().delete('/works/11.01').set('Cookie', cookie).expect(409);
    await http().delete('/standard-items/PC').set('Cookie', cookie).expect(409);
    await http().patch('/standard-items/PC').set('Cookie', cookie).send({ active: false }).expect(200);
    await http().post('/packages').set('Cookie', cookie).send({ workCode: '11.01', itemCode: 'PC', seq: '002', name: 'Gói khác' }).expect(400);

    await http().delete('/packages/11.01.PC.001').set('Cookie', cookie).expect(200);
    await http().delete('/works/11.01').set('Cookie', cookie).expect(200);
  });

  it('lets everyone read the catalogues but only their owners change them', async () => {
    const { cookie } = await signInAs('ketoan', ['HOME-FIN-02']);
    const groups = await http().get('/cost-groups').set('Cookie', cookie).expect(200);
    expect(groups.body.items.map((g: { code: string }) => g.code)).toEqual(['XD', 'TB', 'TV', 'QL', 'KH', 'DP', 'GP', 'LV']);
    await http().post('/projects').set('Cookie', cookie).send({ code: '12', name: 'X' }).expect(403);
    await http().patch('/cost-groups/XD').set('Cookie', cookie).send({ name: 'X' }).expect(403);
    const { cookie: chief } = await signInAs('ktt', ['HOME-FIN-01']);
    await http().patch('/cost-groups/XD').set('Cookie', chief).send({ name: 'Chi phí xây lắp' }).expect(200);
    await http().get('/projects').expect(401);
  });
});

describe('QLDA import', () => {
  it('fills the gaps the old files leave, reports them, and adds nothing on a second run', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'qlda-'));
    try {
      await sheet(join(dir, '2026_Danhmuc_Duan_fn.xlsx'), [
        ['Mã dự án', 'Tên dự án', 'Tên viết tắt', 'Đơn vị quản lý khối', 'Tình trạng thực tế'],
        ['07', 'Khu nhà ở xã hội Cát Tường Smart City', 'CTS', 'Công ty CP Cát Tường', 'Đang thực hiện'],
      ]);
      await sheet(join(dir, '2026_Danhmuc_Congtrinh_fn.xlsx'), [
        ['Mã công trình', 'Tên công trình', 'Dự án', 'Loại công trình'],
        ['07.02', 'Nhà M', '07', 'CC'],
      ]);
      await sheet(join(dir, '2026_Danhmuc_Hangmuc_fn.xlsx'), [
        ['Mã', 'Tên'],
        ['07.02.EC', 'Cung cấp và thi công ép cọc - Nhà M'],
        ['07.01.EC', 'Cung cấp và thi công ép cọc - Nhà KL'],
      ]);
      await sheet(join(dir, '2026_Danhmuc_Goithau_fn.xlsx'), [
        ['Mã', 'Tên', 'Tổng tiền'],
        ['07.02.EC.004', 'Ép cọc nhà M', 1_000_000],
        ['07.02.EC.004.', 'Trùng mã', 0],
        ['07.TV.DA.TTTC', '08. Thẩm tra thiết kế - DA CTS', 0],
        ['07.GPMB', 'Chi phí GPMB', 0],
      ]);

      const first = await importQlda(ctx.prisma, dir);
      expect(first.counts).toEqual({ projects: 1, works: 2, items: 2, packages: 2 });
      expect(first.invented).toEqual([
        'Công trình 07.TV «Tư vấn»: gói thầu có dùng nhưng danh mục công trình không có',
        'Hạng mục DA «Thẩm tra thiết kế»: gói thầu 07.TV.DA.TTTC có dùng nhưng thư viện không có',
      ]);
      expect(first.skipped).toHaveLength(2);
      expect(await ctx.prisma.project.findUnique({ where: { code: '07' } })).toMatchObject({ investorCode: 'CT', stage: 'IN_PROGRESS' });
      expect(await ctx.prisma.standardItem.findUnique({ where: { code: 'EC' } })).toMatchObject({ name: 'Cung cấp và thi công ép cọc' });

      await ctx.prisma.work.update({ where: { code: '07.02' }, data: { name: 'Nhà M (đã sửa)' } });
      const second = await importQlda(ctx.prisma, dir);
      expect(second.counts).toEqual({ projects: 0, works: 0, items: 0, packages: 0 });
      expect(await ctx.prisma.work.findUnique({ where: { code: '07.02' } })).toMatchObject({ name: 'Nhà M (đã sửa)' });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
