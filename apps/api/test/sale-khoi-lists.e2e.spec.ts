import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();

// List filters and row actions the Khối's own Kinh doanh app has on its lists (server/meta.js), checked on the API.
describe('sales: Khối list parity', () => {
  async function seed() {
    const head = await signInAs('tpkd', ['HOME-SAL-01']);
    const seller = await signInAs('nvkd', ['HOME-SAL-02']);
    await ctx.prisma.project.create({ data: { code: '08', name: 'Đại Hưng Phát', location: 'Hà Nội', search: 'dai hung phat' } });
    const list = await ctx.prisma.salePriceList.create({ data: { projectCode: '08', code: 'BG-08-1', name: 'Đợt 1', version: 1, status: 'ACTIVE', createdById: head.user.id } });
    const customer = await ctx.prisma.saleCustomer.create({ data: { code: 'KH-0001', name: 'Nguyễn Văn An', phone: '0901234567', search: 'kh-0001 nguyen van an 0901234567' } });
    const book = async (code: string, block: string, status: 'HELD' | 'EXPIRED', unitStatus: 'RESERVED' | 'AVAILABLE', salesUserId: string) => {
      const unit = await ctx.prisma.saleUnit.create({ data: { projectCode: '08', block, code: `${block}-${code}`, kind: 'Căn hộ', status: unitStatus } });
      return ctx.prisma.saleBooking.create({ data: { code, unitId: unit.id, customerId: customer.id, salesUserId, priceListId: list.id, basePrice: 1_000_000_000, netPrice: 1_000_000_000, expiresAt: new Date(Date.now() + (status === 'HELD' ? 3_600_000 : -3_600_000)), status } });
    };
    return { head, seller, book };
  }

  it('filters bookings by building, by seller and by phone, and lists the buildings', async () => {
    const { head, seller, book } = await seed();
    await book('GC-1', 'A', 'HELD', 'RESERVED', seller.user.id);
    await book('GC-2', 'B', 'HELD', 'RESERVED', head.user.id);
    const codes = async (qs: string) => (await http().get(`/sale/bookings?project=08&${qs}`).set('Cookie', head.cookie).expect(200)).body;
    expect((await codes('block=B')).items.map((b: { code: string }) => b.code)).toEqual(['GC-2']);
    expect((await codes('mine=1')).items.map((b: { code: string }) => b.code)).toEqual(['GC-2']);
    expect((await codes('q=0901234567')).total).toBe(2);
    expect((await codes('')).blocks).toEqual(['A', 'B']);
  });

  it('limits the sales staff to their own bookings and customers, and starts the head of sales on the whole team', async () => {
    const { head, seller, book } = await seed();
    await book('GC-1', 'A', 'HELD', 'RESERVED', seller.user.id);
    const theirs = await book('GC-2', 'B', 'HELD', 'RESERVED', head.user.id);
    const mine = (await http().get('/sale/bookings?project=08').set('Cookie', seller.cookie).expect(200)).body;
    expect([mine.items.map((b: { code: string }) => b.code), mine.counts.HELD.count]).toEqual([['GC-1'], 1]);
    expect((await http().get(`/sale/bookings/${theirs.id}`).set('Cookie', seller.cookie).expect(403)).body.message).toBe('Bản ghi thuộc phạm vi của nhân viên khác.');
    expect((await http().get('/sale/bookings?project=08').set('Cookie', head.cookie).expect(200)).body.total).toBe(2);

    // KH-0001 has the seller's booking; KH-0002 belongs to the head of sales.
    const other = await ctx.prisma.saleCustomer.create({ data: { code: 'KH-0002', name: 'Trần Thị Bình', phone: '0912345678', ownerId: head.user.id, search: 'kh-0002' } });
    const customers = (await http().get('/sale/customers').set('Cookie', seller.cookie).expect(200)).body;
    expect(customers.items.map((c: { code: string }) => c.code)).toEqual(['KH-0001']);
    await http().get(`/sale/customers/${other.id}`).set('Cookie', seller.cookie).expect(403);
    await http().post(`/sale/customers/${other.id}/interactions`).set('Cookie', seller.cookie).send({ kind: 'CALL', content: 'Gọi tư vấn' }).expect(403);
    const own = customers.items[0].id;
    await http().post(`/sale/customers/${own}/interactions`).set('Cookie', seller.cookie).send({ kind: 'CALL', content: 'Gọi tư vấn' }).expect(201);
    expect((await http().get('/sale/customers').set('Cookie', head.cookie).expect(200)).body.items).toHaveLength(2);

    expect((await http().get('/sale/my-day').set('Cookie', head.cookie).expect(200)).body.team).toBe(true);
    expect((await http().get('/sale/my-day?all=0').set('Cookie', head.cookie).expect(200)).body.team).toBe(false);
  });

  it('drafts the contract straight from a Khối hold, without a deposit', async () => {
    const { seller, book } = await seed();
    const held = await book('GC-1', 'A', 'HELD', 'RESERVED', seller.user.id);
    const c = (await http().post('/sale/contracts').set('Cookie', seller.cookie).send({ bookingId: held.id }).expect(201)).body;
    expect((await ctx.prisma.saleBooking.findUniqueOrThrow({ where: { id: held.id } })).status).toBe('CONVERTED');
    expect((await ctx.prisma.saleContract.findUniqueOrThrow({ where: { id: c.id } })).status).toBe('DRAFT');
    const lapsed = await book('GC-2', 'A', 'EXPIRED', 'RESERVED', seller.user.id);
    await http().post('/sale/contracts').set('Cookie', seller.cookie).send({ bookingId: lapsed.id }).expect(409);
  });

  it('lets the head of sales extend a hold, also one that lapsed while the unit stayed free', async () => {
    const { head, seller, book } = await seed();
    const held = await book('GC-1', 'A', 'HELD', 'RESERVED', seller.user.id);
    const to = new Date(Date.now() + 3 * 86_400_000).toISOString();
    await http().post(`/sale/bookings/${held.id}/extend`).set('Cookie', seller.cookie).send({ to, reason: 'Khách xin thêm thời gian' }).expect(403);
    await http().post(`/sale/bookings/${held.id}/extend`).set('Cookie', head.cookie).send({ reason: 'Thiếu hạn mới' }).expect(400);
    const r = await http().post(`/sale/bookings/${held.id}/extend`).set('Cookie', head.cookie).send({ to, reason: 'Khách xin thêm thời gian' }).expect(201);
    expect([r.body.status, r.body.expiresAt]).toEqual(['HELD', to]);

    const lapsed = await book('GC-2', 'A', 'EXPIRED', 'AVAILABLE', seller.user.id);
    await http().post(`/sale/bookings/${lapsed.id}/extend`).set('Cookie', head.cookie).send({ to, reason: 'Khách đã chuyển tiền' }).expect(201);
    expect((await ctx.prisma.saleUnit.findFirstOrThrow({ where: { code: 'A-GC-2' } })).status).toBe('RESERVED');

    // A hold that lapsed under the current rule kept its unit; the extension simply renews it.
    const kept = await book('GC-4', 'A', 'EXPIRED', 'RESERVED', seller.user.id);
    await http().post(`/sale/bookings/${kept.id}/extend`).set('Cookie', head.cookie).send({ to, reason: 'Khách đã chuyển tiền' }).expect(201);

    // Taken by someone else since: the lapsed hold cannot come back.
    const gone = await book('GC-3', 'A', 'EXPIRED', 'AVAILABLE', seller.user.id);
    await ctx.prisma.saleUnit.update({ where: { id: gone.unitId }, data: { status: 'DEPOSITED' } });
    await http().post(`/sale/bookings/${gone.id}/extend`).set('Cookie', head.cookie).send({ to, reason: 'Khách đã chuyển tiền' }).expect(409);
  });

  it('filters contracts by building and seller, and shows the full CCCD only to the people who deal with the buyer', async () => {
    const { head, seller } = await seed();
    const customer = await ctx.prisma.saleCustomer.update({ where: { code: 'KH-0001' }, data: { idNo: '001090012345', idIssuedBy: 'Cục Cảnh sát QLHC về TTXH', idIssuedOn: new Date('2021-04-10') } });
    const contract = async (code: string, block: string, salesUserId: string) => {
      const unit = await ctx.prisma.saleUnit.create({ data: { projectCode: '08', block, code: `${block}-${code}`, kind: 'Căn hộ', status: 'CONTRACTED' } });
      return ctx.prisma.saleContract.create({ data: { code, projectCode: '08', unitId: unit.id, customerId: customer.id, salesUserId, createdById: salesUserId, price: 1_000_000_000, total: 1_100_000_000, vatAmount: 100_000_000, status: 'SIGNED', signedOn: new Date('2026-01-05') } });
    };
    await contract('HD-1', 'A', seller.user.id);
    await contract('HD-2', 'B', head.user.id);
    const get = async (cookie: string, qs: string) => (await http().get(`/sale/contracts?project=08&group=can-ho&${qs}`).set('Cookie', cookie).expect(200)).body;
    expect((await get(head.cookie, 'block=A')).items.map((c: { code: string }) => c.code)).toEqual(['HD-1']);
    expect((await get(head.cookie, 'mine=1')).items.map((c: { code: string }) => c.code)).toEqual(['HD-2']);
    const all = await get(head.cookie, '');
    expect([all.blocks, all.counts]).toEqual([['A', 'B'], { SIGNED: 2 }]);
    expect(all.items[0].customer).toMatchObject({ idNo: '001090012345', idIssuedOn: '2021-04-10', idIssuedBy: 'Cục Cảnh sát QLHC về TTXH' });
    const accountant = await signInAs('ktban', ['HOME-BKD-04']);
    expect((await get(accountant.cookie, '')).items[0].customer.idNo).toBe('•••••••••345');
  });

  it('lists a receipt with its contract, part and kind, as their «Phiếu thu» columns', async () => {
    const { head } = await seed();
    const unit = await ctx.prisma.saleUnit.create({ data: { projectCode: '08', block: 'A', code: 'A-01', kind: 'Căn hộ', status: 'CONTRACTED' } });
    const customer = await ctx.prisma.saleCustomer.findFirstOrThrow({ where: { code: 'KH-0001' } });
    const c = await ctx.prisma.saleContract.create({ data: { code: 'HD-1', contractNo: '01/HĐMB', projectCode: '08', unitId: unit.id, customerId: customer.id, salesUserId: head.user.id, createdById: head.user.id, price: 1_000_000_000, total: 1_000_000_000, status: 'SIGNED', installments: { create: [{ no: 1, title: 'Đợt 1 – ký HĐ', amount: 300_000_000, paidAmount: 300_000_000, dueOn: new Date('2026-11-01') }] } }, include: { installments: true } });
    await ctx.prisma.saleReceipt.create({ data: { code: 'PT-1', contractId: c.id, installmentId: c.installments[0]!.id, amount: 300_000_000, paidOn: new Date('2026-11-05'), createdById: head.user.id } });
    const v = (await http().get('/sale/vouchers?from=2026-11-01&to=2026-11-30').set('Cookie', head.cookie).expect(200)).body;
    expect(v.rows).toEqual([expect.objectContaining({ code: 'PT-1', contract: '01/HĐMB', installment: 'Đợt 1 – ký HĐ', kind: 'INSTALLMENT', unit: 'A-01', customer: 'Nguyễn Văn An', amount: 300_000_000 })]);
  });

  it('shows the last reminder call and the call count on each part due', async () => {
    const { head } = await seed();
    const unit = await ctx.prisma.saleUnit.create({ data: { projectCode: '08', block: 'A', code: 'A-01', kind: 'Căn hộ', status: 'CONTRACTED' } });
    const customer = await ctx.prisma.saleCustomer.findFirstOrThrow({ where: { code: 'KH-0001' } });
    await ctx.prisma.saleContract.create({ data: { code: 'HD-1', projectCode: '08', unitId: unit.id, customerId: customer.id, salesUserId: head.user.id, createdById: head.user.id, price: 1_000_000_000, total: 1_000_000_000, status: 'SIGNED', installments: { create: [{ no: 1, title: 'Đợt 1', amount: 300_000_000, dueOn: new Date('2026-01-01') }] } } });
    const call = (calledAt: string, outcome: string) => http().post('/sale/debt-calls').set('Cookie', head.cookie).send({ projectCode: '08', unitCode: 'A-01', calledAt, outcome }).expect(201);
    await call('2026-02-01T02:00:00.000Z', 'Không nghe máy');
    await call('2026-02-03T02:00:00.000Z', 'Hẹn trả');
    const items = (await http().get('/sale/schedule?project=08&state=open').set('Cookie', head.cookie).expect(200)).body.items;
    expect(items.map((i: { contract: { block: string; customer: { code: string } }; call: unknown }) => [i.contract.block, i.contract.customer.code, i.call])).toEqual([['A', 'KH-0001', { on: '2026-02-03', outcome: 'Hẹn trả', count: 2 }]]);
  });

  it('lets the seat take a ticket, counts tickets by status and reopens an answered one', async () => {
    const { head, seller } = await seed();
    const tech = await signInAs('ktkt', ['HOME-PMO-03']);
    const unit = await ctx.prisma.saleUnit.create({ data: { projectCode: '08', block: 'A', code: 'A-01', kind: 'Căn hộ', status: 'CONTRACTED' } });
    const customer = await ctx.prisma.saleCustomer.findFirstOrThrow({ where: { code: 'KH-0001' } });
    const contract = await ctx.prisma.saleContract.create({ data: { code: 'HD-1', projectCode: '08', unitId: unit.id, customerId: customer.id, salesUserId: head.user.id, createdById: head.user.id, price: 1, total: 1, status: 'SIGNED' } });
    const t = (await http().post('/sale/tickets').set('Cookie', seller.cookie).send({ customerId: customer.id, contractId: contract.id, kind: 'COMPLAINT', category: 'QUALITY', channel: 'HOTLINE', title: 'Thấm trần' }).expect(201)).body;
    await http().post(`/sale/tickets/${t.id}/reopen`).set('Cookie', seller.cookie).expect(409);
    expect((await http().post(`/sale/tickets/${t.id}/start`).set('Cookie', tech.cookie).expect(200)).body).toMatchObject({ status: 'IN_PROGRESS', assignedToId: tech.user.id });
    await http().post(`/sale/tickets/${t.id}/start`).set('Cookie', tech.cookie).expect(409);
    await http().post(`/sale/tickets/${t.id}/answer`).set('Cookie', tech.cookie).send({ answer: 'Đã xử lý chống thấm' }).expect(200);
    const list = (await http().get('/sale/tickets').set('Cookie', seller.cookie).expect(200)).body;
    expect([list.counts, list.items[0].contract.unit.code]).toEqual([{ ANSWERED: 1 }, 'A-01']);
    expect((await http().post(`/sale/tickets/${t.id}/reopen`).set('Cookie', seller.cookie).expect(200)).body.status).toBe('IN_PROGRESS');
  });

  it('lists cancellation requests with their hold and counts, and liquidated contracts with the refund agreed', async () => {
    const { head, seller, book } = await seed();
    const b = await book('GC-1', 'A', 'HELD', 'RESERVED', seller.user.id);
    await ctx.prisma.saleTermination.create({ data: { code: 'HC-1', projectCode: '08', kind: 'DEPOSIT', bookingId: b.id, unitId: b.unitId, reason: 'Khách đổi ý', refund: 50_000_000, createdById: seller.user.id } });
    const t = (await http().get('/sale/terminations?project=08&q=A-GC').set('Cookie', head.cookie).expect(200)).body;
    expect([t.counts, t.items.map((r: { booking: string; unit: string; reason: string }) => [r.booking, r.unit, r.reason])]).toEqual([{ DRAFT: 1 }, [['GC-1', 'A-GC-1', 'Khách đổi ý']]]);
    const customer = await ctx.prisma.saleCustomer.findFirstOrThrow({ where: { code: 'KH-0001' } });
    const unit = await ctx.prisma.saleUnit.create({ data: { projectCode: '08', block: 'A', code: 'A-09', kind: 'Căn hộ', status: 'AVAILABLE' } });
    await ctx.prisma.saleContract.create({ data: { code: 'HD-9', projectCode: '08', unitId: unit.id, customerId: customer.id, salesUserId: head.user.id, createdById: head.user.id, price: 1, total: 1, status: 'LIQUIDATED', liquidation: { reason: 'Khách không vay được', refund: '300000000', offTerms: false } } });
    const k = (await http().get('/sale/contracts?project=08&status=LIQUIDATING,LIQUIDATED').set('Cookie', head.cookie).expect(200)).body;
    expect(k.items[0].liquidation).toEqual({ reason: 'Khách không vay được', refund: '300000000', offTerms: false });
  });

  it('runs a Khối cancellation request through the head of sales and frees the unit', async () => {
    const { head, seller, book } = await seed();
    await ctx.prisma.approvalRule.upsert({ where: { code: 'SALE_TERMINATION' }, update: {}, create: { code: 'SALE_TERMINATION', name: 'Hủy giao dịch', tiers: { create: [{ sortOrder: 0, steps: ['HOME-SAL-01'] }] } } });
    const b = await book('GC-1', 'A', 'HELD', 'RESERVED', seller.user.id);
    const post = (body: object) => http().post('/sale/terminations').set('Cookie', seller.cookie).send({ bookingId: b.id, reason: 'Khách đổi kế hoạch tài chính', ...body });
    expect((await post({ requestKind: 'SWAP_UNIT' }).expect(400)).body.message).toBe('Đổi căn: chọn căn mới.');
    expect((await post({ moneyPlan: 'OTHER' }).expect(400)).body.message).toBe('Ghi diễn giải phương án khác.');
    const t = (await post({ moneyPlan: 'TRANSFER', waitDays: 15, note: 'Khách sẽ đăng ký căn khác' }).expect(201)).body;
    expect(t).toMatchObject({ code: expect.stringMatching(/^HG/), kindLabel: 'Hủy giao dịch', statusLabel: 'Nháp', requestKind: 'CANCEL', moneyPlan: 'TRANSFER', waitDays: 15, payStatus: 'NONE', ban: false });
    const sent = (await http().post(`/sale/terminations/${t.id}/submit`).set('Cookie', seller.cookie).expect(201)).body;
    expect([sent.status, sent.statusLabel, sent.can.track]).toEqual(['IN_APPROVAL', 'Chờ duyệt', true]);
    await http().patch(`/sale/terminations/${t.id}`).set('Cookie', seller.cookie).send({ reason: 'Không đổi được', note: 'Đã gọi khách', waitDays: 20 }).expect(200);
    await http().post(`/approvals/${sent.approvalRequestId}/approve`).set('Cookie', head.cookie).send({}).expect(200);
    const done = (await http().get(`/sale/terminations/${t.id}`).set('Cookie', head.cookie).expect(200)).body;
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' });
    expect(done).toMatchObject({ status: 'APPROVED', statusLabel: 'Đã duyệt', reason: 'Khách đổi kế hoạch tài chính', note: 'Đã gọi khách', waitDays: 20, signedOn: today });
    expect(done.refundPlanOn).toBe(new Date(Date.parse(today) + 20 * 864e5).toISOString().slice(0, 10));
    expect((await ctx.prisma.saleBooking.findUniqueOrThrow({ where: { id: b.id } })).status).toBe('CANCELLED');
    expect((await ctx.prisma.saleUnit.findUniqueOrThrow({ where: { id: b.unitId } })).status).toBe('AVAILABLE');
    await http().post(`/sale/terminations/${t.id}/recalc`).set('Cookie', seller.cookie).expect(200);
  });

  it('signs an appendix drawn unsigned and counts appendices by state', async () => {
    const { head } = await seed();
    const customer = await ctx.prisma.saleCustomer.findFirstOrThrow({ where: { code: 'KH-0001' } });
    const unit = await ctx.prisma.saleUnit.create({ data: { projectCode: '08', block: 'A', code: 'A-01', kind: 'Căn hộ', status: 'CONTRACTED' } });
    const k = await ctx.prisma.saleContract.create({ data: { code: 'HD-1', projectCode: '08', unitId: unit.id, customerId: customer.id, salesUserId: head.user.id, createdById: head.user.id, price: 1, total: 1, status: 'SIGNED' } });
    const a = await ctx.prisma.saleAppendix.create({ data: { contractId: k.id, no: 1, title: 'Giãn tiến độ đợt 2', status: 'APPROVED' } });
    await ctx.prisma.storedFile.create({ data: { ownerType: 'saleappendix', ownerId: a.id, documentId: a.id, version: 1, name: 'pl.pdf', mime: 'application/pdf', size: 1, sha256: 'x', storageKey: a.id, uploadedById: head.user.id } });
    await http().post(`/sale/appendices/${a.id}/sign`).set('Cookie', head.cookie).send({ signedOn: '2099-01-01' }).expect(400);
    await http().post(`/sale/appendices/${a.id}/sign`).set('Cookie', head.cookie).send({ signedOn: '2026-11-20' }).expect(200);
    await http().post(`/sale/appendices/${a.id}/sign`).set('Cookie', head.cookie).send({ signedOn: '2026-11-20' }).expect(409);
    const list = (await http().get('/sale/appendices?project=08&state=SIGNED').set('Cookie', head.cookie).expect(200)).body;
    expect([list.counts, list.items[0].signedOn]).toEqual([{ SIGNED: 1, UNSIGNED: 0 }, '2026-11-20']);

    const draft = { title: 'Giảm giá trị do đổi gói hoàn thiện', body: '', requestNo: 'DN-PL-07', valueAfter: 900_000_000, newSchedule: 'Đợt 3: 30 % khi nhận bàn giao' };
    await http().post(`/sale/contracts/${k.id}/appendices`).set('Cookie', head.cookie).send(draft).expect(400);
    await http().post(`/sale/contracts/${k.id}/appendices`).set('Cookie', head.cookie).send({ ...draft, approvalLevel: 'NOBODY' }).expect(400);
    await http().post(`/sale/contracts/${k.id}/appendices`).set('Cookie', head.cookie).send({ ...draft, approvalLevel: 'BLOCK_DIRECTOR', reason: 'Khách đổi gói hoàn thiện' }).expect(201);
    const found = (await http().get('/sale/appendices?q=DN-PL-07').set('Cookie', head.cookie).expect(200)).body.items;
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ no: 2, requestNo: 'DN-PL-07', valueBefore: 1, valueAfter: 900_000_000, newSchedule: 'Đợt 3: 30 % khi nhận bàn giao', approvalLevelLabel: 'Giám đốc Khối', reason: 'Khách đổi gói hoàn thiện' });
    const drafts = (await http().get('/sale/appendices?project=08&status=DRAFT').set('Cookie', head.cookie).expect(200)).body;
    expect([drafts.total, drafts.statuses]).toEqual([1, { DRAFT: 1, SIGNED: 1 }]);
  });

  it('shows the units a customer holds on each contact log line', async () => {
    const { head, seller, book } = await seed();
    await book('GC-1', 'A', 'HELD', 'RESERVED', seller.user.id);
    const customer = await ctx.prisma.saleCustomer.findFirstOrThrow({ where: { code: 'KH-0001' } });
    await ctx.prisma.saleInteraction.create({ data: { customerId: customer.id, userId: head.user.id, kind: 'CALL', content: 'Nhắc lịch ký' } });
    const r = (await http().get('/sale/interactions?q=0901234567').set('Cookie', head.cookie).expect(200)).body;
    expect(r.items.map((i: { units: string; phone: string }) => [i.units, i.phone])).toEqual([['A-GC-1', '0901234567']]);

    const unit = await ctx.prisma.saleUnit.create({ data: { projectCode: '08', block: 'B', code: 'B-09', kind: 'Căn hộ', status: 'AVAILABLE' } });
    await http().post(`/sale/customers/${customer.id}/interactions`).set('Cookie', head.cookie).send({ kind: 'MEETING', content: 'Xem căn mẫu', unitId: '00000000-0000-4000-8000-000000000000' }).expect(400);
    await http().post(`/sale/customers/${customer.id}/interactions`).set('Cookie', head.cookie).send({ kind: 'MEETING', content: 'Xem căn mẫu', unitId: unit.id, commitment: 'Đặt cọc trong tuần' }).expect(201);
    const logged = (await http().get('/sale/interactions?q=cọc').set('Cookie', head.cookie).expect(200)).body.items;
    expect(logged.map((i: { unit: string; commitment: string }) => [i.unit, i.commitment])).toEqual([['B-09', 'Đặt cọc trong tuần']]);
  });

});
