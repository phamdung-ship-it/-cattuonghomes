import { vnDay } from '../src/positions/positions';
import { addDays } from '../src/schedule/plan';
import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();
const today = vnDay(new Date());

// dac-ta KD fix 6: «thông báo đang áp dụng» decides what can be booked, priced and put on another round.
describe('sales: the sale notice in force', () => {
  async function seed() {
    const head = await signInAs('tpkd', ['HOME-SAL-01']);
    const staff = await signInAs('nvkd', ['HOME-SAL-02']);
    await ctx.prisma.project.create({ data: { code: '08', name: 'Đại Hưng Phát', search: 'dai hung phat' } });
    const units = await Promise.all(['A-01', 'A-02', 'A-03'].map((code) => ctx.prisma.saleUnit.create({ data: { projectCode: '08', block: 'A', code, kind: 'Căn hộ', status: 'AVAILABLE' } })));
    const list = await ctx.prisma.salePriceList.create({ data: { projectCode: '08', code: 'BG-08-1', name: 'Đợt 1', version: 1, status: 'ACTIVE', createdById: head.user.id, items: { create: units.map((u) => ({ unitId: u.id, price: 1_000_000_000 })) } } });
    const plan = await ctx.prisma.salePolicy.create({ data: { priceListId: list.id, kind: 'PAYMENT_PLAN', name: 'Chuẩn', plan: [{ title: 'Ký HĐ', percent: 100, days: 0 }] } });
    const notice = (code: string, unitIds: string[], closeOn: string | null, decidedAt = new Date()) =>
      ctx.prisma.saleNotice.create({ data: { code, projectCode: '08', title: code, openOn: new Date(addDays(today, -30)), closeOn: closeOn ? new Date(closeOn) : null, unitIds, status: 'ISSUED', decidedAt, createdById: head.user.id } });
    const book = (unitId: string) => http().post('/sale/bookings').set('Cookie', staff.cookie).send({ unitId, planId: plan.id, buyer: { name: 'Nguyễn Văn An', phone: '0901234567' } });
    return { head, staff, units, notice, book };
  }

  it('books only units of a notice still taking papers, and files the booking under the latest one', async () => {
    const { units: [a, b, c], notice, book } = await seed();
    await notice('TB-OLD', [b!.id], addDays(today, -1));
    expect((await book(b!.id).expect(409)).body.message).toContain('chưa thuộc thông báo mở bán đang áp dụng');
    await book(c!.id).expect(409);
    // The end date counts to the end of its day.
    await notice('TB-1', [a!.id], today, new Date(Date.now() - 60_000));
    const second = await notice('TB-2', [a!.id], null);
    const held = (await book(a!.id).expect(201)).body;
    expect(held.noticeId).toBe(second.id);
  });

  it('locks a unit only while the other round is pending or in force, never offers a sold unit, and logs the unit in and out', async () => {
    const { head, staff, units: [a, b, c], notice } = await seed();
    await notice('TB-OLD', [a!.id, b!.id], addDays(today, -1));
    const draft = { projectCode: '08', deal: 'SALE', title: 'Mở bán đợt 2', unitIds: [a!.id] };
    const next = (await http().post('/sale/notices').set('Cookie', staff.cookie).send(draft).expect(201)).body;
    await notice('TB-LIVE', [c!.id], addDays(today, 5));
    await http().post('/sale/notices').set('Cookie', staff.cookie).send({ ...draft, unitIds: [c!.id] }).expect(409);
    await ctx.prisma.saleUnit.update({ where: { id: b!.id }, data: { status: 'CONTRACTED' } });
    expect((await http().post('/sale/notices').set('Cookie', staff.cookie).send({ ...draft, unitIds: [b!.id] }).expect(409)).body.message).toContain('đã ký hợp đồng');

    const list = (await http().get('/sale/notices?project=08').set('Cookie', staff.cookie).expect(200)).body.items as { code: string; live: boolean }[];
    expect(Object.fromEntries(list.map((n) => [n.code, n.live]))).toMatchObject({ 'TB-OLD': false, 'TB-LIVE': true, [next.code]: false });

    // Issued, only the note, end date and place change, and only by its author or a manager.
    const live = await ctx.prisma.saleNotice.findFirstOrThrow({ where: { code: 'TB-LIVE' } });
    await http().put(`/sale/notices/${live.id}`).set('Cookie', staff.cookie).send({ ...draft, title: 'Đổi tên', unitIds: [c!.id], note: 'x' }).expect(403);
    const edited = (await http().put(`/sale/notices/${live.id}`).set('Cookie', head.cookie).send({ ...draft, title: 'Đổi tên', unitIds: [a!.id], closeOn: addDays(today, 9), note: 'Gia hạn nhận hồ sơ' }).expect(200)).body;
    expect([edited.title, edited.unitIds, edited.closeOn, edited.note]).toEqual(['TB-LIVE', [c!.id], addDays(today, 9), 'Gia hạn nhận hồ sơ']);
    // The last unit of a notice is not withdrawn: the notice is cancelled instead.
    expect((await http().post(`/sale/notices/${live.id}/withdraw`).set('Cookie', head.cookie).send({ unitId: c!.id, reason: 'Giữ lại' }).expect(409)).body.message).toContain('căn cuối cùng');

    await http().post(`/sale/notices/${next.id}/submit`).set('Cookie', staff.cookie).expect(200);
    await http().post(`/sale/notices/${next.id}/decide`).set('Cookie', head.cookie).send({ decision: 'APPROVE' }).expect(200);
    const events = (await http().get(`/sale/units/${a!.id}/history`).set('Cookie', staff.cookie).expect(200)).body.events as { kind: string; title: string }[];
    expect(events.filter((e) => e.kind === 'NOTICE').map((e) => e.title)).toEqual(expect.arrayContaining([`Đưa vào thông báo mở bán ${next.code}`, 'Đưa vào thông báo mở bán TB-OLD', `thông báo mở bán TB-OLD được thay thế`]));
  });

  it('refuses a Khối sale policy until the project has a notice in force', async () => {
    const { head, units: [a], notice } = await seed();
    const list = (await http().post('/sale/price-lists').set('Cookie', head.cookie).send({ projectCode: '08', name: 'Đợt 2' }).expect(201)).body;
    expect((await http().post(`/sale/price-lists/${list.id}/submit`).set('Cookie', head.cookie).expect(409)).body.message).toContain('thông báo mở bán đang áp dụng');
    await notice('TB-1', [a!.id], null);
    await http().post(`/sale/price-lists/${list.id}/submit`).set('Cookie', head.cookie).expect(201);
  });

  it('prices a Khối booking at their own rounded figures, with the maintenance fee, the policy finishing value and its scoped plan', async () => {
    const { head, staff, units: [a, b], notice } = await seed();
    await ctx.prisma.project.update({ where: { code: '08' }, data: { active: false } });
    const list = await ctx.prisma.salePriceList.findFirstOrThrow({ where: { projectCode: '08' } });
    await ctx.prisma.salePriceItem.update({ where: { priceListId_unitId: { priceListId: list.id, unitId: a!.id } }, data: { price: 1_019_378_625, vatRate: 5, total: 1_070_348_000, maintFee: 20_388_000, finishValue: 350_000_000 } });
    const own = await ctx.prisma.salePolicy.create({ data: { priceListId: list.id, kind: 'PAYMENT_PLAN', name: 'CSBH01 v1', unitIds: [a!.id], plan: [{ title: 'Ký', percent: 30, days: 0 }, { title: 'Bàn giao', percent: 70, days: 30 }, { title: 'Phí bảo trì', percent: 0, days: null, maint: true }] } });
    const other = await ctx.prisma.salePolicy.create({ data: { priceListId: list.id, kind: 'PAYMENT_PLAN', name: 'Chỉ căn A-02', unitIds: [b!.id], plan: [{ title: 'Ký', percent: 100, days: 0 }] } });
    await notice('TB-1', [a!.id, b!.id], null);
    // An inactive project with a price list in force is still on the sales screens.
    expect(((await http().get('/sale/projects').set('Cookie', staff.cookie).expect(200)).body as { value: string }[]).map((p) => p.value)).toContain('08');
    await http().post('/sale/bookings/quote').set('Cookie', staff.cookie).send({ unitId: a!.id, planId: other.id }).expect(400);
    const quote = (await http().post('/sale/bookings/quote').set('Cookie', staff.cookie).send({ unitId: a!.id, planId: own.id }).expect(201)).body;
    expect([quote.total, quote.maintFee, quote.unitValue, quote.finishValue]).toEqual(['1070348000', '20388000', '1090736000', '350000000']);
    const held = (await http().post('/sale/bookings').set('Cookie', staff.cookie).send({ unitId: a!.id, planId: own.id, finishValue: 1, buyer: { name: 'Nguyễn Văn An', phone: '0901234567' } }).expect(201)).body;
    expect([held.total, held.unitValue, held.finishValue]).toEqual(['1070348000', '1090736000', '350000000']);
    // The contract keeps their after-VAT figure and the fee; its value is the two together, as their «Tổng tiền».
    const made = (await http().post('/sale/contracts').set('Cookie', head.cookie).send({ bookingId: held.id }).expect(201)).body;
    const c = (await http().get(`/sale/contracts/${made.id}`).set('Cookie', head.cookie).expect(200)).body;
    expect([c.total, c.value, c.outstanding]).toEqual(['1070348000', '1090736000', '1090736000']);
  });
});
