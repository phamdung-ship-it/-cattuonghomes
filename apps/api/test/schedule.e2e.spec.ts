import { WorkCalendar } from '../src/schedule/calendar';
import { addDays, plannedPercent, weekOf } from '../src/schedule/plan';
import { vnDay } from '../src/positions/positions';
import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();

const thisWeek = weekOf(vnDay(new Date()));
const cal = new WorkCalendar([1, 2, 3, 4, 5, 6]);

async function project() {
  await ctx.prisma.project.create({ data: { code: '08', name: 'Đại Hưng Phát', search: 'dai hung phat' } });
  await ctx.prisma.standardItem.createMany({ data: [{ code: 'XD', name: 'Xây dựng' }, { code: 'HM.01', name: 'Cung cấp và thi công ép cọc' }, { code: 'HM.32', name: 'Kết cấu móng khung sàn BTCT' }] });
  for (const [i, [code, name]] of [['08.01', 'Nhà NOXH01'], ['08.08', 'Hạ tầng và phụ trợ ngoài nhà']].entries()) {
    await ctx.prisma.work.create({ data: { code, name, projectCode: '08' } });
    await ctx.prisma.lot.create({ data: { projectCode: '08', code: `G0${i + 1}`, name, startMonth: 1, endMonth: 30, sortOrder: i } });
  }
}

interface Row {
  id: string; wbs: string; name: string; track: string; depth: number; state: string; progress: number; plannedNow: number; summary: boolean;
  startsOn: string | null; endsOn: string | null; duration: number | null; actualStart: string | null;
  links: { id: string; type: string; lag: number; wbs: string }[]; timing: { float: number; critical: boolean } | null;
}
const tasks = async (cookie: string, q = '') => (await http().get(`/schedule/08/tasks?size=100${q}`).set('Cookie', cookie).expect(200)).body.items as Row[];

