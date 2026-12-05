import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();

describe('HCNS registers kept as plain forms', () => {
  it('keeps a catalogue: validates, refuses a duplicate code and a seat without the right, refuses deleting a row in use', async () => {
    const { cookie: hc } = await signInAs('hc', ['HOME-ADM-03']);
    const { cookie: ks } = await signInAs('ks', ['HOME-PMO-05']);
    await http().post('/ops-records/van-phong-pham').set('Cookie', ks).send({ data: { code: 'B01', name: 'Bút bi', unit: 'Cái' } }).expect(403);
    await http().post('/ops-records/van-phong-pham').set('Cookie', hc).send({ data: { code: 'B01', name: 'Bút bi' } }).expect(400);
    await http().post('/ops-records/van-phong-pham').set('Cookie', hc).send({ data: { code: 'B01', name: 'Bút bi', unit: 'Cái', price: 'nhiều' } }).expect(400);
    const pen = (await http().post('/ops-records/van-phong-pham').set('Cookie', hc).send({ data: { code: 'B01', name: 'Bút bi', unit: 'Cái', price: 5000, yearQty: 12, junk: 'x' } }).expect(201)).body;
    expect(pen.data).toEqual({ code: 'B01', name: 'Bút bi', unit: 'Cái', price: 5000, yearQty: 12, grp: 'khac' });
    await http().post('/ops-records/van-phong-pham').set('Cookie', hc).send({ data: { code: 'B01', name: 'Trùng', unit: 'Cái' } }).expect(409);
    await http().post('/ops-records/van-phong-pham').set('Cookie', hc).send({ data: { code: 'G01', name: 'Giấy A4', unit: 'Ram' } }).expect(201);
    const list = (await http().get('/ops-records/van-phong-pham?q=giay&size=10').set('Cookie', ks).expect(200)).body;
    expect(list.items.map((r: { code: string }) => r.code)).toEqual(['G01']);
    expect((await http().get('/ops-records/kinds/van-phong-pham').set('Cookie', ks).expect(200)).body).toMatchObject({ canWrite: false, canCreate: false });
    await http().get('/ops-records/kinds/phu-cap').set('Cookie', ks).expect(403);

    const unit = (await http().post('/ops-records/bo-phan-dat-vpp').set('Cookie', hc).send({ data: { name: 'Phòng Kỹ thuật' } }).expect(201)).body;
    const order = (await http().post('/ops-records/dat-vpp-thang').set('Cookie', ks).send({ data: { unit: unit.id, month: '2027-02', lines: [{ item: pen.id, qty: 3 }] } }).expect(201)).body;
    expect(order.data.qty).toBe(3);
    await http().delete(`/ops-records/van-phong-pham/${pen.id}`).set('Cookie', hc).expect(409);
    await http().post('/ops-records/bo-phan-dat-vpp').set('Cookie', hc).send({ data: { name: 'Phòng cũ', state: 'off' } }).expect(201);
    expect((await http().get('/ops-records/bo-phan-dat-vpp/options').set('Cookie', ks).expect(200)).body.map((o: { label: string }) => o.label)).toEqual(['Phòng Kỹ thuật']);
    expect((await http().get('/ops-records/van-phong-pham/options').set('Cookie', ks).expect(200)).body).toHaveLength(2);
  });

  it('opens the HCNS reports to their seats only', async () => {
    const { cookie: hc } = await signInAs('hc', ['HOME-ADM-03']);
    const { cookie: ks } = await signInAs('ks', ['HOME-PMO-05']);
    const admin = (await http().get('/ops-reports/admin').set('Cookie', hc).expect(200)).body;
    expect(admin.todo).toHaveLength(6);
    expect(admin.costs).toHaveLength(6);
    expect((await http().get('/ops-reports/data-quality').set('Cookie', hc).expect(200)).body.rows.find((r: { name: string }) => r.name === 'hc').missing).toContain('Số sổ BHXH');
    for (const path of ['admin', 'alerts', 'labour-book', 'work-history', 'compliance', 'data-quality']) await http().get(`/ops-reports/${path}`).set('Cookie', ks).expect(403);
    for (const path of ['alerts', 'labour-book', 'compliance?month=2027-01']) await http().get(`/ops-reports/${path}`).set('Cookie', hc).expect(200);
  });

  it('sends a stationery order through the head, then the office issues it', async () => {
    const { cookie: hc } = await signInAs('hc', ['HOME-ADM-03']);
    const { cookie: ks } = await signInAs('ks', ['HOME-PMO-05']);
    const { cookie: other } = await signInAs('ks2', ['HOME-PMO-06']);
    const { cookie: pm } = await signInAs('pm', ['HOME-PMO-01']);
    const item = (await http().post('/ops-records/van-phong-pham').set('Cookie', hc).send({ data: { code: 'B01', name: 'Bút bi', unit: 'Cái', yearQty: 2, price: 5000 } }).expect(201)).body;
    const unit = (await http().post('/ops-records/bo-phan-dat-vpp').set('Cookie', hc).send({ data: { name: 'Phòng Kỹ thuật' } }).expect(201)).body;
    const order = (await http().post('/ops-records/dat-vpp-thang').set('Cookie', ks).send({ data: { unit: unit.id, month: '2027-02', lines: [{ item: item.id, qty: 3 }] } }).expect(201)).body;
    expect(order.code).toMatch(/^DVPP-\d{4}-0001$/);
    expect((await http().get('/ops-records/dat-vpp-thang').set('Cookie', other).expect(200)).body.items).toEqual([]);
    await http().patch(`/ops-records/dat-vpp-thang/${order.id}`).set('Cookie', other).send({ data: { unit: unit.id, month: '2027-02', lines: [{ item: item.id, qty: 1 }] } }).expect(403);
    await http().post(`/ops-records/dat-vpp-thang/${order.id}/submit`).set('Cookie', ks).expect(200);
    await http().patch(`/ops-records/dat-vpp-thang/${order.id}`).set('Cookie', ks).send({ data: { unit: unit.id, month: '2027-02', lines: [{ item: item.id, qty: 1 }] } }).expect(409);

    const req = await ctx.prisma.approvalRequest.findFirstOrThrow({ where: { ruleCode: 'OPS_STATIONERY' } });
    expect(req.link).toContain('/hcns/dat-vpp-thang');
    await http().post(`/ops-records/dat-vpp-thang/${order.id}/step/issue`).set('Cookie', hc).expect(409);
    await http().post(`/approvals/${req.id}/approve`).set('Cookie', pm).send({}).expect(200);
    const mine = (await http().get('/ops-records/dat-vpp-thang').set('Cookie', ks).expect(200)).body.items[0];
    expect(mine).toMatchObject({ status: 'APPROVED', canEdit: false, steps: [] });
    await http().post(`/ops-records/dat-vpp-thang/${order.id}/step/issue`).set('Cookie', ks).expect(403);
    const issued = (await http().post(`/ops-records/dat-vpp-thang/${order.id}/step/issue`).set('Cookie', hc).expect(200)).body;
    expect(issued.status).toBe('ISSUED');
    expect(issued.data.handedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);

    const book = (await http().get('/ops-reports/stationery?year=2027').set('Cookie', hc).expect(200)).body;
    expect(book.rows[0]).toMatchObject({ code: 'B01', ordered: 3, issued: 3, left: -1, amount: 15000, over: true });
    await http().get('/ops-reports/stationery').set('Cookie', ks).expect(403);
  });

  it('takes a staff decision to the HR head and the Giám đốc Khối, and lists it in the work history', async () => {
    const { cookie: hr, user } = await signInAs('hr', ['HOME-ADM-03']);
    const { cookie: tp } = await signInAs('tp', ['HOME-ADM-01']);
    const { cookie: gd } = await signInAs('gd', ['HOME-BOD-01']);
    const { cookie: ks } = await signInAs('ks', ['HOME-PMO-05']);
    await http().post('/ops-records/quyet-dinh').set('Cookie', ks).send({ data: { person: user.id, kind: 'HD06', no: '01/QĐ', fromOn: '2027-01-15' } }).expect(403);
    await http().post('/ops-records/quyet-dinh').set('Cookie', hr).send({ data: { person: user.id, kind: 'HD99', no: '01/QĐ', fromOn: '2027-01-15' } }).expect(400);
    const d = (await http().post('/ops-records/quyet-dinh').set('Cookie', hr).send({ data: { person: user.id, kind: 'HD06', no: '01/QĐ', fromOn: '2027-01-15' } }).expect(201)).body;
    expect(d.code).toBe('01/QĐ');
    await http().post(`/ops-records/quyet-dinh/${d.id}/submit`).set('Cookie', hr).expect(200);
    const req = await ctx.prisma.approvalRequest.findFirstOrThrow({ where: { ruleCode: 'OPS_DECISION' } });
    await http().post(`/approvals/${req.id}/approve`).set('Cookie', tp).send({}).expect(200);
    await http().post(`/approvals/${req.id}/approve`).set('Cookie', gd).send({}).expect(200);
    const row = (await http().get('/ops-records/quyet-dinh').set('Cookie', hr).expect(200)).body;
    expect(row.items[0]).toMatchObject({ status: 'APPROVED' });
    expect(row.labels[user.id]).toBe('hr');
    const history = (await http().get('/ops-reports/work-history').set('Cookie', hr).expect(200)).body;
    expect(history).toContainEqual(expect.objectContaining({ kind: 'Quyết định', ref: '01/QĐ', on: '2027-01-15' }));
    await http().get('/ops-reports/work-history').set('Cookie', ks).expect(403);
  });

  it('writes an approved decision into seats, grade and the leaving day on its effective date', async () => {
    const { cookie: hr } = await signInAs('hr', ['HOME-ADM-03']);
    const { cookie: tp } = await signInAs('tp', ['HOME-ADM-01']);
    const { cookie: gd } = await signInAs('gd', ['HOME-BOD-01']);
    const { user: nv } = await signInAs('nv', ['HOME-PMO-05']);
    await ctx.prisma.salaryScale.upsert({ where: { grade_step: { grade: 'QA9', step: 3 } }, create: { grade: 'QA9', step: 3, amount: '15000000' }, update: {} });
    const decide = async (data: Record<string, unknown>) => {
      const d = (await http().post('/ops-records/quyet-dinh').set('Cookie', hr).send({ data: { person: nv.id, ...data } }).expect(201)).body;
      await http().post(`/ops-records/quyet-dinh/${d.id}/submit`).set('Cookie', hr).expect(200);
      const req = await ctx.prisma.approvalRequest.findFirstOrThrow({ where: { ruleCode: 'OPS_DECISION', status: 'PENDING' } });
      await http().post(`/approvals/${req.id}/approve`).set('Cookie', tp).send({}).expect(200);
      await http().post(`/approvals/${req.id}/approve`).set('Cookie', gd).send({}).expect(200);
    };
    const seats = () => ctx.prisma.positionHolder.findMany({ where: { userId: nv.id }, orderBy: { startsOn: 'asc' } });

    // Transfer: the old seat ends the day before, the new one starts on the day.
    await decide({ kind: 'HD05', no: '02/QĐ', fromOn: '2027-02-01', seat: 'HOME-PMO-06' });
    expect((await seats()).map((h) => [h.positionCode, h.endsOn?.toISOString().slice(0, 10) ?? null])).toEqual([['HOME-PMO-05', '2027-01-31'], ['HOME-PMO-06', null]]);
    // Pay: a grade change in force from the day.
    await decide({ kind: 'HD08', no: '03/QĐ', fromOn: '2027-03-01', grade: 'QA9|3' });
    expect(await ctx.prisma.gradeChange.findFirst({ where: { userId: nv.id } })).toMatchObject({ grade: 'QA9', step: 3, decision: '03/QĐ' });
    // Termination from 1 April: the last day is 31 March and every seat ends then.
    await decide({ kind: 'HD10', no: '04/QĐ', fromOn: '2027-04-01' });
    expect((await ctx.prisma.employeeRecord.findUnique({ where: { userId: nv.id } }))?.leftOn?.toISOString().slice(0, 10)).toBe('2027-03-31');
    expect((await seats()).at(-1)?.endsOn?.toISOString().slice(0, 10)).toBe('2027-03-31');
    const note = await ctx.prisma.notification.findFirst({ where: { link: { contains: encodeURIComponent('04/QĐ') } }, orderBy: { createdAt: 'desc' } });
    expect(note?.body).toContain('31/03/2027');
  });

  it('sends a rejected asset request back to its maker to edit', async () => {
    const { cookie: ks } = await signInAs('ks', ['HOME-PMO-05']);
    const { cookie: tp } = await signInAs('tp', ['HOME-ADM-01']);
    const r = (await http().post('/ops-records/xin-cap-tai-san').set('Cookie', ks).send({ data: { reason: 'Máy tính cho nhân sự mới', items: [{ name: 'Laptop', qty: 1 }] } }).expect(201)).body;
    await http().post(`/ops-records/xin-cap-tai-san/${r.id}/submit`).set('Cookie', ks).expect(200);
    const req = await ctx.prisma.approvalRequest.findFirstOrThrow({ where: { ruleCode: 'OPS_ASSET_REQUEST' } });
    await http().post(`/approvals/${req.id}/reject`).set('Cookie', tp).send({ note: 'Dùng máy cũ' }).expect(200);
    const back = (await http().get('/ops-records/xin-cap-tai-san').set('Cookie', ks).expect(200)).body.items[0];
    expect(back).toMatchObject({ status: 'REJECTED', canEdit: true, canSubmit: true });
  });

  it('saves the payroll rates, refusing a share over 100 % and a seat without the payroll right', async () => {
    const { cookie: hr } = await signInAs('hr', ['HOME-ADM-03']);
    const { cookie: ks } = await signInAs('ks', ['HOME-PMO-05']);
    const { rates, defaults } = (await http().get('/ops-records/rates').set('Cookie', hr).expect(200)).body;
    expect(rates).toEqual(defaults);
    expect(defaults).toMatchObject({ empSocial: 0.08, erUnion: 0.02, personalDeduction: 15_500_000 });
    await http().put('/ops-records/rates').set('Cookie', ks).send(rates).expect(403);
    await http().put('/ops-records/rates').set('Cookie', hr).send({ ...rates, empSocial: 8 }).expect(400);
    await http().put('/ops-records/rates').set('Cookie', hr).send({ ...rates, baseSalary: 2_530_000 }).expect(200);
    expect((await http().get('/ops-records/rates').set('Cookie', hr).expect(200)).body.rates.baseSalary).toBe(2_530_000);
  });
});
