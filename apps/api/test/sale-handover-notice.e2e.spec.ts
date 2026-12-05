import { addDays } from '../src/schedule/plan';
import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();

/** The rule comes with migration 20270130100000; the harness reseeds rules from scripts/seed.ts, which does not list it yet. */
const handoverNoticeRule = () =>
  ctx.prisma.approvalRule.upsert({ where: { code: 'SALE_HANDOVER_NOTICE' }, update: {}, create: { code: 'SALE_HANDOVER_NOTICE', name: 'Thông báo bàn giao căn hộ, bàn giao Giấy chứng nhận', tiers: { create: [{ sortOrder: 0, steps: ['HOME-SAL-01'] }] } } });

// dac-ta KD fix 11 (FR-KD-50/55, BR-KD-90/91/92/100, AC-KD-24): notices with units, approved, moving the event installment's due date.
describe('sales: handover and GCN notices move the event installment', () => {
  async function seed() {
    const head = await signInAs('tpkd', ['HOME-SAL-01']);
    const care = await signInAs('nvcs', ['HOME-SAL-02']);
    await ctx.prisma.project.create({ data: { code: '08', name: 'Đại Hưng Phát', search: 'dai hung phat' } });
    await handoverNoticeRule();
    const customer = await ctx.prisma.saleCustomer.create({ data: { code: 'KH-0001', name: 'Nguyễn Văn An', phone: '0901234567' } });
    const contract = async (code: string, rows: string[]) => {
      const unit = await ctx.prisma.saleUnit.create({ data: { projectCode: '08', block: 'A', code, kind: 'Căn hộ', status: 'CONTRACTED' } });
      return ctx.prisma.saleContract.create({
        data: { code: `HD-${code}`, projectCode: '08', unitId: unit.id, customerId: customer.id, salesUserId: head.user.id, createdById: head.user.id, price: 1, total: 1, status: 'SIGNED', installments: { create: rows.map((title, i) => ({ no: i + 1, title, amount: 100, dueOn: new Date('2027-06-30') })) } },
        include: { installments: { orderBy: { no: 'asc' } } },
      });
    };
    const k1 = await contract('A-01', ['Ký hợp đồng', 'Thanh toán khi bàn giao, chậm nhất 15 ngày kể từ ngày bàn giao', 'Phí bảo trì khi bàn giao', 'Khi nhận Giấy chứng nhận']);
    const k2 = await contract('A-02', ['Ký hợp đồng', 'Đợt cuối khi nhận nhà']);
    const free = await ctx.prisma.saleUnit.create({ data: { projectCode: '08', block: 'A', code: 'A-03', kind: 'Căn hộ', status: 'AVAILABLE' } });
    const due = async (id: string) => (await ctx.prisma.saleInstallment.findUniqueOrThrow({ where: { id } })).dueOn.toISOString().slice(0, 10);
    const waiting = async () => (await http().get('/approvals').set('Cookie', head.cookie).expect(200)).body.items as { id: string; ruleCode: string }[];
    return { head, care, k1, k2, free, due, waiting };
  }

  it('issues a handover notice on approval, dates each unit from its own days, and cancelling puts back what nobody changed', async () => {
    const { head, care, k1, k2, free, due, waiting } = await seed();
    const draft = { projectCode: '08', block: 'A', docNo: '05/TB-BG', fromOn: '2027-01-10', toOn: '2027-01-31', payDays: 10 };
    expect((await http().post('/sale/handover-notices').set('Cookie', care.cookie).send(draft).expect(400)).body.message).toContain('ít nhất 1 căn');
    const n = (await http().post('/sale/handover-notices').set('Cookie', care.cookie).send({ ...draft, unitIds: [k1.unitId, k2.unitId, free.id] }).expect(201)).body;
    await http().post(`/sale/handover-notices/${n.id}/cancel`).set('Cookie', care.cookie).send({ reason: 'Chưa phát hành' }).expect(409);
    expect((await http().post(`/sale/handover-notices/${n.id}/submit`).set('Cookie', care.cookie).expect(201)).body.status).toBe('PENDING');
    // The preview before approval: A-01 by its own 15 days, A-02 by the notice's 10; the maintenance row stays out.
    const preview = (await http().get(`/sale/handover-notices/${n.id}`).set('Cookie', head.cookie).expect(200)).body;
    expect(preview.canDecide).toBe(true);
    expect(preview.rows.map((r: { unit: string; items: { days: number; dueNew: string }[] }) => [r.unit, r.items.map((i) => [i.days, i.dueNew])])).toEqual([['A-01', [[15, '2027-01-25']]], ['A-02', [[10, '2027-01-20']]], ['A-03', []]]);
    // BR-KD-92: one live notice per unit.
    await http().post('/sale/handover-notices').set('Cookie', care.cookie).send({ ...draft, unitIds: [k1.unitId] }).expect(409);

    const [asked] = (await waiting()).filter((r) => r.ruleCode === 'SALE_HANDOVER_NOTICE');
    await http().post(`/approvals/${asked!.id}/approve`).set('Cookie', head.cookie).send({}).expect(200);
    expect([await due(k1.installments[1]!.id), await due(k1.installments[2]!.id), await due(k1.installments[3]!.id), await due(k2.installments[1]!.id)]).toEqual(['2027-01-25', '2027-06-30', '2027-06-30', '2027-01-20']);
    const list = (await http().get('/sale/handover-notices?project=08').set('Cookie', care.cookie).expect(200)).body;
    expect(list.items[0]).toMatchObject({ status: 'ISSUED', units: 3, contracts: 2 });
    expect((await ctx.prisma.saleHandover.findUniqueOrThrow({ where: { contractId: k1.id } })).noticeOn).not.toBeNull();

    // AC-KD-24: cancel restores A-01; A-02's date was changed by hand since, so it stays; A-02 was booked, so it keeps the notice date.
    await ctx.prisma.saleInstallment.update({ where: { id: k2.installments[1]!.id }, data: { dueOn: new Date('2027-02-01') } });
    await ctx.prisma.saleHandover.update({ where: { contractId: k2.id }, data: { plannedOn: new Date('2027-01-15') } });
    const cancelled = (await http().post(`/sale/handover-notices/${n.id}/cancel`).set('Cookie', care.cookie).send({ reason: 'Lùi lịch bàn giao' }).expect(201)).body;
    expect([cancelled.restored, cancelled.undone]).toEqual([1, 1]);
    expect([await due(k1.installments[1]!.id), await due(k2.installments[1]!.id)]).toEqual(['2027-06-30', '2027-02-01']);
    expect((await ctx.prisma.saleHandover.findUniqueOrThrow({ where: { contractId: k1.id } })).noticeOn).toBeNull();
  });

  it('dates the GCN installment from a certificate notice without moving the handover steps, and a rejection sends it back', async () => {
    const { head, care, k1, due } = await seed();
    const n = (await http().post('/sale/handover-notices').set('Cookie', care.cookie).send({ projectCode: '08', kind: 'GCN', block: 'A', fromOn: '2027-03-01', toOn: '2027-03-31', unitIds: [k1.unitId], payFrom: 'HANDOVER', payDays: 30 }).expect(201)).body;
    expect(n.code).toMatch(/^TBGCN-/);
    await http().post(`/sale/handover-notices/${n.id}/submit`).set('Cookie', care.cookie).expect(201);
    await http().post(`/sale/handover-notices/${n.id}/decide`).set('Cookie', head.cookie).send({ decision: 'REJECT' }).expect(400);
    expect((await http().post(`/sale/handover-notices/${n.id}/decide`).set('Cookie', head.cookie).send({ decision: 'REJECT', note: 'Sai ngày' }).expect(201)).body.status).toBe('REJECTED');
    await http().post(`/sale/handover-notices/${n.id}/submit`).set('Cookie', care.cookie).expect(201);
    await http().post(`/sale/handover-notices/${n.id}/decide`).set('Cookie', head.cookie).send({ decision: 'APPROVE' }).expect(201);
    expect([await due(k1.installments[3]!.id), await due(k1.installments[1]!.id)]).toEqual([addDays('2027-03-01', 30), '2027-06-30']);
    expect(await ctx.prisma.saleHandover.count({ where: { contractId: k1.id } })).toBe(0);
  });
});