describe('master plan (PM-05)', () => {
  it('lays out the plan from the template with durations and links, then dates it from one start day', async () => {
    await project();
    const { cookie } = await signInAs('qs', ['HOME-PMO-04']);
    const made = await http().post('/schedule/08/skeleton').set('Cookie', cookie).expect(200);
    expect(made.body.created).toBe(22);
    await http().post('/schedule/08/skeleton').set('Cookie', cookie).expect(409);
    const list = await tasks(cookie);
    expect(list[0]).toMatchObject({ wbs: '1', track: 'LEGAL', name: 'Chấp thuận chủ trương đầu tư', state: 'undated', duration: 75 });
    expect(list.filter((t) => t.track === 'TENDER').map((t) => t.name)).toEqual(['Lựa chọn nhà thầu: G01 · Nhà NOXH01', 'Lựa chọn nhà thầu: G02 · Hạ tầng và phụ trợ ngoài nhà']);
    expect(list.filter((t) => t.name.startsWith('Khởi công G')).map((t) => t.name)).toEqual(['Khởi công G01', 'Khởi công G02']);

    const { cookie: site } = await signInAs('giamsat', ['HOME-PMO-05']);
    await http().post('/schedule/08/skeleton').set('Cookie', site).expect(403);
    await http().post('/schedule/08/lay-out').set('Cookie', site).send({ startsOn: '2027-01-04' }).expect(403);

    const laid = await http().post('/schedule/08/lay-out').set('Cookie', cookie).send({ startsOn: '2027-01-04' }).expect(200);
    expect(laid.body).toEqual({ dated: 22, undated: 0 });
    const dated = await tasks(cookie);
    const by = (n: string) => dated.find((t) => t.name === n)!;
    expect(by('Chấp thuận chủ trương đầu tư')).toMatchObject({ startsOn: '2027-01-04', endsOn: cal.add('2027-01-04', 74) });
    expect(by('Quy hoạch chi tiết 1/500').startsOn).toBe(cal.add(by('Chấp thuận chủ trương đầu tư').endsOn!, 1));
    expect(by('Khởi công').links.map((k) => k.id)).toContain(by('Giấy phép xây dựng').id);
    expect(by('Khởi công').startsOn! >= by('Giấy phép xây dựng').endsOn!).toBe(true);
    // A lot starts after the permit and its own tender only.
    expect(by('Khởi công G01').links.map((k) => k.id).sort()).toEqual([by('Giấy phép xây dựng').id, by('Lựa chọn nhà thầu: G01 · Nhà NOXH01').id].sort());
    await http().post('/schedule/08/lay-out').set('Cookie', cookie).send({ startsOn: '2027-01-04' }).expect(200).expect({ dated: 22, undated: 0 });
  });

  it('schedules FS/SS links in working days, refuses loops and marks the critical path', async () => {
    await project();
    const { cookie } = await signInAs('qs', ['HOME-PMO-04']);
    await http().post('/schedule/08/skeleton').set('Cookie', cookie).expect(200);
    const list = await tasks(cookie);
    const gpxd = list.find((t) => t.name === 'Giấy phép xây dựng')!;
    const start = list.find((t) => t.name === 'Khởi công')!;
    await http().patch(`/schedule/tasks/${gpxd.id}`).set('Cookie', cookie).send({ constraintOn: '2027-01-04', duration: 10, links: [] }).expect(200);
    await http().patch(`/schedule/tasks/${start.id}`).set('Cookie', cookie).send({ links: [{ id: gpxd.id, type: 'FS', lag: 0 }] }).expect(200);
    await http().patch(`/schedule/tasks/${gpxd.id}`).set('Cookie', cookie).send({ links: [{ id: start.id, type: 'FS', lag: 0 }] }).expect(400);
    await http().patch(`/schedule/tasks/${gpxd.id}`).set('Cookie', cookie).send({ duration: -1 }).expect(400);
    // A Gantt drag: move to Friday, stretch to the next Wednesday; Sunday is not counted.
    const dragged = await http().patch(`/schedule/tasks/${gpxd.id}`).set('Cookie', cookie).send({ constraintOn: '2027-01-08', finishOn: '2027-01-13' }).expect(200);
    expect(dragged.body).toMatchObject({ startsOn: '2027-01-08', endsOn: '2027-01-13', held: false });
    const early = await http().patch(`/schedule/tasks/${start.id}`).set('Cookie', cookie).send({ constraintOn: '2027-01-04' }).expect(200);
    expect(early.body).toMatchObject({ startsOn: '2027-01-13', held: true });
    await http().patch(`/schedule/tasks/${start.id}`).set('Cookie', cookie).send({ constraintOn: null }).expect(200);
    expect((await tasks(cookie)).find((t) => t.id === gpxd.id)!.duration).toBe(5);
    await http().patch(`/schedule/tasks/${start.id}`).set('Cookie', cookie).send({ finishOn: '2027-01-20' }).expect(400);
    await http().patch(`/schedule/tasks/${gpxd.id}`).set('Cookie', cookie).send({ constraintOn: '2027-01-04', duration: 10 }).expect(200);
    await http().patch(`/schedule/tasks/${gpxd.id}`).set('Cookie', cookie).send({ links: [{ id: gpxd.id, type: 'FS', lag: 0 }] }).expect(400);
    await http().post('/schedule/08/tasks').set('Cookie', cookie).send({ track: 'LEGAL', name: 'Thẩm duyệt PCCC', duration: 3, links: [{ id: gpxd.id, type: 'SS', lag: 2 }] }).expect(201);

    const after = await tasks(cookie);
    const by = (n: string) => after.find((t) => t.name === n)!;
    expect(by('Giấy phép xây dựng')).toMatchObject({ startsOn: '2027-01-04', endsOn: '2027-01-14', timing: { critical: true } });
    expect(by('Khởi công')).toMatchObject({ startsOn: '2027-01-14', endsOn: '2027-01-14', timing: { critical: true } });
    expect(by('Thẩm duyệt PCCC')).toMatchObject({ startsOn: '2027-01-06', endsOn: '2027-01-08', timing: { critical: false } });
    expect(by('Thẩm duyệt PCCC').timing!.float).toBeGreaterThan(0);
    const over = await http().get('/schedule/08/overview').set('Cookie', cookie).expect(200);
    expect(over.body.forecast.finish).toBe(after.map((t) => t.endsOn).filter(Boolean).sort().at(-1));
  });

  it('skips holidays and follows the project working week', async () => {
    await project();
    const { cookie } = await signInAs('truongphong', ['HOME-PMO-01']);
    await http().post('/schedule/08/skeleton').set('Cookie', cookie).expect(200);
    const gpxd = (await tasks(cookie)).find((t) => t.name === 'Giấy phép xây dựng')!;
    await http().patch(`/schedule/tasks/${gpxd.id}`).set('Cookie', cookie).send({ constraintOn: '2027-01-04', duration: 10, links: [] }).expect(200);
    const end = async () => (await tasks(cookie)).find((t) => t.id === gpxd.id)!.endsOn;
    expect(await end()).toBe('2027-01-14');
    const { cookie: site } = await signInAs('giamsat', ['HOME-PMO-05']);
    await http().post('/holidays').set('Cookie', site).send({ day: '2027-01-05', name: 'Nghỉ bù' }).expect(403);
    await http().post('/holidays').set('Cookie', cookie).send({ day: '2027-01-05', name: 'Nghỉ bù' }).expect(201);
    await http().post('/holidays').set('Cookie', cookie).send({ day: '2027-01-05', name: 'Trùng' }).expect(409);
    expect(await end()).toBe('2027-01-15');
    await http().patch('/projects/08').set('Cookie', cookie).send({ workWeek: [1, 2, 3, 4, 5] }).expect(200);
    expect(await end()).toBe('2027-01-18');
    await http().delete('/holidays/2027-01-05').set('Cookie', cookie).expect(200);
    expect(await end()).toBe('2027-01-15');
  });

  it('round-trips the plan through MS Project XML and Excel', async () => {
    await project();
    const { cookie } = await signInAs('qs', ['HOME-PMO-04']);
    await http().post('/schedule/08/skeleton').set('Cookie', cookie).expect(200);
    await http().post('/schedule/08/lay-out').set('Cookie', cookie).send({ startsOn: '2027-01-04' }).expect(200);
    const before = await tasks(cookie);
    const xml = await http().get('/schedule/08/export?format=xml').set('Cookie', cookie).expect(200).buffer(true).parse((res, cb) => {
      let data = '';
      res.on('data', (c: Buffer) => (data += c.toString()));
      res.on('end', () => cb(null, data));
    });
    const text = xml.body as string;
    expect(text).toContain('<Project xmlns="http://schemas.microsoft.com/project">');
    expect(text).toContain('<PredecessorLink>');
    expect(text).toContain('<Name>Pháp lý</Name>');

    const seen = (await http().post('/schedule/08/import?preview=true').set('Cookie', cookie).attach('file', Buffer.from(text), 'plan.xml').expect(200)).body;
    expect(seen).toMatchObject({ lines: 22, added: expect.any(Number), dropped: expect.any(Number) });
    expect(seen.first).toHaveLength(5);
    await http().post('/schedule/08/import').set('Cookie', cookie).attach('file', Buffer.from(text), 'plan.xml').expect(200).expect({ created: 22 });
    const back = await tasks(cookie);
    const pick = (rows: Row[]) => rows.map((t) => [t.name, t.track, t.startsOn, t.endsOn, t.links.length]);
    expect(pick(back)).toEqual(pick(before));

    const xlsx = await http().get('/schedule/08/export?format=xlsx').set('Cookie', cookie).expect(200).buffer(true).parse((res, cb) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => cb(null, Buffer.concat(chunks)));
    });
    await http().post('/schedule/08/import').set('Cookie', cookie).attach('file', xlsx.body as Buffer, 'plan.xlsx').expect(200).expect({ created: 22 });
    expect(pick(await tasks(cookie))).toEqual(pick(before));

    await http().post('/schedule/08/import').set('Cookie', cookie).attach('file', Buffer.from('hello'), 'plan.txt').expect(400);
  });
});

