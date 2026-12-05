import { vnDay } from '../src/positions/positions';
import { addDays } from '../src/schedule/plan';
import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();
const today = vnDay(new Date());

// dac-ta KD fix 13 (FR-KD-43, BR-KD-79, AC-KD-20/21): Khối HĐMB interest at %/year after 90 free days, «Chưa đủ thông tin tính lãi» without a rate.
describe('sales: Khối late interest', () => {
  async function seed() {
    const head = await signInAs('tpkd', ['HOME-SAL-01']);
    await ctx.prisma.project.create({ data: { code: '08', name: 'Đại Hưng Phát', search: 'dai hung phat' } });
    const customer = await ctx.prisma.saleCustomer.create({ data: { code: 'KH-0001', name: 'Nguyễn Văn An', phone: '0901234567' } });
    const contract = async (code: string, terms: object) => {
      const unit = await ctx.prisma.saleUnit.create({ data: { projectCode: '08', block: 'A', code, kind: 'Căn hộ', status: 'CONTRACTED' } });
      const k = await ctx.prisma.saleContract.create({
        data: {
          code: `HD-${code}`, projectCode: '08', unitId: unit.id, customerId: customer.id, salesUserId: head.user.id, createdById: head.user.id, price: 1, total: 1, status: 'SIGNED', signedOn: new Date(addDays(today, -200)), terms,
          installments: { create: [{ no: 1, title: 'Đợt 2', amount: 400_000_000, paidAmount: 400_000_000, paidOn: new Date(today), dueOn: new Date(addDays(today, -121)) }, { no: 2, title: 'Phí bảo trì', amount: 8_000_000, dueOn: new Date(addDays(today, -121)) }] },
        },
        include: { installments: { orderBy: { no: 'asc' } } },
      });
      await ctx.prisma.saleReceipt.create({ data: { code: `PT-${code}`, contractId: k.id, installmentId: k.installments[0]!.id, amount: 400_000_000, paidOn: new Date(today), createdById: head.user.id } });
      return k;
    };
    return { head, rated: await contract('A-01', { lateInterestPct: 12 }), bare: await contract('A-02', {}) };
  }

  it('charges 12 %/year for the 31 days past the free 90 and says when the rate is missing', async () => {
    const { head, rated, bare } = await seed();
    const rows = (await http().get('/sale/schedule?state=all&project=08').set('Cookie', head.cookie).expect(200)).body.items as { id: string; fine: string; interestNote: string }[];
    const row = (id: string) => rows.find((r) => r.id === id)!;
    // AC-KD-20: 400 000 000 × 31 × 12 / 100 / 365; the maintenance row carries none.
    expect([row(rated.installments[0]!.id).fine, row(rated.installments[1]!.id).fine]).toEqual(['4076712', '0']);
    expect((await http().get(`/sale/contracts/${rated.id}/late-interest`).set('Cookie', head.cookie).expect(200)).body).toEqual({ rate: 12, lateDays: 121, freeMax: 90, freeUsed: 90, freeLeft: 0, paidDays: 31, total: '4076712', label: '' });
    // AC-KD-21: no rate on the contract → not zero, but «Chưa đủ thông tin tính lãi».
    expect([row(bare.installments[0]!.id), row(bare.installments[1]!.id).interestNote]).toEqual([expect.objectContaining({ fine: '0', interestNote: 'Chưa đủ thông tin tính lãi' }), 'Phí bảo trì không tính lãi']);
    expect((await http().get(`/sale/contracts/${bare.id}/late-interest`).set('Cookie', head.cookie).expect(200)).body).toMatchObject({ total: null, label: 'Chưa đủ thông tin tính lãi', lateDays: 121 });
  });
});
