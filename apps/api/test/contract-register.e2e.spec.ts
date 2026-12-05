import { claimHash } from '../src/site/payments.controller';
import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();

describe('contract register parity (SCR-T3-04, SCR-T3-05, group register)', () => {
  beforeEach(async () => {
    await ctx.prisma.project.create({ data: { code: '07', name: 'Cát Tường Smart City', search: 'cat tuong smart city' } });
    await ctx.prisma.costCode.createMany({ data: [{ code: 'CP5', name: 'Chi phí tư vấn', level: 1 }, { code: 'CP5.03', name: 'Khảo sát địa hình', level: 2, parentCode: 'CP5' }] });
  });

  it('keeps the cost-code catalogue, refusing to delete a code in use', async () => {
    const { cookie: admin } = await signInAs('ktt', ['HOME-FIN-01']);
    const { cookie: qs } = await signInAs('qs', ['HOME-PMO-04']);
    const page = (await http().get('/cost-codes?size=1').set('Cookie', qs).expect(200)).body;
    expect(page).toMatchObject({ total: 2, items: [{ code: 'CP5' }] });
    await http().post('/cost-codes').set('Cookie', qs).send({ code: 'CP5.04', name: 'ĐTM' }).expect(403);
    await http().post('/cost-codes').set('Cookie', admin).send({ code: 'CP9.01', name: 'Không có cha' }).expect(400);
    expect((await http().post('/cost-codes').set('Cookie', admin).send({ code: 'CP5.04', name: 'ĐTM' }).expect(201)).body).toMatchObject({ level: 2, parentCode: 'CP5' });
    await http().patch('/cost-codes/CP5.04').set('Cookie', admin).send({ name: 'Lập báo cáo ĐTM' }).expect(200);
    await http().delete('/cost-codes/CP5').set('Cookie', admin).expect(409);
    await http().delete('/cost-codes/CP5.04').set('Cookie', admin).expect(200);
  });

  it('filters contracts by the day they were signed and counts finance spends and paid history as approved spend', async () => {
    const { cookie: qs, user } = await signInAs('qs', ['HOME-PMO-04']);
    const make = (number: string, signedOn: string, paid: string) => ctx.prisma.contract.create({ data: { projectCode: '07', kind: 'CONSULTING', number, name: `Gói ${number}`, contractor: 'Công ty A', value: 100_000_000, paid, status: 'ACTIVE', signedOn: new Date(signedOn), search: number.toLowerCase() } });
    const moved = await make('HĐ-01', '2025-06-01', '40000000');
    const linked = await make('HĐ-02', '2026-02-01', '0');
    await make('HĐ-03', '2026-05-01', '0');
    await ctx.prisma.spendRequest.create({ data: { code: 'DNC-1', kind: 'CONTRACT_PAYMENT', contractId: linked.id, payee: 'Công ty A', purpose: 'Đợt 1', amount: 25_000_000, approvedAmount: 20_000_000, dueOn: new Date('2026-02-10'), status: 'PAID', createdById: user.id } });
    await ctx.prisma.spendRequest.create({ data: { code: 'DNC-2', kind: 'CONTRACT_PAYMENT', contractId: linked.id, payee: 'Công ty A', purpose: 'Nháp', amount: 9_000_000, dueOn: new Date('2026-02-10'), createdById: user.id } });

    const page = (await http().get('/contracts?project=07&from=2026-01-01&to=2026-03-31').set('Cookie', qs).expect(200)).body;
    expect(page.items.map((c: { number: string }) => c.number)).toEqual(['HĐ-02']);
    expect(page.items[0]).toMatchObject({ approvedSpend: '20000000', paidCount: 1 });
    expect((await http().get('/contracts?project=07&to=2025-12-31').set('Cookie', qs).expect(200)).body.items).toMatchObject([{ id: moved.id, approvedSpend: '40000000', paidCount: 0 }]);
    expect((await http().get('/contracts?project=07&from=2026-13-01').set('Cookie', qs).expect(200)).body.total).toBe(3);
    expect((await http().get('/contracts/facets?project=07&from=2026-04-01').set('Cookie', qs).expect(200)).body.groups).toEqual({ CONSULTING: 1 });

    // L38: a settlement typed in moves the contract to «Đã quyết toán»; paid beyond the approved advance counts as approved.
    await ctx.prisma.contractAdvance.create({ data: { contractId: moved.id, number: 1, requestedOn: new Date('2025-07-01'), amount: 20_000_000, status: 'APPROVED' } });
    await ctx.prisma.contract.update({ where: { id: moved.id }, data: { settledValue: 100_000_000 } });
    const settled = (await http().get('/contracts?project=07&stage=LIQUIDATED').set('Cookie', qs).expect(200)).body.items;
    expect(settled).toMatchObject([{ id: moved.id, stage: { code: 'LIQUIDATED', label: 'Đã quyết toán, thanh lý' }, approvedSpend: '40000000', paidCount: 1 }]);
    expect((await http().get('/contracts?project=07&stage=ACCEPTED,IN_PROGRESS').set('Cookie', qs).expect(200)).body.total).toBe(2);
  });

  it('books acceptances, advances, invoices and events on a contract and keeps its ledger', async () => {
    const { cookie: qs } = await signInAs('qs', ['HOME-PMO-04']);
    const { cookie: pm } = await signInAs('pm', ['HOME-PMO-01']);
    const base = { projectCode: '07', kind: 'CONSULTING', number: '12/2026/HĐTV', name: 'Khảo sát địa hình', contractor: 'Công ty Khảo sát A', value: '108000000', advanceRate: 30, costCode: 'CP5.03', valueBeforeTax: '100000000', taxAmount: '8000000', vatRate: 8 };
    await http().post('/contracts').set('Cookie', qs).send({ ...base, costCode: 'CP0' }).expect(400);
    await http().post('/contracts').set('Cookie', qs).send({ ...base, partyA: 'Công ty Khảo sát A' }).expect(400);
    const c = (await http().post('/contracts').set('Cookie', qs).send({ ...base, status: 'DRAFT' }).expect(201)).body;
    expect(c).toMatchObject({ costCode: 'CP5.03', taxMismatch: false, flags: [] });
    expect((await http().get('/contracts/number-check?project=07&number=12/2026/hdtv').set('Cookie', qs).expect(200)).body.taken).toMatchObject({ id: c.id });

    await http().post(`/contracts/${c.id}/acceptances`).set('Cookie', qs).send({ minutesOn: '2026-03-01', valueBeforeTax: '50000000', tax: '4000000' }).expect(409);
    await ctx.prisma.contract.update({ where: { id: c.id }, data: { status: 'ACTIVE', signedOn: new Date('2026-01-10') } });

    await http().post(`/contracts/${c.id}/advances`).set('Cookie', qs).send({ requestedOn: '2026-01-15', amount: '40000000' }).expect(409);
    const adv = (await http().post(`/contracts/${c.id}/advances`).set('Cookie', qs).send({ requestedOn: '2026-01-15', amount: '30000000' }).expect(201)).body;
    expect(adv.number).toBe(1);
    await http().post(`/contracts/${c.id}/acceptances`).set('Cookie', pm).send({ minutesOn: '2026-03-01', valueBeforeTax: '1' }).expect(403);
    const a1 = (await http().post(`/contracts/${c.id}/acceptances`).set('Cookie', qs).send({ minutesOn: '2026-03-01', fromOn: '2026-01-10', toOn: '2026-02-28', valueBeforeTax: '50000000', tax: '4000000' }).expect(201)).body;
    expect(a1).toMatchObject({ number: 1, value: '54000000' });
    // BR-321: the cumulative acceptance stops at the effective contract price.
    await http().post(`/contracts/${c.id}/acceptances`).set('Cookie', qs).send({ minutesOn: '2026-04-01', valueBeforeTax: '50000000', tax: '4000001' }).expect(409);
    await http().post(`/contracts/${c.id}/acceptances`).set('Cookie', qs).send({ minutesOn: '2026-04-01', kind: 'COMPLETION', valueBeforeTax: '50000000', tax: '4000000' }).expect(201);
    await http().post(`/contracts/${c.id}/acceptances`).set('Cookie', qs).send({ minutesOn: '2026-04-02', kind: 'COMPLETION', valueBeforeTax: '1' }).expect(409);

    const inv = (await http().post(`/contracts/${c.id}/invoices`).set('Cookie', qs).send({ symbol: '1C26T', number: '0001', issuedOn: '2026-03-02', beforeTax: '50000000', tax: '4000000', vatRate: 8, acceptanceId: a1.id }).expect(201)).body;
    expect(inv.total).toBe('54000000');
    await http().post(`/contracts/${c.id}/invoices`).set('Cookie', qs).send({ symbol: '1C26T', number: '0001', issuedOn: '2026-03-02', beforeTax: '1' }).expect(409);
    await http().delete(`/contracts/acceptances/${a1.id}`).set('Cookie', qs).expect(409);
    await http().post(`/contracts/${c.id}/events`).set('Cookie', pm).send({ kind: 'SIGNED', on: '2026-01-10', effectiveOn: '2026-01-09' }).expect(400);
    const ev = (await http().post(`/contracts/${c.id}/events`).set('Cookie', pm).send({ kind: 'SIGNED', on: '2026-01-10', basisRef: '12/2026/HĐTV' }).expect(201)).body;
    await http().patch(`/contracts/events/${ev.id}`).set('Cookie', pm).send({ reason: 'Ký hợp đồng' }).expect(200);

    // «Nháp → Gửi → Kiểm tra → Duyệt»: nothing counts before the matrix approves it.
    expect((await http().get(`/contracts/${c.id}/overview`).set('Cookie', qs).expect(200)).body.cards).toMatchObject({ accepted: '0', advanceBalance: '0', approvedSpend: null });
    const { cookie: fin } = await signInAs('ktt', ['HOME-FIN-01']);
    const sent = (await http().post(`/contracts/advances/${adv.id}/submit`).set('Cookie', qs).expect(201)).body;
    await http().patch(`/contracts/advances/${adv.id}`).set('Cookie', qs).send({ amount: '1' }).expect(409);
    const queue = (await http().get('/payment-queue?project=07&type=ADVANCE&queue=CHECK').set('Cookie', fin).expect(200)).body;
    expect(queue).toMatchObject({ total: 1, items: [{ code: 'TU-1', status: 'PENDING', requestId: sent.requestId }] });
    expect((await http().get('/payment-queue?project=07&queue=SENT').set('Cookie', qs).expect(200)).body.total).toBe(1);
    await http().post(`/approvals/${sent.requestId}/approve`).set('Cookie', fin).send({}).expect(200);
    await http().post(`/approvals/${sent.requestId}/approve`).set('Cookie', pm).send({}).expect(200);
    expect((await http().get('/payment-queue?project=07&queue=APPROVED').set('Cookie', qs).expect(200)).body.items[0]).toMatchObject({ code: 'TU-1', status: 'APPROVED' });
    const tu1 = (await http().get('/payment-queue?project=07&type=ADVANCE').set('Cookie', qs).expect(200)).body.items[0];
    const bucket = !tu1.due ? 'NONE' : tu1.overdue ? 'OVERDUE' : 'LATER,SOON';
    expect((await http().get(`/payment-queue?project=07&type=ADVANCE&due=${bucket}`).set('Cookie', qs).expect(200)).body.total).toBe(1);
    expect((await http().get(`/payment-queue?project=07&type=ADVANCE&due=${bucket === 'NONE' ? 'OVERDUE' : 'NONE'}`).set('Cookie', qs).expect(200)).body.total).toBe(0);
    await ctx.prisma.contractAcceptance.updateMany({ where: { contractId: c.id }, data: { status: 'APPROVED' } });

    const o = (await http().get(`/contracts/${c.id}/overview`).set('Cookie', qs).expect(200)).body;
    expect(o.cards.approvedSpend).toBe('30000000');
    const dry = (await http().post(`/contracts/${c.id}/dry-run`).set('Cookie', qs).expect(201)).body;
    expect(dry.find((r: { code: string }) => r.code === 'BR-321')).toMatchObject({ ok: true, detail: '108000000 / 108000000 đ' });
    expect(dry.find((r: { code: string }) => r.code === 'VOUCHERS')).toMatchObject({ ok: false, detail: '1 phiếu còn thiếu' });
    expect(o.stage).toEqual({ code: 'ACCEPTED', label: 'Đã nghiệm thu hoàn thành' });
    expect(o.cards).toMatchObject({ effective: '108000000', accepted: '108000000', advanceBalance: '30000000', pending: 0 });
    expect(o.acceptances.map((a: { cumulative: string; percent: number }) => [a.cumulative, a.percent])).toEqual([['54000000', 50], ['108000000', 100]]);
    expect(o.advances[0]).toMatchObject({ amount: '30000000', recovered: '0', outstanding: '30000000' });
    expect(o.ledger).toMatchObject({ debit: '108000000', credit: '30000000', balance: '78000000', payable: '78000000' });

    const list = (await http().get('/contracts?project=07&costCode=CP5.03&stage=ACCEPTED').set('Cookie', qs).expect(200)).body;
    expect(list.items[0]).toMatchObject({ id: c.id, costName: 'Khảo sát địa hình', accepted: '108000000', acceptancePercent: 100, advanceBalance: '30000000' });
    expect((await http().get('/contracts?project=07&stage=IN_PROGRESS').set('Cookie', qs).expect(200)).body.total).toBe(0);
    expect((await http().get('/contracts/summary?project=07').set('Cookie', qs).expect(200)).body).toMatchObject({ effective: '108000000', advanceBalance: '30000000', withAdvance: 1 });

    await http().delete(`/contracts/invoices/${inv.id}`).set('Cookie', qs).expect(200);
    await http().delete(`/contracts/acceptances/${a1.id}`).set('Cookie', qs).expect(409);
    await http().delete(`/contracts/advances/${adv.id}`).set('Cookie', qs).expect(409);
    await http().delete(`/contracts/events/${ev.id}`).set('Cookie', pm).expect(200);
  });

  it('keeps the group register by tier, with its ledger and manual entries', async () => {
    const { cookie: qs } = await signInAs('qs', ['HOME-PMO-04']);
    const { cookie: sales } = await signInAs('banhang', ['HOME-SAL-01']);
    await http().get('/group-contracts?project=07').set('Cookie', sales).expect(403);
    const ab = (await http().post('/group-contracts').set('Cookie', qs).send({ projectCode: '07', number: '07/07/01/CTS/CT-XL', name: 'Trạm y tế', tier: 'A_B', partyA: 'CTCP Cát Tường', partyB: 'Công ty TNHH Xây lắp Cát Tường', value: '10000000000' }).expect(201)).body;
    await http().post('/group-contracts').set('Cookie', qs).send({ projectCode: '07', number: 'X', name: 'Sai cấp', tier: 'B1_B2', parentId: ab.id }).expect(400);
    const bb = (await http().post('/group-contracts').set('Cookie', qs).send({ projectCode: '07', number: '07/01/XD/01', name: 'Thi công phần thân', tier: 'B_B1', parentId: ab.id, value: '8000000000' }).expect(201)).body;
    expect(bb.parent).toMatchObject({ id: ab.id });

    const page = (await http().get('/group-contracts?project=07&tier=B_B1&size=1').set('Cookie', qs).expect(200)).body;
    expect(page).toMatchObject({ total: 1, items: [{ id: bb.id, paid: '0', paidCount: 0 }] });
    expect((await http().get('/group-contracts/summary?project=07').set('Cookie', qs).expect(200)).body.tiers.slice(0, 2)).toEqual([{ tier: 'A_B', count: 1, value: '10000000000' }, { tier: 'B_B1', count: 1, value: '8000000000' }]);

    await http().post(`/group-contracts/${bb.id}/entries`).set('Cookie', qs).send({ kind: 'ACCEPTANCE', on: '2026-05-01', amount: '3000000000', refCode: 'BB-01' }).expect(201);
    const l = (await http().post(`/group-contracts/${bb.id}/entries`).set('Cookie', qs).send({ kind: 'PAYMENT', on: '2026-05-10', amount: '2500000000', retention: '150000000' }).expect(201)).body;
    expect(l).toMatchObject({ debit: '3000000000', credit: '2500000000', payable: '500000000', canAdd: true });
    expect(l.entries.map((e: { kind: string }) => e.kind)).toEqual(['ACCEPTANCE', 'PAYMENT', 'RETENTION']);
    const payment = l.entries.find((e: { kind: string }) => e.kind === 'PAYMENT');
    await http().post(`/group-contracts/entries/${payment.id}/cancel`).set('Cookie', qs).send({ reason: 'sai' }).expect(400);
    const after = (await http().post(`/group-contracts/entries/${payment.id}/cancel`).set('Cookie', qs).send({ reason: 'Nhập nhầm đợt' }).expect(201)).body;
    expect(after.entries.map((e: { kind: string }) => e.kind)).toEqual(['ACCEPTANCE']);
    expect((await http().get(`/group-contracts/${bb.id}`).set('Cookie', qs).expect(200)).body).toMatchObject({ paid: '0', parent: { number: '07/07/01/CTS/CT-XL' } });

    await http().delete(`/group-contracts/${ab.id}`).set('Cookie', qs).expect(409);
    await http().delete(`/group-contracts/${bb.id}`).set('Cookie', qs).expect(409);
    await http().patch(`/group-contracts/${bb.id}`).set('Cookie', qs).send({ status: 'LIQUIDATED' }).expect(200);
    await http().post(`/group-contracts/${bb.id}/entries`).set('Cookie', qs).send({ kind: 'ADVANCE', on: '2026-06-01', amount: '1' }).expect(409);
    expect((await http().get(`/group-contracts/${bb.id}/items`).set('Cookie', qs).expect(200)).body).toMatchObject({ total: '0', items: [] });
  });

  it('adds up payments before, in and up to a period (SCR-T3-13)', async () => {
    const { cookie: qs, user } = await signInAs('qs', ['HOME-PMO-04']);
    const c = await ctx.prisma.contract.create({ data: { projectCode: '07', number: 'HĐ-01', name: 'Thi công', contractor: 'Nhà thầu A', value: '1000', status: 'ACTIVE' } });
    await ctx.prisma.contractAdvance.create({ data: { contractId: c.id, number: 1, requestedOn: new Date('2026-01-01'), amount: '100', status: 'APPROVED' } });
    const claim = (number: number, status: 'APPROVED' | 'SUBMITTED', current: number) => ({
      contractId: c.id, number, periodTo: new Date(`2026-0${number + 1}-28`), status, completed: '0', previous: '0', current: String(current), recovery: '10', retention: '5', penalty: '0', requested: String(current - 15), createdById: user.id,
    });
    await ctx.prisma.paymentClaim.createMany({ data: [claim(1, 'APPROVED', 300), claim(2, 'APPROVED', 200), claim(3, 'SUBMITTED', 100)] });
    const page = (await http().get('/payment-cumulative?project=07').set('Cookie', qs).expect(200)).body;
    expect(page.items[0]).toMatchObject({ number: 'HĐ-01', claims: 2, latest: { number: 3, status: 'SUBMITTED' }, net: '470', retained: '10' });
    const k = (await http().get(`/payment-cumulative/${c.id}`).set('Cookie', qs).expect(200)).body;
    expect(k.claim).toMatchObject({ number: 3, approved: false });

    // «Kiểm tra bản PDF»: the content code of an approved claim matches until the claim changes under it.
    const first = await ctx.prisma.paymentClaim.findFirstOrThrow({ where: { contractId: c.id, number: 1 } });
    const code = claimHash(first);
    await ctx.prisma.paymentClaim.update({ where: { id: first.id }, data: { contentHash: code } });
    await http().get('/payment-cumulative/verify?project=07&code=abc').set('Cookie', qs).expect(400);
    expect((await http().get(`/payment-cumulative/verify?project=07&code=${code.toUpperCase()}`).set('Cookie', qs).expect(200)).body).toMatchObject({ kind: 'CONTENT', intact: true, claim: { number: 1, contract: { number: 'HĐ-01' } } });
    await ctx.prisma.paymentClaim.update({ where: { id: first.id }, data: { requested: '1' } });
    expect((await http().get(`/payment-cumulative/verify?project=07&code=${code}`).set('Cookie', qs).expect(200)).body).toMatchObject({ kind: 'CONTENT', intact: false });
    expect((await http().get(`/payment-cumulative/verify?project=07&code=${'0'.repeat(64)}`).set('Cookie', qs).expect(200)).body).toMatchObject({ kind: null });
    await ctx.prisma.paymentClaim.update({ where: { id: first.id }, data: { requested: '285' } });
    expect(k.matrix.find((r: { key: string }) => r.key === 'requested')).toEqual({ key: 'requested', label: 'Số đề nghị (net)', previous: '470', current: '85', toDate: '555' });
    expect(k.reference).toMatchObject({ effective: '1000', advanced: '100', remaining: '345', overpaid: '0' });
    expect(k.periods.map((p: { toDate: string }) => p.toDate)).toEqual(['285', '470', '555']);
  });

  it('lists the bonds and the retention held (SCR-T5-15)', async () => {
    const { cookie: qs, user } = await signInAs('qs', ['HOME-PMO-04']);
    const c = await ctx.prisma.contract.create({ data: { projectCode: '07', number: 'HĐ-02', name: 'Thi công', contractor: 'Nhà thầu B', value: '1000', status: 'ACTIVE', search: 'hd-02 thi cong',
      bonds: { create: [{ kind: 'WARRANTY', number: 'BH-1', expiresOn: new Date('2099-01-01') }, { kind: 'PERFORMANCE', number: 'TH-1', expiresOn: new Date('2020-01-01') }] } } });
    await ctx.prisma.paymentClaim.create({ data: { contractId: c.id, number: 1, periodTo: new Date('2026-03-01'), status: 'APPROVED', completed: '500', previous: '0', current: '500', recovery: '0', retention: '25', requested: '475', createdById: user.id } });
    const bonds = (await http().get('/contract-retention/bonds?project=07&state=expired').set('Cookie', qs).expect(200)).body;
    expect(bonds).toMatchObject({ total: 1, items: [{ number: 'TH-1', state: 'expired', contract: { number: 'HĐ-02' } }] });
    // TH-1 secures work not yet accepted, so it is warned; seen from 2019 it was still valid.
    expect(bonds.alerts).toMatchObject([{ number: 'TH-1', state: 'expired' }]);
    expect(bonds.contracts).toMatchObject([{ id: c.id, number: 'HĐ-02' }]);
    const then = (await http().get('/contract-retention/bonds?project=07&asOf=2019-06-01').set('Cookie', qs).expect(200)).body;
    expect(then).toMatchObject({ asOf: '2019-06-01', cards: { valid: 2, expiredOwed: 0 }, alerts: [] });
    expect((await http().get(`/contract-retention/bonds?project=07&contract=${c.id}`).set('Cookie', qs).expect(200)).body.total).toBe(2);
    expect((await http().get('/contract-retention/bonds?project=07&contract=00000000-0000-4000-8000-000000000000').set('Cookie', qs).expect(200)).body.total).toBe(0);
    const r = (await http().get('/contract-retention?project=07').set('Cookie', qs).expect(200)).body;
    expect(r.items[0]).toMatchObject({ retained: '25', holding: '25', warranty: { number: 'BH-1' }, performance: null, warning: expect.any(String) });
  });

  it('raises the voucher checks and lets each seat do its part (SCR-T5-06)', async () => {
    const { cookie: qs } = await signInAs('qs', ['HOME-PMO-04']);
    const { cookie: legal } = await signInAs('phapche', ['HOME-ADM-02']);
    const c = await ctx.prisma.contract.create({ data: { projectCode: '07', number: 'HĐ-03', name: 'Tư vấn', kind: 'CONSULTING', contractor: 'Công ty C', value: '1000', status: 'ACTIVE', search: 'hd-03 tu van' } });
    // Today, not a fixed date: an old date makes the paper «late» and adds the LATE tab.
    const today = new Date().toLocaleDateString('sv-SE');
    await ctx.prisma.contractAdvance.create({ data: { contractId: c.id, number: 1, requestedOn: new Date(today), amount: '100' } });
    const page = (await http().get('/document-checks?project=07').set('Cookie', qs).expect(200)).body;
    expect(page.items.map((x: { step: string }) => x.step).sort()).toEqual(['ADVANCE', 'BEFORE_SIGNING']);
    expect(page.stats).toMatchObject({ checks: 2, activeContracts: 1, blockedContracts: 1 });
    const adv = page.items.find((x: { step: string }) => x.step === 'ADVANCE');
    let d = (await http().get(`/document-checks/${adv.id}`).set('Cookie', qs).expect(200)).body;
    expect(d.lines.map((x: { voucherCode: string; result: string }) => [x.voucherCode, x.result])).toEqual([['CT-HD', 'MISSING'], ['CT-DNTU', 'MISSING'], ['CT-BLTU', 'AWAITING_CONFIRMATION']]);
    const [hd, dntu, bltu] = d.lines;
    await http().post(`/document-checks/lines/${hd.id}/attach`).set('Cookie', qs).send({}).expect(400);
    await http().post(`/document-checks/lines/${hd.id}/attach`).set('Cookie', qs).send({ documentRef: 'HĐ-03', documentOn: today }).expect(201);
    await http().post(`/document-checks/lines/${dntu.id}/attach`).set('Cookie', qs).send({ documentRef: 'CV 12/ĐNTU' }).expect(201);
    await http().post(`/document-checks/lines/${bltu.id}/confirm`).set('Cookie', qs).send({ applies: false, reason: 'Không có điều khoản' }).expect(403);
    await http().post(`/document-checks/lines/${hd.id}/original`).set('Cookie', qs).send({ result: 'MATCH' }).expect(403);
    d = (await http().post(`/document-checks/lines/${bltu.id}/confirm`).set('Cookie', legal).send({ applies: false, reason: 'Không có điều khoản' }).expect(201)).body;
    expect(d).toMatchObject({ result: 'MET', handling: 'NONE', tabs: ['AWAITING_ORIGINAL', 'MET'] });
    d = (await http().post(`/document-checks/lines/${hd.id}/original`).set('Cookie', legal).send({ result: 'MISMATCH', note: 'Thiếu dấu' }).expect(201)).body;
    expect(d).toMatchObject({ result: 'COPY_FAILED', handling: 'BLOCK' });
    const byContract = (await http().get('/document-checks/by-contract?project=07').set('Cookie', qs).expect(200)).body;
    expect(byContract.items[0].steps).toMatchObject({ BEFORE_SIGNING: { handling: 'WARN' }, ADVANCE: { handling: 'BLOCK' }, PAYMENT: null });
    const other = await ctx.prisma.contract.create({ data: { projectCode: '07', number: 'HĐ-04', name: 'Khác', kind: 'CONSULTING', contractor: 'Công ty D', value: '10', status: 'DRAFT' } });
    const all = (await http().get('/document-checks?project=07').set('Cookie', qs).expect(200)).body;
    expect(all.contracts.map((x: { number: string }) => x.number)).toEqual(['HĐ-03', 'HĐ-04']);
    expect(all.items.find((x: { contract: { id: string } }) => x.contract.id === c.id)).toMatchObject({ stage: { code: 'IN_PROGRESS' }, settlement: null });
    expect((await http().get(`/document-checks?project=07&contract=${other.id}`).set('Cookie', qs).expect(200)).body.items.map((x: { step: string }) => x.step)).toEqual(['BEFORE_SIGNING']);
    const missing = (await http().get(`/document-checks?project=07&contract=${c.id}&incomplete=true`).set('Cookie', qs).expect(200)).body.items;
    expect(missing.every((x: { unmetCount: number }) => x.unmetCount > 0)).toBe(true);
    expect(missing.length).toBeGreaterThan(0);
  });

  it('measures how complete the contract data is (SCR-T3-11)', async () => {
    const { cookie: qs } = await signInAs('qs', ['HOME-PMO-04']);
    await ctx.prisma.contract.createMany({ data: [
      { projectCode: '07', number: 'HĐ-Q1', name: 'Tư vấn', kind: 'CONSULTING', contractor: 'Công ty Q', value: '100', status: 'ACTIVE', costCode: 'CP5.03', signedOn: new Date('2026-01-01') },
      { projectCode: '07', number: 'HĐ-Q2', name: 'Tư vấn 2', kind: 'CONSULTING', contractor: 'Công ty Q', value: '100', status: 'ACTIVE', sourceKey: 'k-1', flags: ['HISTORY'] },
    ] });
    const r = (await http().get('/contract-quality?project=07').set('Cookie', qs).expect(200)).body;
    expect(r.indicators.find((i: { code: string }) => i.code === 'HAS_COST_CODE')).toMatchObject({ numerator: 1, denominator: 2, percent: 50 });
    expect(r.indicators.find((i: { code: string }) => i.code === 'HISTORY_FLAGS')).toMatchObject({ numerator: 1, denominator: 1, lowerIsBetter: true });
    expect(r.failing.filter((f: { missing: string }) => f.missing === 'Chưa có ngày ký')).toHaveLength(1);
    expect(r.history).toMatchObject([{ record: { label: 'HĐ-Q2' }, flags: ['Lịch sử'], batch: 'Nạp từ app quản lý dự án của Khối' }]);
  });

  it('keeps compensation plans and payments at summary level (SCR-T3-07)', async () => {
    const { cookie: qs } = await signInAs('qs', ['HOME-PMO-04']);
    await ctx.prisma.costCode.createMany({ data: [{ code: 'CP1', name: 'Bồi thường', level: 1 }, { code: 'CP1.01', name: 'Bồi thường về đất', level: 2, parentCode: 'CP1' }, { code: 'CP1.10', name: 'Chi vượt phương án', level: 2, parentCode: 'CP1' }] });
    const base = { projectCode: '07', code: 'PABT-01', decisionRef: '1586/QĐ-UBND', decidedOn: '2026-07-29', households: 207, lines: [{ costCode: 'CP1.01', description: 'Tiền bồi thường về đất', amount: '1000' }] };
    await http().post('/compensation/plans').set('Cookie', qs).send({ ...base, note: 'Hộ ông A, CCCD 001203004005' }).expect(422);
    await http().post('/compensation/plans').set('Cookie', qs).send({ ...base, lines: [{ costCode: 'CP5.03', description: 'x', amount: '1' }] }).expect(400);
    const plan = (await http().post('/compensation/plans').set('Cookie', qs).send(base).expect(201)).body;
    expect(plan.status).toBe('APPROVED');
    const pay = (await http().post('/compensation/payments').set('Cookie', qs).send({ projectCode: '07', planId: plan.id, kind: 'WITHIN_PLAN', requestedOn: '2026-08-01', parcels: 10, lines: [{ costCode: 'CP1.01', amount: '600' }, { costCode: 'CP1.10', amount: '50' }] }).expect(201)).body;
    expect(pay).toMatchObject({ number: 1, kind: 'OVER_PLAN', total: '650', over: '50' });
    const sent = (await http().post(`/compensation/payments/${pay.id}/submit`).set('Cookie', qs).expect(201)).body;
    expect(sent.rule).toBe('COMPENSATION_OVER_PLAN');
    await http().delete(`/compensation/payments/${pay.id}`).set('Cookie', qs).expect(409);
    await ctx.prisma.compensationPayment.update({ where: { id: pay.id }, data: { status: 'APPROVED' } });
    const sum = (await http().get('/compensation/summary?project=07').set('Cookie', qs).expect(200)).body;
    expect(sum.cards).toMatchObject({ approved: '1000', paid: '650', diffWhole: '350' });
    expect(sum.rows.find((r: { code: string }) => r.code === 'CP1.10')).toMatchObject({ paid: '50', flags: ['Chi vượt phương án'] });
    expect(sum.plans).toMatchObject([{ id: plan.id, effective: true }]);
    expect(sum.organizing).toMatchObject({ approved: '0', committed: '0', contracts: [] });
    await ctx.prisma.costCode.create({ data: { code: 'CP1.08', name: 'Tổ chức thực hiện', level: 2, parentCode: 'CP1' } });
    await ctx.prisma.contract.create({ data: { projectCode: '07', number: 'DV-01', name: 'Dịch vụ tổ chức BTHT', kind: 'CONSULTING', contractor: 'Trung tâm F', value: '30', status: 'ACTIVE', costCode: 'CP1.08' } });
    expect((await http().get(`/compensation/summary?project=07&plan=${plan.id}`).set('Cookie', qs).expect(200)).body).toMatchObject({ plan: { id: plan.id }, cards: { paid: '650' }, organizing: { committed: '30', diff: '-30', contracts: [{ number: 'DV-01' }] } });
    await http().delete(`/compensation/plans/${plan.id}`).set('Cookie', qs).expect(409);
  });
});