describe('weekly progress (PM-06) and BC-W-02', () => {
  async function siteLines(planner: string) {
    await http().post('/schedule/08/skeleton').set('Cookie', planner).expect(200);
    const building = (await tasks(planner)).find((t) => t.name === 'Nhà NOXH01')!;
    await http().post('/schedule/08/items').set('Cookie', planner).send({ parentId: building.id, itemCodes: ['HM.01', 'HM.32', 'NOPE'] }).expect(201);
    await http().patch(`/schedule/tasks/${building.id}`).set('Cookie', planner).send({ links: [] }).expect(200);
    const items = (await tasks(planner)).filter((t) => t.depth === 1);
    expect(items.map((t) => t.name)).toEqual(['Cung cấp và thi công ép cọc', 'Kết cấu móng khung sàn BTCT']);
    // Four Monday-to-Saturday weeks from two weeks ago.
    for (const it of items) await http().patch(`/schedule/tasks/${it.id}`).set('Cookie', planner).send({ constraintOn: addDays(thisWeek, -14), duration: 24 }).expect(200);
    return { building, items };
  }

  it('runs a week from the site figures to the approved report', async () => {
    await project();
    const { cookie: planner } = await signInAs('truongphong', ['HOME-PMO-01']);
    const { building, items } = await siteLines(planner);
    const target = plannedPercent({ id: 'x', startsOn: addDays(thisWeek, -14), endsOn: addDays(thisWeek, 12), weight: null, milestone: false }, addDays(thisWeek, 6));

    const { cookie: site } = await signInAs('giamsat', ['HOME-PMO-05']);
    const week = await http().get('/progress/08').set('Cookie', site).expect(200);
    expect(week.body.lines.map((l: { name: string }) => l.name)).toEqual(['Cung cấp và thi công ép cọc', 'Kết cấu móng khung sàn BTCT']);
    expect(week.body.lines[0]).toMatchObject({ target, mine: true, wbs: expect.stringMatching(/\.1$/) });
    const saved = (await http().put(`/progress/tasks/${items[0]!.id}`).set('Cookie', site).send({ week: thisWeek, percent: 80, note: 'Ép xong 3 khu' }).expect(200)).body;
    await http().post('/files').set('Cookie', site).field('ownerType', 'progress').field('ownerId', saved.id).attach('file', Buffer.from('jpeg'), 'coc.jpg').expect(201);
    const shot = (await http().get('/progress/08').set('Cookie', site).expect(200)).body.lines[0];
    expect(shot.photos).toEqual([expect.objectContaining({ name: 'coc.jpg' })]);
    await http().put(`/progress/tasks/${items[1]!.id}`).set('Cookie', site).send({ week: thisWeek, percent: 40 }).expect(400);
    await http().put(`/progress/tasks/${items[1]!.id}`).set('Cookie', site).send({ week: thisWeek, percent: 40, note: 'Chờ cẩu tháp' }).expect(200);
    await http().put(`/progress/tasks/${building.id}`).set('Cookie', site).send({ week: thisWeek, percent: 50 }).expect(400);
    await http().put(`/progress/tasks/${items[0]!.id}`).set('Cookie', site).send({ week: addDays(thisWeek, 7), percent: 90 }).expect(400);
    const rows = await tasks(site);
    expect(rows.find((t) => t.id === building.id)).toMatchObject({ progress: 60, startsOn: addDays(thisWeek, -14), endsOn: addDays(thisWeek, 12), summary: true });
    expect(rows.find((t) => t.id === items[0]!.id)!.actualStart).toBe(addDays(thisWeek, -14));
    // The first figure on a plan without a baseline freezes the dates people planned; the overview keeps showing them.
    expect(await ctx.prisma.planBaseline.findMany({ where: { projectCode: '08' }, select: { version: true, reason: true } })).toEqual([{ version: 1, reason: 'Tự lưu kế hoạch gốc khi ghi tiến độ lần đầu' }]);
    const planned = rows.find((t) => t.id === items[1]!.id)!;
    const shown = (await http().get('/schedule/08/overview').set('Cookie', site).expect(200)).body.tasks.find((t: { id: string }) => t.id === items[1]!.id);
    expect(shown).toMatchObject({ planStart: planned.startsOn, planEnd: planned.endsOn });
    await http().patch(`/schedule/tasks/${building.id}`).set('Cookie', planner).send({ duration: 5 }).expect(400);

    const draft = await http().get(`/weekly-reports/08/${thisWeek}`).set('Cookie', site).expect(200);
    expect(draft.body).toMatchObject({ planned: target, actual: 60, late: 1, missing: 0, report: { status: 'DRAFT' } });
    expect(draft.body.draft).toContain('Việc chậm so với kế hoạch:');
    await http().put(`/weekly-reports/08/${thisWeek}`).set('Cookie', site).send({ issues: 'Thiếu cẩu cho khung sàn' }).expect(200);
    await http().post(`/weekly-reports/08/${thisWeek}/submit`).set('Cookie', site).expect(200);
    await http().put(`/progress/tasks/${items[1]!.id}`).set('Cookie', site).send({ week: thisWeek, percent: 70, note: 'x' }).expect(409);
    await http().post(`/weekly-reports/08/${thisWeek}/approve`).set('Cookie', site).send({}).expect(403);

    await http().post(`/weekly-reports/08/${thisWeek}/return`).set('Cookie', planner).send({}).expect(400);
    await http().post(`/weekly-reports/08/${thisWeek}/approve`).set('Cookie', planner).send({ note: 'Đồng ý' }).expect(200);
    const done = await http().get(`/weekly-reports/08/${thisWeek}`).set('Cookie', site).expect(200);
    expect(done.body).toMatchObject({ actual: 60, report: { status: 'APPROVED', issues: 'Thiếu cẩu cho khung sàn', submittedBy: 'giamsat', decidedBy: 'truongphong' } });
    const told = await ctx.prisma.notification.count({ where: { title: { contains: 'đã duyệt' } } });
    expect(told).toBeGreaterThan(0);

    expect(done.body.report).toMatchObject({ code: expect.stringMatching(/^BCT-08-\d{4}W\d{2}$/), version: 1, onTime: expect.any(Boolean) });
    expect(done.body.qlda).toMatchObject({ period: expect.stringMatching(/^\d{4}-W\d{2}$/), phases: expect.arrayContaining([expect.objectContaining({ code: 'GD1' })]) });
    const xlsx = await http().get(`/weekly-reports/08/${thisWeek}/xlsx`).set('Cookie', site).expect(200);
    expect(xlsx.headers['content-type']).toContain('spreadsheetml');
    await http().post(`/weekly-reports/08/${thisWeek}/revise`).set('Cookie', site).expect(200);
    const again = await http().get(`/weekly-reports/08/${thisWeek}`).set('Cookie', site).expect(200);
    expect(again.body.report).toMatchObject({ status: 'DRAFT', version: 2, versions: [expect.objectContaining({ version: 1 })] });
    await http().post(`/weekly-reports/08/${thisWeek}/revise`).set('Cookie', site).expect(409);
    await http().post(`/weekly-reports/08/${thisWeek}/refresh`).set('Cookie', site).expect(200);
    const list = await http().get('/weekly-reports?project=08').set('Cookie', site).expect(200);
    expect(list.body.kpi).toMatchObject({ current: 'DRAFT', gaps: 0 });
  });

  it('moves the finish by the days the site says are left, and a finished line gets its actual finish', async () => {
    await project();
    const { cookie: planner } = await signInAs('truongphong', ['HOME-PMO-01']);
    const { building, items } = await siteLines(planner);
    await http().put(`/progress/tasks/${items[0]!.id}`).set('Cookie', planner).send({ week: thisWeek, percent: 50, remaining: 30, note: 'Thiếu máy ép' }).expect(200);
    await http().put(`/progress/tasks/${items[1]!.id}`).set('Cookie', planner).send({ week: thisWeek, percent: 100, actualFinish: addDays(thisWeek, 30) }).expect(400);
    await http().put(`/progress/tasks/${items[1]!.id}`).set('Cookie', planner).send({ week: thisWeek, percent: 100 }).expect(200);
    const rows = await tasks(planner);
    expect(rows.find((t) => t.id === items[0]!.id)!.endsOn).toBe(cal.add(addDays(thisWeek, 7), 29));
    expect(rows.find((t) => t.id === building.id)!.endsOn).toBe(cal.add(addDays(thisWeek, 7), 29));
    expect(rows.find((t) => t.id === items[1]!.id)).toMatchObject({ progress: 100, state: 'done' });

    const expected = cal.add(addDays(thisWeek, 7), 19);
    await http().put(`/progress/tasks/${items[0]!.id}`).set('Cookie', planner).send({ week: thisWeek, percent: 60, expectedFinish: expected, remaining: 99, note: 'Thiếu máy ép' }).expect(200);
    expect((await tasks(planner)).find((t) => t.id === items[0]!.id)!.endsOn).toBe(expected);
  });

  it('measures progress against the baseline, so a slip the site reports stays late', async () => {
    await project();
    const { cookie: planner } = await signInAs('truongphong', ['HOME-PMO-01']);
    const { items } = await siteLines(planner);
    await http().post('/schedule/08/baselines').set('Cookie', planner).send({ reason: 'Kế hoạch được duyệt' }).expect(201);
    const line = items[0]!;
    // 40% with 40 days left: the working plan stretches to fit it, the baseline still wants 78% by Sunday.
    const late = await http().put(`/progress/tasks/${line.id}`).set('Cookie', planner).send({ week: thisWeek, percent: 40, remaining: 40 }).expect(400);
    expect(late.body.message).toContain('Chậm 38 điểm');
    await http().put(`/progress/tasks/${line.id}`).set('Cookie', planner).send({ week: thisWeek, percent: 40, remaining: 40, note: 'Thiếu máy ép' }).expect(200);
    const row = (await tasks(planner)).find((t) => t.id === line.id)!;
    expect(row.endsOn).toBe(cal.add(addDays(thisWeek, 7), 39));
    expect(row).toMatchObject({ state: 'late' });
    const over = (await http().get('/schedule/08/overview').set('Cookie', planner).expect(200)).body;
    expect(over.forecast.forecastFinish > over.forecast.finish).toBe(true);
    const week = (await http().get(`/progress/08?week=${thisWeek}`).set('Cookie', planner).expect(200)).body;
    expect(week.lines.find((l: { id: string }) => l.id === line.id).target).toBe(78);
  });

  it('does not let the sender approve their own report, and baselines need their own right', async () => {
    await project();
    const { cookie: boss } = await signInAs('truongphong', ['HOME-PMO-01']);
    await http().post('/schedule/08/skeleton').set('Cookie', boss).expect(200);
    await http().post(`/weekly-reports/08/${thisWeek}/submit`).set('Cookie', boss).expect(200);
    await http().post(`/weekly-reports/08/${thisWeek}/approve`).set('Cookie', boss).send({}).expect(403);

    const { cookie: qs } = await signInAs('qs', ['HOME-PMO-04']);
    await http().post('/schedule/08/baselines').set('Cookie', qs).send({ reason: 'Kế hoạch được duyệt' }).expect(403);
    await http().post('/schedule/08/baselines').set('Cookie', boss).send({ reason: 'Kế hoạch được duyệt' }).expect(400);
    const line = (await tasks(boss))[0]!;
    await http().patch(`/schedule/tasks/${line.id}`).set('Cookie', qs).send({ constraintOn: '2027-01-01', duration: 50 }).expect(200);
    await http().post('/schedule/08/baselines').set('Cookie', boss).send({ reason: 'Kế hoạch được duyệt' }).expect(201);
    const list = await http().get('/schedule/08/baselines').set('Cookie', qs).expect(200);
    expect(list.body[0]).toMatchObject({ version: 1, reason: 'Kế hoạch được duyệt', createdBy: 'truongphong', finish: expect.any(String) });
    expect(list.body[0].milestones).toEqual({ dated: expect.any(Number), empty: expect.any(Number), doneBefore: 0 });
    const curve = await http().get('/schedule/08/curve').set('Cookie', qs).expect(200);
    expect(curve.body.basedOn).toEqual({ version: 1, reason: 'Kế hoạch được duyệt' });
    expect(curve.body.points.at(-1).planned).toBe(100);
    await http().post('/schedule/08/baselines').set('Cookie', boss).send({ reason: 'Điều chỉnh' }).expect(201);
    const both = (await http().get('/schedule/08/baselines').set('Cookie', qs).expect(200)).body as { id: string }[];
    const diff = await http().get(`/schedule/08/baselines/compare?a=${both[1]!.id}&b=${both[0]!.id}`).set('Cookie', qs).expect(200);
    expect(diff.body).toMatchObject({ a: 1, b: 2 });
    expect(diff.body.rows.length).toBe(list.body[0].milestones.dated + list.body[0].milestones.empty);
    const end = cal.add('2027-01-01', 49);
    const month = await http().get('/schedule/month?month=2027-01').set('Cookie', qs).expect(200);
    expect(month.body.mine).toEqual(['PMO']);
    expect(month.body.departments.find((d: { code: string }) => d.code === 'PMO')).toMatchObject({ name: 'Quản lý dự án', count: month.body.lines.length });
    expect(month.body.lines).toEqual(expect.arrayContaining([expect.objectContaining({ name: 'Chấp thuận chủ trương đầu tư', project: expect.objectContaining({ code: '08' }), target: plannedPercent({ id: 'x', startsOn: '2027-01-01', endsOn: end, weight: null, milestone: false }, '2027-01-31'), department: 'PMO' })]));
    const other = await http().get('/schedule/month?month=2027-01&department=FIN').set('Cookie', qs).expect(200);
    expect(other.body.lines).toEqual([]);
  });
});
