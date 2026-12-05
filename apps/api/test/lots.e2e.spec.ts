import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();
const dir = mkdtempSync(join(tmpdir(), 'lots-'));
process.env.FILES_DIR = dir;
afterAll(() => rmSync(dir, { recursive: true, force: true }));

interface Line { id: string; name: string; milestone: boolean; links: { id: string }[] }

describe('lots of a project made on screen', () => {
  it('brings each lot into the plan, starts it by order only, and reaches other milestones by an attached record', async () => {
    await ctx.prisma.project.create({ data: { code: '11', name: 'Dự án mới', search: '11' } });
    const { cookie: pmo } = await signInAs('pmo', ['HOME-PMO-01']);
    const { cookie: site } = await signInAs('giamsat', ['HOME-PMO-05']);
    const lines = async () => (await http().get('/schedule/11/tasks?size=100').set('Cookie', pmo).expect(200)).body.items as Line[];

    await http().post('/projects/11/lots').set('Cookie', site).send({ code: 'G01', name: 'Nhà OXH-01', startMonth: 2, endMonth: 20 }).expect(403);
    await http().post('/projects/11/lots').set('Cookie', pmo).send({ code: 'G01', name: 'Nhà OXH-01', startMonth: 2, endMonth: 20 }).expect(201);
    await http().post('/projects/11/lots').set('Cookie', pmo).send({ code: 'g01', name: 'Trùng', startMonth: 2, endMonth: 20 }).expect(409);
    await http().post('/projects/11/lots').set('Cookie', pmo).send({ code: 'G02', name: 'Ngược', startMonth: 9, endMonth: 3 }).expect(400);
    await http().post('/schedule/11/skeleton').set('Cookie', pmo).expect(200);
    await http().post('/schedule/11/lay-out').set('Cookie', pmo).send({ startsOn: '2026-01-05' }).expect(200);

    // Added after the plan exists: its tender and start come in, linked like the template's.
    await http().post('/projects/11/lots').set('Cookie', pmo).send({ code: 'G02', name: 'Hạ tầng', startMonth: 3, endMonth: 24, budget: 120000000000 }).expect(201);
    let all = await lines();
    const by = (n: string) => all.find((t) => t.name === n)!;
    expect(by('Khởi công G02').links.map((k) => k.id)).toContain(by('Lựa chọn nhà thầu: G02 · Hạ tầng').id);
    expect(by('Khởi công').links.map((k) => k.id)).toContain(by('Lựa chọn nhà thầu: G02 · Hạ tầng').id);
    const lots = (await http().get('/projects/11/lots').set('Cookie', site).expect(200)).body;
    expect(lots.map((l: { code: string; budget: string | null }) => [l.code, l.budget])).toEqual([['G01', null], ['G02', '120000000000']]);

    const drawings = (await http().get('/schedule/11/start').set('Cookie', site).expect(200)).body.lots[0].checks.find((c: { key: string }) => c.key === 'drawings');
    expect(drawings.detail).toBe('Thiết kế bản vẽ thi công chưa xong');

    await http().delete('/projects/11/lots/G02').set('Cookie', pmo).expect(200);
    all = await lines();
    expect(all.some((t) => t.name.includes('G02'))).toBe(false);
    expect(by('Khởi công').links.every((k) => all.some((t) => t.id === k.id))).toBe(true);

    // A lot's start is the start order's; the screen for records refuses it.
    const start = all.find((t) => t.name === 'Khởi công G01')!;
    await http().post(`/tasks/${start.id}/reach`).set('Cookie', pmo).send({}).expect(409);
    const opening = all.find((t) => t.name === 'Mở bán')!;
    const handover = all.find((t) => t.name === 'Nghiệm thu hoàn thành đưa vào sử dụng')!;
    await http().post(`/tasks/${handover.id}/reach`).set('Cookie', site).send({}).expect(403);
    await http().post(`/tasks/${handover.id}/reach`).set('Cookie', pmo).send({ note: 'Đã ký' }).expect(400);
    await http().post('/files').set('Cookie', pmo).field('ownerType', 'task').field('ownerId', handover.id).attach('file', Buffer.from('bb'), 'BB nghiệm thu.pdf').expect(201);
    await http().post(`/tasks/${handover.id}/reach`).set('Cookie', pmo).send({ on: '2099-01-01' }).expect(400);
    await http().post(`/tasks/${handover.id}/reach`).set('Cookie', pmo).send({ note: 'Đã ký' }).expect(200);
    await http().post(`/tasks/${handover.id}/reach`).set('Cookie', pmo).send({}).expect(400);
    await http().post(`/tasks/${opening.id}/reach`).set('Cookie', pmo).send({}).expect(400);

    const marks = (await http().get('/schedule/11/milestones').set('Cookie', pmo).expect(200)).body.milestones as { id: string; record: string | null; doneOn: string | null; canReach: boolean; href: string | null }[];
    const reached = marks.find((m) => m.id === handover.id)!;
    expect(reached.doneOn).not.toBeNull();
    expect(reached.record).toBe('Biên bản: BB nghiệm thu.pdf · Đã ký');
    expect(marks.find((m) => m.id === start.id)).toMatchObject({ canReach: false, href: '/khoi-cong' });
    expect(marks.find((m) => m.id === opening.id)!.canReach).toBe(true);
    await http().delete('/projects/11/lots/G01').set('Cookie', pmo).expect(200);
  });
});
