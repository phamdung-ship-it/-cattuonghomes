import { DeadlineReminders } from '../src/notifications/deadlines';
import { vnDay } from '../src/positions/positions';
import { addDays } from '../src/schedule/plan';
import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();

describe('admin purchasing (QT-HC-02, QC-13)', () => {
  it('takes a request through the head, CTG-PROCURE, receipt by the requester, the spend request and the supplier score', async () => {
    const today = vnDay(new Date());
    const { cookie: kt } = await signInAs('ketoan', ['HOME-FIN-02']);
    const { cookie: tp } = await signInAs('ktt', ['HOME-FIN-01']);
    const { cookie: hc } = await signInAs('hcns', ['HOME-ADM-03']);
    const line = await ctx.prisma.budgetLine.create({ data: { scope: 'OPERATING', fiscalYear: 2026, departmentCode: 'FIN', category: 'Văn phòng', name: 'Văn phòng phẩm', amount: 100_000_000, approvedAt: new Date() } });

    // Step 1: anyone in a seat asks; the head of the seat (FIN-01 for FIN-02) approves.
    const ask = { budgetLineId: line.id, reason: 'Mua máy in cho phòng kế toán', neededBy: addDays(today, 10), lines: [{ item: 'Máy in laser A4', unit: 'cái', qty: 2, price: 30_000_000 }] };
    const { id, code } = (await http().post('/purchases').set('Cookie', kt).send(ask).expect(201)).body;
    expect(code).toMatch(/^MSHC-\d{4}-001$/);
    await http().post(`/purchases/${id}/submit`).set('Cookie', kt).expect(200);
    const req = await ctx.prisma.approvalRequest.findFirstOrThrow({ where: { ruleCode: 'PURCHASE' }, include: { steps: true } });
    expect(req.steps.map((s) => s.positionCode)).toEqual(['HOME-FIN-01']);
    expect((await http().get(`/purchases/${id}`).set('Cookie', tp).expect(200)).body.amount).toBe(60_000_000);
    await http().post(`/approvals/${req.id}/approve`).set('Cookie', tp).send({}).expect(200);

    // Step 2: the office sends it to CTG-PROCURE; not ordered within 10 days (over 50 million), it is chased.
    await http().post('/purchases/send').set('Cookie', kt).send({ ids: [id], procureRef: 'DXM-2026-0141' }).expect(403);
    await http().post('/purchases/send').set('Cookie', hc).send({ ids: [id], procureRef: 'DXM-2026-0141' }).expect(200);
    const due = await ctx.app.get(DeadlineReminders).deadlines(addDays(today, 10));
    expect(due.find((d) => d.key === `purchase-order:${id}`)).toMatchObject({ seat: 'HOME-ADM-03', due: addDays(today, 10) });

    // Steps 3–4: above 50 million it needs three quotes.
    const order = { orderNo: 'PO-2026-0088', supplier: 'Công ty TNHH Thiết bị Văn phòng An Phát', supplierTaxCode: '0101234567', amount: 58_000_000, quotes: 1, orderedOn: today };
    await http().post(`/purchases/${id}/order`).set('Cookie', hc).send(order).expect(400);
    await http().post(`/purchases/${id}/order`).set('Cookie', hc).send({ ...order, quotes: 3 }).expect(200);

    // Step 4: only the requester receives; a problem keeps it open.
    await http().post(`/purchases/${id}/receive`).set('Cookie', hc).send({ receivedOn: today, ok: true }).expect(403);
    await http().post(`/purchases/${id}/receive`).set('Cookie', kt).send({ receivedOn: today, ok: false }).expect(400);
    await http().post(`/purchases/${id}/receive`).set('Cookie', kt).send({ receivedOn: today, ok: false, note: 'Thiếu 1 hộp mực' }).expect(200);
    expect((await ctx.prisma.purchase.findUniqueOrThrow({ where: { id } })).state).toBe('ORDERED');
    await http().post(`/purchases/${id}/receive`).set('Cookie', kt).send({ receivedOn: today, ok: true, note: 'Đã bổ sung mực' }).expect(200);

    // Step 5: the FI-02 spend request is drafted from the order, on the same budget line.
    const bill = (await http().post(`/purchases/${id}/bill`).set('Cookie', hc).expect(200)).body;
    expect(await ctx.prisma.spendRequest.findUniqueOrThrow({ where: { id: bill.spendId } })).toMatchObject({ kind: 'EXPENSE', status: 'DRAFT', budgetLineId: line.id, payee: order.supplier });
    await http().post(`/purchases/${id}/bill`).set('Cookie', hc).expect(409);

    // QC-13 Điều 5: scored below the bar, the supplier is left out for 12 months.
    expect((await http().post(`/purchases/${id}/rate`).set('Cookie', hc).send({ quality: 2, delivery: 2, price: 3 }).expect(200)).body.belowBar).toBe(true);
    const again = (await http().post('/purchases').set('Cookie', kt).send({ ...ask, lines: [{ item: 'Giấy A4', unit: 'ram', qty: 10, price: 80_000 }] }).expect(201)).body.id;
    await http().post(`/purchases/${again}/submit`).set('Cookie', kt).expect(200);
    const second = await ctx.prisma.approvalRequest.findFirstOrThrow({ where: { ruleCode: 'PURCHASE', status: 'PENDING' } });
    expect(second.title).toContain('cộng dồn 30 ngày');
    await http().post(`/approvals/${second.id}/approve`).set('Cookie', tp).send({}).expect(200);
    await http().post('/purchases/send').set('Cookie', hc).send({ ids: [again], procureRef: 'DXM-2026-0150' }).expect(200);
    await http().post(`/purchases/${again}/order`).set('Cookie', hc).send({ ...order, amount: 800_000, quotes: 1 }).expect(409);
    expect((await http().get('/purchases/suppliers').set('Cookie', hc).expect(200)).body[0]).toMatchObject({ taxCode: '0101234567', bannedUntil: addDays(today, 365) });
  });
});
