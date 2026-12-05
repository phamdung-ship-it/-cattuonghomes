import { vnDay } from '../src/positions/positions';
import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();
const today = vnDay(new Date());

// dac-ta KD BR-KD-33/34, AC-KD-10: the sign-up form finds the buyer by code, CCCD or phone, or files a new customer.
describe('sales: booking finds or files the buyer', () => {
  async function seed() {
    const head = await signInAs('tpkd', ['HOME-SAL-01']);
    const staff = await signInAs('nvkd', ['HOME-SAL-02']);
    await ctx.prisma.project.create({ data: { code: '08', name: 'Đại Hưng Phát', search: 'dai hung phat' } });
    const units = await Promise.all(['A-01', 'A-02', 'A-03', 'A-04', 'A-05'].map((code) => ctx.prisma.saleUnit.create({ data: { projectCode: '08', block: 'A', code, kind: 'Căn hộ', status: 'AVAILABLE' } })));
    const list = await ctx.prisma.salePriceList.create({ data: { projectCode: '08', code: 'BG-08-1', name: 'Đợt 1', version: 1, status: 'ACTIVE', createdById: head.user.id, items: { create: units.map((u) => ({ unitId: u.id, price: 1_000_000_000 })) } } });
    const plan = await ctx.prisma.salePolicy.create({ data: { priceListId: list.id, kind: 'PAYMENT_PLAN', name: 'Chuẩn', plan: [{ title: 'Ký HĐ', percent: 100, days: 0 }] } });
    await ctx.prisma.saleNotice.create({ data: { code: 'TB-2026-0001', projectCode: '08', title: 'Mở bán đợt 1', openOn: new Date(today), unitIds: units.map((u) => u.id), launchedIds: units.map((u) => u.id), status: 'ISSUED', createdById: head.user.id } });
    const book = (unit: { id: string }, extra: object) => http().post('/sale/bookings').set('Cookie', staff.cookie).send({ unitId: unit.id, planId: plan.id, ...extra });
    return { head, staff, units, book };
  }

  it('files a new customer, then finds the same buyer by CCCD, by phone and by code, writing new details back', async () => {
    const { units, book } = await seed();
    await book(units[0]!, {}).expect(400);
    const first = (await book(units[0]!, { buyer: { name: 'Nguyễn Văn An', phone: '0901 234 567', idNo: '001090012345', address: 'Hà Nội' } }).expect(201)).body;
    const filed = await ctx.prisma.saleCustomer.findUniqueOrThrow({ where: { id: first.customerId } });
    expect([filed.code, filed.phone, filed.idNo, filed.note]).toEqual([`KH-${today.slice(0, 4)}-0001`, '0901234567', '001090012345', 'Tự tạo từ phiếu đăng ký căn hộ']);

    // Same CCCD, new phone and address: the same customer, with the card updated.
    const second = (await book(units[1]!, { buyer: { name: 'Nguyễn Văn An', phone: '0987654321', idNo: '001090012345', address: 'Hải Phòng' } }).expect(201)).body;
    expect(second.customerId).toBe(filed.id);
    expect(await ctx.prisma.saleCustomer.findUniqueOrThrow({ where: { id: filed.id } })).toMatchObject({ phone: '0987654321', address: 'Hải Phòng' });
    const third = (await book(units[2]!, { buyer: { name: 'Nguyễn Văn An', phone: '+84 987 654 321' } }).expect(201)).body;
    expect(third.customerId).toBe(filed.id);
    const fourth = (await book(units[3]!, { buyer: { code: filed.code.toLowerCase(), name: 'Nguyễn Văn An', phone: '0911111111' } }).expect(201)).body;
    expect(fourth.customerId).toBe(filed.id);
    expect(await ctx.prisma.saleCustomer.count()).toBe(1);
  });

  it('asks for the partner on a sàn / CTV sale unless the customer card names one', async () => {
    const { units, book } = await seed();
    const agent = await ctx.prisma.saleAgent.create({ data: { code: 'DL-01', name: 'Sàn Đất Xanh' } });
    const buyer = { name: 'Trần Thị Bình', phone: '0912345678' };
    expect((await book(units[0]!, { buyer, sellerSource: 'CTV' }).expect(400)).body.message).toContain('cần chọn đối tác');
    const picked = (await book(units[0]!, { buyer, sellerSource: 'AGENCY', agentId: agent.id }).expect(201)).body;
    expect([picked.sellerSource, picked.agentId]).toEqual(['AGENCY', agent.id]);
    // The new customer kept the sàn, so a later sàn booking without a pick takes it from the card.
    expect((await ctx.prisma.saleCustomer.findUniqueOrThrow({ where: { id: picked.customerId } })).agentId).toBe(agent.id);
    const fromCard = (await book(units[1]!, { customerId: picked.customerId, sellerSource: 'AGENCY' }).expect(201)).body;
    expect(fromCard.agentId).toBe(agent.id);
  });
});
