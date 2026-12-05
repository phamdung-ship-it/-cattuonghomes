import ExcelJS from 'exceljs';
import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();

type Row = [code: number | string, name: string, doer?: string, days?: number, after?: string, actual?: Date | string, done?: string];

/** A workbook shaped like the Concept file: a title row, a two-row heading, codes reused across sheets. */
async function conceptFile(sheets: Record<string, Row[]>): Promise<Buffer> {
  const book = new ExcelJS.Workbook();
  for (const [name, rows] of Object.entries(sheets)) {
    const ws = book.addWorksheet(name);
    ws.addRow([`QUY TRÌNH ${name}`]);
    ws.addRow(['Mã', 'Nội dung công việc', 'Đơn vị thực hiện', 'Số ngày', 'Mối liên hệ', 'Thực tế', 'Tệp đã thực hiện']);
    ws.addRow(['', '', '', '', '', 'Ngày', '']);
    for (const r of rows) ws.addRow(r);
  }
  return Buffer.from(await book.xlsx.writeBuffer());
}

describe('project map, phase A (BD-03, BD-04, BD-05, BD-07)', () => {
  beforeEach(async () => {
    await ctx.prisma.project.create({ data: { code: '08', name: 'Đại Hưng Phát', search: 'dai hung phat', t1On: new Date('2026-12-01') } });
  });

  const file = () => conceptFile({
    'CT ĐT': [
      [32, 'Văn bản đề nghị gia hạn', 'Chủ đầu tư', 1, '', new Date('2023-01-10'), 'CV 12/2023'],
      [33, 'Sở Kế hoạch thẩm định', 'Sở KH&ĐT', 15, '32'],
      [44, 'Quyết định gia hạn', 'UBND tỉnh', 5, '999'],
    ],
    'KS XD': [
      [44, 'Hợp đồng khảo sát địa hình', 'Tư vấn', 1, '', '15/03/2020', 'HĐ 05'],
      [45, 'Báo cáo khảo sát', 'Tư vấn', 30, '44', '20/04/2020'],
    ],
    'Liên hệ': [[1, 'Sở Xây dựng']],
  });

  it('reports first, then writes phase A as plan lines the map and the gate read', async () => {
    const { cookie: legal } = await signInAs('phaply', ['HOME-PMO-02']);
    const { cookie: qs } = await signInAs('qs', ['HOME-PMO-04']);
    const buf = await file();
    await http().post('/concept/08/import').set('Cookie', qs).attach('file', buf, 'Concept DHP.xlsx').expect(403);

    const dry = (await http().post('/concept/08/import').set('Cookie', legal).attach('file', buf, 'Concept DHP.xlsx').expect(200)).body;
    expect(dry).toMatchObject({ applied: false, steps: 5, ignored: ['Liên hệ'] });
    expect(dry.sheets.find((s: { sheet: string }) => s.sheet === 'CT ĐT')).toMatchObject({ steps: 3, relinked: ['44'], renumbered: [] });
    expect(dry.sheets.find((s: { sheet: string }) => s.sheet === 'KS XD')).toMatchObject({ renumbered: ['44 → 46'] });
    expect(await ctx.prisma.scheduleTask.count({ where: { projectCode: '08' } })).toBe(0);

    const done = (await http().post('/concept/08/import?apply=1').set('Cookie', legal).attach('file', buf, 'Concept DHP.xlsx').expect(200)).body;
    expect(done).toMatchObject({ applied: true, steps: 5, blocks: 2, review: 2 });
    await http().post('/concept/08/import?apply=1').set('Cookie', legal).attach('file', buf, 'x.xlsx').expect(409);

    const map = (await http().get('/concept/08/map').set('Cookie', qs).expect(200)).body;
    expect(map.blocks).toHaveLength(16);
    expect(map.blocks.find((b: { code: string }) => b.code === 'A04')).toMatchObject({ total: 3, done: 1, review: 2, status: 'late' });
    expect(map.blocks.find((b: { code: string }) => b.code === 'A05')).toMatchObject({ total: 2, done: 2, status: 'done' });
    const phases = (await http().get('/concept/08/phases').set('Cookie', qs).expect(200)).body;
    expect(phases.stages.map((s: { total: number }) => s.total)).toEqual([4, 2, 2, 2, 1, 3, 1]);
    expect(phases.c.map((b: { code: string }) => b.code)).toEqual(['C1', 'C2', 'C3', 'C4', 'C5']);
    // A04 is still open, so the start gate waits on it.
    expect(phases.gate.blocks.find((b: { code: string }) => b.code === 'A04')).toMatchObject({ total: 3, open: 2 });

    const a04 = (await http().get('/concept/08/steps?block=A04').set('Cookie', legal).expect(200)).body;
    expect(a04.steps.map((s: { code: string; status: string; after: string[] }) => [s.code, s.status, s.after])).toEqual([['32', 'done', []], ['33', 'review', ['32']], ['44', 'review', ['33']]]);
    expect(a04.steps[0]).toMatchObject({ doneOn: '2023-01-10', doneNote: 'CV 12/2023', doer: 'Chủ đầu tư' });
    const a05 = (await http().get('/concept/08/steps?block=A05').set('Cookie', legal).expect(200)).body;
    expect(a05.steps.map((s: { code: string; sourceCode: string | null }) => [s.code, s.sourceCode])).toEqual([['46', '44'], ['45', null]]);

    const [, s33, s44] = a04.steps as { id: string }[];
    await http().post(`/concept/08/steps/${s33!.id}/reviewed`).set('Cookie', qs).expect(403);
    await http().post(`/concept/08/steps/${s33!.id}/reviewed`).set('Cookie', legal).expect(200);
    expect((await http().get('/concept/08/steps?block=A04').set('Cookie', legal).expect(200)).body.steps[2]).toMatchObject({ status: 'review', waitingOn: '33' });
    await http().post(`/tasks/${s33!.id}/done`).set('Cookie', legal).send({ note: 'Văn bản thẩm định 88/SKH', on: '2026-10-05' }).expect(400);
    await http().post('/files').set('Cookie', legal).field('ownerType', 'task').field('ownerId', s33!.id).attach('file', Buffer.from('pdf'), '88-SKH.pdf').expect(201);
    await http().post(`/tasks/${s33!.id}/done`).set('Cookie', legal).send({ note: 'Văn bản thẩm định 88/SKH', on: '2026-10-05' }).expect(200);
    await http().post(`/tasks/${s44!.id}/done`).set('Cookie', legal).send({ note: 'QĐ gia hạn', on: '2099-01-01' }).expect(400);
    const after = (await http().get('/concept/08/steps?block=A04').set('Cookie', legal).expect(200)).body.steps;
    expect(after[1]).toMatchObject({ status: 'done', doneOn: '2026-10-05', review: false });

    const again = (await http().post('/concept/08/import?apply=1&replace=1').set('Cookie', legal).attach('file', buf, 'x.xlsx').expect(200)).body;
    expect(again.steps).toBe(5);
    expect(await ctx.prisma.scheduleTask.count({ where: { projectCode: '08' } })).toBe(1 + 2 + 5);
  });

  it('keeps phone numbers to the legal seats and lets QLDA keep the land-use table', async () => {
    const { cookie: legal } = await signInAs('phaply', ['HOME-PMO-02']);
    const { cookie: site } = await signInAs('giamsat', ['HOME-PMO-05']);
    const { cookie: tech } = await signInAs('kythuat', ['HOME-PMO-03']);
    const c = { projectCode: '08', grp: 'Cơ quan cấp tỉnh', organization: 'Cơ quan phòng cháy', name: 'Đầu mối B', phone: '0900000000', blocks: ['A15'] };
    await http().post('/contacts').set('Cookie', site).send(c).expect(403);
    await http().post('/contacts').set('Cookie', legal).send({ ...c, blocks: ['Z99'] }).expect(400);
    await http().post('/contacts').set('Cookie', legal).send(c).expect(201);
    expect((await http().get('/contacts?project=08').set('Cookie', legal).expect(200)).body.items[0]).toMatchObject({ phone: '0900000000', open: 0 });
    expect((await http().get('/contacts?project=08').set('Cookie', site).expect(200)).body.items[0]).toMatchObject({ name: 'Đầu mối B', phone: null });
    // The seat assigned a step of the block reads the number too, from the API, not only on screen.
    expect((await http().get('/contacts?project=08').set('Cookie', tech).expect(200)).body.items[0]).toMatchObject({ phone: null, email: null });
    const block = await ctx.prisma.scheduleTask.create({ data: { projectCode: '08', track: 'LEGAL', code: 'A15', name: 'Phòng cháy chữa cháy' } });
    await ctx.prisma.scheduleTask.create({ data: { projectCode: '08', track: 'LEGAL', code: '233', name: 'Trình thẩm duyệt', parentId: block.id, ownerPosition: 'HOME-PMO-03' } });
    expect((await http().get('/contacts?project=08').set('Cookie', tech).expect(200)).body.items[0]).toMatchObject({ phone: '0900000000', open: 1 });
    expect((await http().get('/contacts?project=08').set('Cookie', site).expect(200)).body.items[0]).toMatchObject({ phone: null });

    await http().post('/land-use').set('Cookie', site).send({ projectCode: '08', name: 'Thương mại', symbol: 'TM', landArea: '2006' }).expect(403);
    await http().post('/land-use').set('Cookie', tech).send({ projectCode: '08', name: 'Thương mại', symbol: 'TM', landArea: '2006', floorArea: '4012' }).expect(201);
    await http().post('/land-use').set('Cookie', tech).send({ projectCode: '08', name: 'Trùng', symbol: 'TM', landArea: '1' }).expect(409);
    expect((await http().get('/land-use?project=08').set('Cookie', site).expect(200)).body).toMatchObject({ canEdit: false, items: [{ symbol: 'TM', landArea: '2006', floorArea: '4012' }] });
  });
});
