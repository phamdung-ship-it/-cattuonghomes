import { CostAlerts } from '../src/cost/cost-alerts';
import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();

const approveAll = async (requestId: string, cookies: string[]) => {
  for (const c of cookies) await http().post(`/approvals/${requestId}/approve`).set('Cookie', c).send({}).expect(200);
};

describe('cost control and procurement (C1–C4, C10, G1–G8)', () => {
  beforeEach(async () => {
    await ctx.prisma.project.create({ data: { code: '08', name: 'Đại Hưng Phát', search: 'dai hung phat' } });
    await ctx.prisma.lot.create({ data: { projectCode: '08', code: 'G01', name: 'Nhà ở xã hội', startMonth: 1, endMonth: 20 } });
    await ctx.prisma.costCode.createMany({ data: [
      { code: 'CP2', name: 'Chi phí xây dựng', level: 1, sortOrder: 1 }, { code: 'CP2.03', name: 'Công trình chính', level: 2, parentCode: 'CP2', sortOrder: 2 },
      { code: 'CP5', name: 'Chi phí tư vấn', level: 1, sortOrder: 3 }, { code: 'CP5.03', name: 'Khảo sát địa hình', level: 2, parentCode: 'CP5', sortOrder: 4 },
      { code: 'CP7', name: 'Dự phòng', level: 1, sortOrder: 5 },
    ] });
  });

  it('approves a TMĐT version, controls cost by code, blocks a contract over its package and raises the alerts', async () => {
    const { cookie: qs } = await signInAs('qs', ['HOME-PMO-04']);
    const { cookie: pm } = await signInAs('pm', ['HOME-PMO-01']);
    const { cookie: fin } = await signInAs('ktt', ['HOME-FIN-01']);
    const { cookie: legal } = await signInAs('pc', ['HOME-ADM-02']);
    const { cookie: bod } = await signInAs('gd', ['HOME-BOD-01']);
    const v = (await http().post('/tmdt').set('Cookie', qs).send({ projectCode: '08', code: 'TMDT-01', name: 'TMĐT phê duyệt', kind: 'FIRST_APPROVAL', decisionRef: '68/QĐ', decidedOn: '2026-01-05', lines: [
      { costCode: 'CP2', item: 'Nhà A', part: 'NOXH', afterTax: '1000' }, { costCode: 'CP5.03', beforeTax: '90', tax: '10', afterTax: '100' }, { costCode: 'CP7', afterTax: '50' },
    ] }).expect(201)).body;
    await http().post('/tmdt').set('Cookie', qs).send({ projectCode: '08', code: 'X', name: 'x', kind: 'ADJUSTMENT', lines: [{ costCode: 'CP2', beforeTax: '1', tax: '1', afterTax: '5' }] }).expect(400);
    const sent = (await http().post(`/tmdt/${v.id}/submit`).set('Cookie', qs).expect(201)).body;
    await approveAll(sent.requestId, [pm, fin, legal, bod]);
    const list = (await http().get('/tmdt?project=08').set('Cookie', qs).expect(200)).body;
    expect(list.cards).toMatchObject({ control: '1150', controlCode: 'TMDT-01', contingency: '50', pending: 0 });
    expect((await http().get(`/tmdt/${v.id}`).set('Cookie', qs).expect(200)).body.groups.map((g: { code: string; afterTax: string }) => [g.code, g.afterTax])).toEqual([['CP2', '1000'], ['CP5', '100'], ['CP7', '50']]);

    const pkg = (await http().post('/procurement/packages').set('Cookie', pm).send({ projectCode: '08', code: 'GT-01', name: 'Khảo sát', packageType: 'LGT-TV', costCode: 'CP5.03', selectionMethod: 'HTLC-CDT', price: '120' }).expect(201)).body;
    await http().post('/procurement/packages').set('Cookie', pm).send({ projectCode: '08', code: 'GT-02', name: 'x', packageType: 'LGT-TV', costCode: 'CP5' }).expect(400);
    const est = (await http().post(`/procurement/packages/${pkg.id}/estimates`).set('Cookie', qs).send({ beforeTax: '72', tax: '8' }).expect(201)).body;
    const es = (await http().post(`/procurement/packages/estimates/${est.id}/submit`).set('Cookie', qs).expect(201)).body;
    const { cookie: qlcl } = await signInAs('qlcl', ['HOME-PMO-03']);
    await approveAll(es.requestId, [qlcl, legal, pm, bod]);
    expect((await http().get(`/procurement/packages/${pkg.id}`).set('Cookie', qs).expect(200)).body).toMatchObject({ control: '80', flags: [] });

    // BR-309, logged in «Lịch sử chặn».
    await http().post('/contracts').set('Cookie', qs).send({ projectCode: '08', kind: 'CONSULTING', number: 'HĐ-KS', name: 'Khảo sát', contractor: 'Công ty KS', value: '90', packageId: pkg.id }).expect(409);
    const blocks = (await http().get('/cost/blocks?project=08').set('Cookie', qs).expect(200)).body;
    expect(blocks.items[0]).toMatchObject({ rule: 'BR-309', kind: 'Hợp đồng', seat: expect.stringContaining('') });
    expect(blocks).toMatchObject({ kinds: ['Hợp đồng'], rules: ['BR-309'] });
    expect((await http().get('/cost/blocks?project=08&rule=BR-310').set('Cookie', qs).expect(200)).body.total).toBe(0);
    expect((await http().get('/cost/blocks?project=08&kind=H%E1%BB%A3p%20%C4%91%E1%BB%93ng&rule=BR-309').set('Cookie', qs).expect(200)).body.total).toBe(1);
    await http().post('/contracts').set('Cookie', qs).send({ projectCode: '08', kind: 'CONSULTING', number: 'HĐ-KS', name: 'Khảo sát', contractor: 'Công ty KS', value: '80', packageId: pkg.id, costCode: 'CP5.03', status: 'ACTIVE', signedOn: '2026-02-01' }).expect(201);
    const listed = (await http().get('/procurement/packages?project=08&group=TU_VAN').set('Cookie', qs).expect(200)).body.items[0];
    expect(listed).toMatchObject({ code: 'GT-01', contractors: 1, contractList: [expect.objectContaining({ number: 'HĐ-KS', contractor: 'Công ty KS' })], control: '80', committed: '80', advanced: '0', accepted: '0', approvedSpend: null });

    // L25: a consultancy package files under its heading; the list sorts by the project's order of work and filters on it.
    await http().patch(`/procurement/packages/${pkg.id}`).set('Cookie', pm).send({ consultKind: 'KS_DIA_CHAT' }).expect(200);
    await http().post('/procurement/packages').set('Cookie', pm).send({ projectCode: '08', code: 'GT-00', name: 'Quy hoạch 1/500', packageType: 'LGT-TV', consultKind: 'QUY_HOACH' }).expect(201);
    await http().post('/procurement/packages').set('Cookie', pm).send({ projectCode: '08', code: 'GT-03', name: 'x', packageType: 'LGT-TV', consultKind: 'KHONG_CO' }).expect(400);
    const byKind = (await http().get('/procurement/packages?project=08&sort=consultKind:asc').set('Cookie', qs).expect(200)).body.items;
    expect(byKind.map((r: { code: string; consultLabel: string | null }) => [r.code, r.consultLabel])).toEqual([['GT-00', 'Tư vấn quy hoạch'], ['GT-01', 'Tư vấn khảo sát địa chất']]);
    expect((await http().get('/procurement/packages?project=08&consult=QUY_HOACH').set('Cookie', qs).expect(200)).body.items.map((r: { code: string }) => r.code)).toEqual(['GT-00']);

    const control = (await http().get('/cost/control?project=08').set('Cookie', qs).expect(200)).body;
    expect(control.rows.find((r: { code: string }) => r.code === 'CP5')).toMatchObject({ tmdt: '100', packagePrice: '80', committed: '80', committedPct: 80, forecast: '80', level: null });
    expect(control.rows.find((r: { code: string }) => r.code === 'CP2')).toMatchObject({ tmdt: '1000', committed: '0', forecast: '1000' });
    expect(control.items).toEqual(['Nhà A']);
    const noxh = (await http().get('/cost/control?project=08&part=NOXH').set('Cookie', qs).expect(200)).body.rows;
    expect(noxh.find((r: { code: string }) => r.code === 'CP2')).toMatchObject({ tmdt: '1000' });
    expect(noxh.find((r: { code: string }) => r.code === 'CP5')).toMatchObject({ tmdt: null, packagePrice: '0', committed: '0' });
    expect((await http().get('/cost/control?project=08&part=COMMON').set('Cookie', qs).expect(200)).body.rows.find((r: { code: string }) => r.code === 'CP5')).toMatchObject({ tmdt: '100', committed: '80' });
    const byItem = (await http().get('/cost/control?project=08&item=Nh%C3%A0%20A').set('Cookie', qs).expect(200)).body;
    expect(byItem.totals).toMatchObject({ tmdt: '1000', committed: '0' });
    expect((await http().get('/cost/forecast?project=08').set('Cookie', qs).expect(200)).body.cards).toMatchObject({ contingency: '50', used: '0' });

    // Other files seed the rule catalogue, which the harness does not empty.
    await ctx.prisma.alertRule.createMany({ skipDuplicates: true, data: [
      { code: 'BR-312', name: 'Cam kết theo khoản mục', module: 'T3', level: 'YELLOW', schedule: 'CA_HAI' }, { code: 'BR-307', name: 'Dự toán gói so với TMĐT', module: 'T3', level: 'RED', schedule: 'CA_HAI' },
    ] });
    const alerts = ctx.app.get(CostAlerts);
    expect(await alerts.br312('08')).toEqual([]);
    await ctx.prisma.procPackage.update({ where: { id: pkg.id }, data: { price: '500' } });
    await ctx.prisma.packageEstimate.deleteMany({});
    expect((await alerts.br307('08')).map((c) => c.objectLabel)).toEqual(['CP5']);
  });

  it('runs a selection from plan to signed result, with the panel kept apart from the drafter', async () => {
    const { cookie: pm, user: pmUser } = await signInAs('pm', ['HOME-PMO-01']);
    const { cookie: qs, user: qsUser } = await signInAs('qs', ['HOME-PMO-04']);
    const { cookie: legal } = await signInAs('pc', ['HOME-ADM-02']);
    const { cookie: bod } = await signInAs('gd', ['HOME-BOD-01']);
    const pkg = (await http().post('/procurement/packages').set('Cookie', qs).send({ projectCode: '08', code: 'GT-XL', name: 'Xây lắp nhà ở', packageType: 'LGT-XL', costCode: 'CP2.03', selectionMethod: 'HTLC-CGCT', price: '1000', lotCode: 'G01' }).expect(201)).body;

    await http().post('/procurement/plans').set('Cookie', qs).send({ projectCode: '08', code: 'KH-01', name: 'Kế hoạch', lines: [{ packageId: pkg.id, selectionMethod: 'HTLC-CGCT', startOn: '2026-03-01', resultOn: '2026-02-01' }] }).expect(400);
    const plan = (await http().post('/procurement/plans').set('Cookie', qs).send({ projectCode: '08', code: 'KH-01', name: 'Kế hoạch', decisionRef: '12/QĐ-KHLCNT', decidedOn: '2026-02-01', lines: [{ packageId: pkg.id, selectionMethod: 'HTLC-CGCT', startOn: '2026-02-10', resultOn: '2026-03-01', signOn: '2026-03-10' }] }).expect(201)).body;
    const ps = (await http().post(`/procurement/plans/${plan.id}/submit`).set('Cookie', qs).expect(201)).body;
    await approveAll(ps.requestId, [pm, legal, bod]);
    expect((await ctx.prisma.lot.findFirstOrThrow({ where: { code: 'G01' } })).planDecisionRef).toBe('12/QĐ-KHLCNT');
    expect((await http().get('/procurement/plans?project=08').set('Cookie', qs).expect(200)).body.effective).toMatchObject({ code: 'KH-01', cards: { packages: 1, control: '1000' } });

    const tpl = (await http().post('/procurement/templates').set('Cookie', qs).send({ code: 'MAU-XL', name: 'Mẫu xây lắp', packageType: 'LGT-XL', selectionMethod: 'HTLC-CGCT', body: 'Gói {{ten_goi}} giá {{gia_goi}}, khởi công {{ngay_kc}}', criteria: [{ code: 'TC1', group: 'ELIGIBILITY', content: 'Tư cách' }, { code: 'NL1', group: 'CAPABILITY', content: 'Năng lực' }], fields: [{ key: 'ngay_kc', label: 'Ngày khởi công' }] }).expect(201)).body;
    await http().post(`/procurement/templates/${tpl.id}/submit`).set('Cookie', qs).expect(400);
    await http().patch(`/procurement/templates/${tpl.id}`).set('Cookie', qs).send({ criteria: [{ code: 'TC1', group: 'ELIGIBILITY', content: 'Tư cách' }, { code: 'NL1', group: 'CAPABILITY', content: 'Năng lực' }, { code: 'G1', group: 'PRICE', content: 'Giá' }] }).expect(200);
    const ts = (await http().post(`/procurement/templates/${tpl.id}/submit`).set('Cookie', qs).expect(201)).body;
    await approveAll(ts.requestId, [legal, pm]);

    const rfp = (await http().post(`/procurement/packages/${pkg.id}/rfp`).set('Cookie', qs).send({ templateId: tpl.id, inviter: 'Ban QLDA', invitees: [{ bidder: 'Công ty A' }, { bidder: 'Công ty B' }] }).expect(201)).body;
    await http().post(`/procurement/rfps/${rfp.id}/submit`).set('Cookie', qs).expect(400);
    await http().patch(`/procurement/rfps/${rfp.id}`).set('Cookie', qs).send({ values: { ngay_kc: '01/04/2026' } }).expect(200);
    const composed = (await http().get(`/procurement/packages/${pkg.id}/rfp`).set('Cookie', pm).expect(200)).body;
    expect(composed.segments.find((x: { key?: string }) => x.key === 'gia_goi')).toMatchObject({ masked: true, value: null });
    const rs = (await http().post(`/procurement/rfps/${rfp.id}/submit`).set('Cookie', qs).expect(201)).body;
    await approveAll(rs.requestId, [legal, pm]);
    await http().post(`/procurement/rfps/${rfp.id}/issue`).set('Cookie', qs).send({ issuedOn: '2026-02-10', deadline: '2026-02-20T10:00:00+07:00' }).expect(201);

    await http().post(`/procurement/packages/${pkg.id}/bids`).set('Cookie', qs).send({ bidder: 'Công ty C', receivedAt: '2026-02-19T09:00:00+07:00', beforeTax: '800' }).expect(400);
    const bid = (await http().post(`/procurement/packages/${pkg.id}/bids`).set('Cookie', qs).send({ bidder: 'Công ty A', receivedAt: '2026-02-19T09:00:00+07:00', beforeTax: '800', tax: '80' }).expect(201)).body;
    await http().post(`/procurement/packages/${pkg.id}/panel`).set('Cookie', pm).send({ userId: qsUser.id }).expect(409);
    await http().post(`/procurement/packages/${pkg.id}/panel`).set('Cookie', qs).send({ userId: pmUser.id, noConflict: true }).expect(201);
    expect((await http().post(`/procurement/packages/${pkg.id}/run-checks`).set('Cookie', qs).expect(201)).body.lines).toBe(3);
    const bids = (await http().get(`/procurement/packages/${pkg.id}/bids`).set('Cookie', pm).expect(200)).body;
    const priceLine = bids.bids[0].checks.find((c: { criterion: string }) => c.criterion === 'G1');
    expect(priceLine.proposal).toBe('PASS');
    await http().post(`/procurement/checks/${priceLine.id}/conclude`).set('Cookie', qs).send({ conclusion: 'PASS' }).expect(403);
    for (const c of bids.bids[0].checks) await http().post(`/procurement/checks/${c.id}/conclude`).set('Cookie', pm).send({ conclusion: 'PASS' }).expect(201);

    const res = (await http().post(`/procurement/packages/${pkg.id}/result`).set('Cookie', qs).send({ bidId: bid.id, decisionRef: '20/QĐ-KQ' }).expect(201)).body;
    expect((await http().get(`/procurement/results/${res.id}/dry-run`).set('Cookie', qs).expect(200)).body.blockers).toEqual(['tổ chấm chưa ký báo cáo hoặc chưa cam kết không xung đột lợi ích']);
    await http().post(`/procurement/results/${res.id}/submit`).set('Cookie', qs).expect(409);
    await ctx.prisma.panelMember.updateMany({ data: { signedReport: true } });
    const rr = (await http().post(`/procurement/results/${res.id}/submit`).set('Cookie', qs).expect(201)).body;
    await http().post(`/approvals/${rr.requestId}/approve`).set('Cookie', pm).send({}).expect(200);
    await http().post(`/procurement/results/${res.id}/consent`).set('Cookie', legal).send({ needsConsent: false }).expect(400);
    await http().post(`/procurement/results/${res.id}/consent`).set('Cookie', legal).send({ needsConsent: false, reason: 'Dưới ngưỡng chấp thuận' }).expect(201);
    await approveAll(rr.requestId, [legal, bod]);
    await http().post(`/procurement/results/${res.id}/sign`).set('Cookie', qs).send({ signedRef: '20/QĐ-KQ', signedOn: '2026-03-01', signer: 'Giám đốc Khối' }).expect(201);
    expect((await ctx.prisma.procPackage.findUniqueOrThrow({ where: { id: pkg.id } })).status).toBe('AWARDED');

    const auto = (await http().get('/procurement/automation?project=08').set('Cookie', qs).expect(200)).body;
    expect(auto).toMatchObject({ m: 7, t: 7, agreement: 100 });
    const selecting = (await http().get('/procurement/selecting?project=08').set('Cookie', qs).expect(200)).body;
    expect(selecting.items[0]).toMatchObject({ code: 'GT-XL', step: 'Đã xong', bids: 1, methodCode: 'HTLC-CGCT' });
    expect(selecting).toMatchObject({ cards: { all: 1, receiving: 0 }, methods: [{ value: 'HTLC-CGCT' }] });
    expect((await http().get('/procurement/selecting?project=08&method=HTLC-CDT').set('Cookie', qs).expect(200)).body).toMatchObject({ total: 0, cards: { all: 0 } });
    expect((await http().get('/procurement/selecting?project=08&stage=BIDS').set('Cookie', qs).expect(200)).body.total).toBe(0);
  });

  it('lists the appendices that move contract values (SCR-T3-14)', async () => {
    const { cookie: qs, user } = await signInAs('qs', ['HOME-PMO-04']);
    const pkg = await ctx.prisma.procPackage.create({ data: { projectCode: '08', code: 'GT-TV', name: 'Tư vấn', packageType: 'LGT-TV', price: '1100' } });
    const c = await ctx.prisma.contract.create({ data: { projectCode: '08', number: 'HĐ-1', name: 'Tư vấn', kind: 'CONSULTING', contractor: 'A', value: '1000', vatRate: '10', status: 'ACTIVE', packageId: pkg.id } });
    const other = await ctx.prisma.contract.create({ data: { projectCode: '08', number: 'HĐ-2', name: 'Khác', kind: 'CONSULTING', contractor: 'B', value: '10', status: 'ACTIVE' } });
    await ctx.prisma.contractAppendix.create({ data: { contractId: other.id, number: '01', value: '5', status: 'DRAFT', createdById: user.id } });
    await ctx.prisma.contractAppendix.createMany({ data: [
      { contractId: c.id, number: '01', value: '100', status: 'SIGNED', createdById: user.id }, { contractId: c.id, number: '02', value: '-30', status: 'SIGNED', createdById: user.id },
      { contractId: c.id, number: '03', value: '500', status: 'PENDING', createdById: user.id },
    ] });
    const r = (await http().get('/cost/changes?project=08').set('Cookie', qs).expect(200)).body;
    expect(r).toMatchObject({ total: 4, cards: { up: '100', down: '-30', net: '70', netPct: 6.93 } });
    const mine = (await http().get(`/cost/changes?project=08&contract=${c.id}&sort=value:asc`).set('Cookie', qs).expect(200)).body;
    expect(mine.total).toBe(3);
    expect(mine.contracts.map((x: { number: string }) => x.number)).toEqual(['HĐ-1', 'HĐ-2']);
    expect(mine.items).toMatchObject([
      { number: '02', beforeTax: '-27', tax: '-3', withinContingency: true, priceEffective: true },
      { number: '01', beforeTax: '91', tax: '9', withinContingency: true, priceEffective: true },
      { number: '03', withinContingency: false, priceEffective: false, document: null },
    ]);
  });
});
