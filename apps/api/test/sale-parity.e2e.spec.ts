import { vnDay } from '../src/positions/positions';
import { addDays } from '../src/schedule/plan';
import { dayOf } from '../src/sale/assistant.controller';
import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();

// The screens that follow the Khối's own Kinh doanh app: contracts by apartment or row house, the 360° lookup, the project
// list, the hand-over stages and «Tổng quan điều hành».
describe('sales: screens matched to the Khối Kinh doanh app', () => {
  const today = vnDay(new Date());

  async function seed() {
    const { cookie, user } = await signInAs('tpkd', ['HOME-SAL-01']);
    await ctx.prisma.project.create({ data: { code: '08', name: 'Đại Hưng Phát', location: 'Hà Nội', search: 'dai hung phat' } });
    const unit = (code: string, kind: string, status: 'CONTRACTED' | 'AVAILABLE', listPrice?: number) =>
      ctx.prisma.saleUnit.create({ data: { projectCode: '08', block: code.split('-')[0]!, code, kind, status, listPrice } });
    const flat = await unit('A-01', 'Căn hộ', 'CONTRACTED');
    const house = await unit('LK-01', 'Nhà liền kề', 'CONTRACTED');
    await unit('A-02', 'Căn hộ', 'AVAILABLE', 2_000_000_000);
    const an = await ctx.prisma.saleCustomer.create({ data: { code: 'KH-0001', name: 'Nguyễn Văn An', phone: '0901234567', search: 'kh-0001 nguyen van an 0901234567' } });
    const binh = await ctx.prisma.saleCustomer.create({ data: { code: 'KH-0002', name: 'Trần Thị Bình', phone: '0912345678', search: 'kh-0002 tran thi binh 0912345678' } });
    const contract = (code: string, unitId: string, customerId: string, installments: { amount: number; paid: number; dueOn: string }[]) =>
      ctx.prisma.saleContract.create({
        data: {
          code, contractNo: `${code}/HĐMB`, projectCode: '08', unitId, customerId, salesUserId: user.id, createdById: user.id, price: 1_000_000_000, total: 1_000_000_000, status: 'SIGNED', signedOn: new Date('2026-01-05'),
          installments: { create: installments.map((x, i) => ({ no: i + 1, title: `Đợt ${i + 1}`, amount: x.amount, paidAmount: x.paid, dueOn: new Date(x.dueOn) })) },
        },
      });
    // An: 100 million of the first part unpaid and late, the rest due in three days. Bình: paid what fell due.
    const k1 = await contract('HD-1', flat.id, an.id, [{ amount: 400_000_000, paid: 300_000_000, dueOn: addDays(today, -20) }, { amount: 600_000_000, paid: 0, dueOn: addDays(today, 3) }]);
    const k2 = await contract('HD-2', house.id, binh.id, [{ amount: 500_000_000, paid: 500_000_000, dueOn: addDays(today, -20) }, { amount: 500_000_000, paid: 0, dueOn: addDays(today, 400) }]);
    return { cookie, k1, k2 };
  }

  it('files contracts under apartments or row houses and finds the customer by unit code or contract number', async () => {
    const { cookie, k1, k2 } = await seed();
    const ids = async (group: string) => (await http().get(`/sale/contracts?group=${group}`).set('Cookie', cookie).expect(200)).body.items.map((c: { id: string }) => c.id);
    expect(await ids('can-ho')).toEqual([k1.id]);
    expect(await ids('lien-ke')).toEqual([k2.id]);
    expect((await ids('')).length).toBe(2);

    const find = async (q: string) => (await http().get(`/sale/customers?q=${encodeURIComponent(q)}`).set('Cookie', cookie).expect(200)).body.items.map((c: { code: string }) => c.code);
    expect(await find('LK-01')).toEqual(['KH-0002']);
    expect(await find('HD-1/HĐMB')).toEqual(['KH-0001']);
    expect(await find('0901234567')).toEqual(['KH-0001']);
  });

  it('lists the projects with their units and counts the hand-over stages', async () => {
    const { cookie, k1 } = await seed();
    const catalog = (await http().get('/sale/projects/catalog').set('Cookie', cookie).expect(200)).body;
    expect(catalog.items).toEqual([{ code: '08', name: 'Đại Hưng Phát', location: 'Hà Nội', investor: '', kind: '', scale: '', units: 3, available: 1, sold: 2 }]);
    // A closed project with no units left stays listed while Kinh doanh keeps settings for it; others do not.
    await ctx.prisma.project.create({ data: { code: '02', name: 'Cát Tường New', active: false, saleSetting: { create: { owner: 'BAN' } } } });
    await ctx.prisma.project.create({ data: { code: '03', name: 'Văn phòng', active: false } });
    const codes = (await http().get('/sale/projects/catalog').set('Cookie', cookie).expect(200)).body.items.map((p: { code: string }) => p.code);
    expect(codes).toEqual(['02', '08']);

    const stages = async (stage = '') => (await http().get(`/sale/handovers${stage ? `?stage=${stage}` : ''}`).set('Cookie', cookie).expect(200)).body;
    // A Khối buyer is entitled to the keys at 70 % of the schedule paid: An (30 %) and Bình (50 %) both wait.
    expect((await stages()).stages).toEqual({ TERMS: 2, DATE: 0, BOOKED: 0, MISSING: 0, DONE: 0 });
    await ctx.prisma.saleHandover.create({ data: { contractId: k1.id, plannedOn: new Date(addDays(today, 5)) } });
    const booked = await stages('BOOKED');
    expect([booked.stages, booked.items.map((r: { contractId: string }) => r.contractId)]).toEqual([{ TERMS: 1, DATE: 0, BOOKED: 1, MISSING: 0, DONE: 0 }, [k1.id]]);
    // Handed over without the record and the keys is «Thiếu xác nhận»; both written, it is «Đã bàn giao».
    const { cookie: care } = await signInAs('nvcs', ['HOME-SAL-02']);
    const put = (extra: object) => http().put(`/sale/handovers/${k1.id}`).set('Cookie', care).send({ plannedOn: addDays(today, -1), handedOn: today, titleSteps: [], ...extra }).expect(200);
    await put({});
    expect((await stages()).stages).toMatchObject({ BOOKED: 0, MISSING: 1, DONE: 0 });
    await put({ recordNo: 'BB-01', keys: 2 });
    expect((await stages()).stages).toMatchObject({ MISSING: 0, DONE: 1 });
  });

  it('adds up «Tổng quan điều hành»: whole-project revenue, the next 12 months, the board and the debt left', async () => {
    const { cookie } = await seed();
    const o = (await http().get('/sale/overview?project=08').set('Cookie', cookie).expect(200)).body;
    expect(o.projects).toEqual([expect.objectContaining({
      code: '08', units: 3, sold: 2, saleValue: 4_000_000_000, contractValue: 2_000_000_000, paid: 800_000_000, remaining: 1_200_000_000,
      next12: 700_000_000, after: 500_000_000, debt: 1_200_000_000, overdue: 100_000_000, late: 1,
    })]);
    expect(o.due7).toBe(600_000_000);
    expect(o.months[0].amount).toBe(100_000_000 + (addDays(today, 3).slice(0, 7) === today.slice(0, 7) ? 600_000_000 : 0));
    expect(o.board).toEqual([
      { project: '08', block: 'A', available: 1, holding: 0, sold: 1, leased: 0, other: 0, ledger: 0 },
      { project: '08', block: 'LK', available: 0, holding: 0, sold: 1, leased: 0, other: 0, ledger: 0 },
    ]);
  });
  it('keeps the debt-workbook history out of the Khối figures and lists it on request, a new unpriced unit included', async () => {
    const { cookie, k1 } = await seed();
    await ctx.prisma.saleContract.update({ where: { id: k1.id }, data: { legacy: true } });
    await ctx.prisma.saleUnit.updateMany({ where: { code: 'LK-01' }, data: { fromLedger: true } });
    const get = async (path: string) => (await http().get(path).set('Cookie', cookie).expect(200)).body;
    const all = await get('/sale/units?project=08');
    const app = await get('/sale/units?project=08&source=app'), ledger = await get('/sale/units?project=08&source=ledger');
    expect([app.total + ledger.total, app.ledgerCount]).toEqual([all.total, ledger.total]);
    // A unit just entered has no price yet and still belongs on the board.
    await ctx.prisma.saleUnit.create({ data: { projectCode: '08', block: 'A', code: 'A-99', kind: 'Căn hộ' } });
    expect((await get('/sale/units?project=08&source=app')).total).toBe(app.total + 1);
    const apart = await get('/sale/contracts?project=08&source=app'), history = await get('/sale/contracts?project=08&source=ledger');
    expect(history.items.map((c: { id: string }) => c.id)).toEqual([k1.id]);
    expect(apart.items.map((c: { id: string }) => c.id)).not.toContain(k1.id);
    expect(apart.ledgerCount).toBe(1);
    const [p] = (await get('/sale/overview?project=08')).projects;
    expect([p.contracts, p.ledger.contracts]).toEqual([1, 1]);
  });

  it('draws up one draft sale contract when a NOXH file goes to SXD and drops it when SXD refuses', async () => {
    await seed();
    const { cookie: deal } = await signInAs('nvgd', ['HOME-SAL-02']);
    const a02 = await ctx.prisma.saleUnit.findFirstOrThrow({ where: { code: 'A-02' } });
    const body = { projectCode: '08', kind: 'BUY', unitId: a02.id, receivedOn: today, household: [{ name: 'Lê Văn Cường', idNo: '001099077777', phone: '0900000001', relation: 'Chủ hộ', housing: 'Chưa có nhà ở thuộc sở hữu của hộ gia đình', income: 'Có thu nhập bình quân hàng tháng thực nhận không quá 25 triệu đồng', province: 'Bắc Ninh', ward: 'Yên Trung' }], target: 'Công nhân, người lao động tại doanh nghiệp, hợp tác xã', items: [{ item: 'Đơn đăng ký', qty: 1, ok: true }] };
    const f = (await http().post('/sale/noxh-files').set('Cookie', deal).send(body).expect(201)).body;
    const sent = (await http().post(`/sale/noxh-files/${f.id}/submit`).set('Cookie', deal).expect(201)).body;
    const k = await ctx.prisma.saleContract.findUniqueOrThrow({ where: { id: sent.contractId }, include: { customer: true } });
    expect(k).toMatchObject({ noxhFileId: f.id, unitId: a02.id, status: 'DRAFT' });
    expect(k.total.toFixed(0)).toBe('2000000000');
    expect(k.customer).toMatchObject({ name: 'Lê Văn Cường', idNo: '001099077777' });
    expect(k.body).toContain('Lê Văn Cường');
    expect((await ctx.prisma.saleNoxhFile.findUniqueOrThrow({ where: { id: f.id } })).customerId).toBe(k.customerId);

    await http().post(`/sale/noxh-files/${f.id}/result`).set('Cookie', deal).send({ result: 'REFUSED', on: today }).expect(201);
    expect(await ctx.prisma.saleContract.count({ where: { noxhFileId: f.id } })).toBe(0);
    // Sent again after the fix: a new draft, the same customer, never two.
    const again = (await http().post(`/sale/noxh-files/${f.id}/submit`).set('Cookie', deal).expect(201)).body;
    await http().post(`/sale/noxh-files/${f.id}/result`).set('Cookie', deal).send({ result: 'OK', on: today }).expect(201);
    expect(await ctx.prisma.saleContract.count({ where: { noxhFileId: f.id } })).toBe(1);
    expect((await ctx.prisma.saleContract.findUniqueOrThrow({ where: { id: again.contractId } })).customerId).toBe(k.customerId);
    expect(await ctx.prisma.saleCustomer.count({ where: { idNo: '001099077777' } })).toBe(1);
  });

  it('holds a NOXH file without its Mẫu 4 columns, moves files in bulk from a hold and drafts the finishing contract', async () => {
    const { cookie } = await seed();
    const { cookie: deal, user } = await signInAs('nvgd', ['HOME-SAL-02']);
    const a02 = await ctx.prisma.saleUnit.findFirstOrThrow({ where: { code: 'A-02' } });
    const an = await ctx.prisma.saleCustomer.findFirstOrThrow({ where: { code: 'KH-0001' } });
    const list = await ctx.prisma.salePriceList.create({ data: { projectCode: '08', code: 'BG-08-1', name: 'Đợt 1', version: 1, status: 'ACTIVE', createdById: user.id } });
    const hold = await ctx.prisma.saleBooking.create({ data: { code: 'GC-9', unitId: a02.id, customerId: an.id, salesUserId: user.id, priceListId: list.id, basePrice: 1_800_000_000, netPrice: 1_800_000_000, total: 1_890_000_000, finishValue: 150_000_000, expiresAt: new Date(Date.now() + 86_400_000), status: 'HELD' } });
    const head = { name: 'Nguyễn Văn An', idNo: '001099012345', phone: '0901234567', relation: 'Chủ hộ', policy: 'Người thu nhập thấp tại khu vực đô thị', housing: 'Chưa có nhà ở thuộc sở hữu của hộ gia đình', province: 'Bắc Ninh', ward: 'Yên Trung' };
    const body = { projectCode: '08', kind: 'BUY', unitId: a02.id, customerId: an.id, bookingId: hold.id, receivedOn: today, household: [head, { name: 'Trần Thị Bình', relation: 'Vợ (Chồng)', oldIdNo: '012345678' }], target: '', items: [{ item: 'Đơn đăng ký', qty: 1, ok: true }] };
    const f = (await http().post('/sale/noxh-files').set('Cookie', deal).send(body).expect(201)).body;
    // AC-KD-13
    expect((await http().post(`/sale/noxh-files/${f.id}/submit`).set('Cookie', deal).expect(400)).body.message).toBe('Chưa khai đủ thông tin Mẫu 4: Điều kiện thu nhập.');
    expect((await http().post('/sale/noxh-files/status').set('Cookie', deal).send({ ids: [f.id], status: 'REVIEW' }).expect(400)).body.message).toContain('Điều kiện thu nhập');
    const listed = (await http().get('/sale/noxh-files?project=08').set('Cookie', deal).expect(200)).body.items[0];
    expect(listed).toMatchObject({ booking: 'GC-9', m4Missing: ['Điều kiện thu nhập'], receiver: expect.any(String) });
    expect(listed.household[1].oldIdNo).toBe('••••••678');
    await http().put(`/sale/noxh-files/${f.id}`).set('Cookie', deal).send({ ...body, household: [{ ...head, income: 'Có thu nhập bình quân hàng tháng thực nhận không quá 25 triệu đồng' }, { ...body.household[1], oldIdNo: '••••••678' }] }).expect(200);
    expect(((await ctx.prisma.saleNoxhFile.findUniqueOrThrow({ where: { id: f.id } })).household as { oldIdNo?: string }[])[1]!.oldIdNo).toBe('012345678');
    await http().post(`/sale/noxh-files/${f.id}/review`).set('Cookie', deal).send({ step: 'FIRST', conclusion: 'PASS' }).expect(201);

    // AC-KD-14: moved to «Chờ xét duyệt» on the Mẫu 4 table.
    const moved = (await http().post('/sale/noxh-files/status').set('Cookie', deal).send({ ids: [f.id], status: 'REVIEW', sxdSubmitOn: addDays(today, -1) }).expect(200)).body;
    expect(moved).toMatchObject({ n: 1, contracts: 1 });
    const k = await ctx.prisma.saleContract.findUniqueOrThrow({ where: { noxhFileId: f.id } });
    expect(k).toMatchObject({ bookingId: hold.id, customerId: an.id, status: 'DRAFT' });
    expect(k.total.toFixed(0)).toBe('1890000000');
    expect((await ctx.prisma.saleBooking.findUniqueOrThrow({ where: { id: hold.id } })).status).toBe('CONVERTED');
    expect((await ctx.prisma.saleFinishContract.findFirstOrThrow({ where: { contractId: k.id } })).value.toFixed(0)).toBe('150000000');
    // AC-KD-12: the converted hold is not cancelled on the booking.
    const { cookie: tp } = await signInAs('tpkd7', ['HOME-SAL-01']);
    expect((await http().post(`/sale/bookings/${hold.id}/cancel`).set('Cookie', tp).send({ reason: 'Khách đổi ý' }).expect(409)).body.message).toContain('Hủy giao dịch – đổi căn');

    // «Lịch ký hợp đồng» lists the drafted contract once, not the file beside it, still to be contacted.
    await ctx.prisma.saleContract.update({ where: { id: k.id }, data: { terms: { planSignOn: addDays(today, -3), signStatus: 'BOOKED', signPlace: 'Sàn giao dịch' } } });
    const cal = (await http().get('/sale/signing?project=08').set('Cookie', cookie).expect(200)).body.rows.filter((r: { unit: string }) => r.unit === 'A-02');
    expect(cal).toEqual([expect.objectContaining({ source: 'CONTRACT', state: 'LATE', plannedOn: addDays(today, -3), place: 'Sàn giao dịch', kind: 'Hợp đồng căn hộ chung cư' })]);
    await http().post('/sale/noxh-files/status').set('Cookie', deal).send({ ids: [f.id], status: 'APPROVED' }).expect(400);
    await http().post('/sale/noxh-files/status').set('Cookie', deal).send({ ids: [f.id], status: 'APPROVED', result: 'REFUSED', docNo: 'CV-9', note: 'Thu nhập vượt mức' }).expect(200);
    expect(await ctx.prisma.saleContract.count({ where: { noxhFileId: f.id } })).toBe(0);
    expect(await ctx.prisma.saleFinishContract.count()).toBe(0);
    expect((await ctx.prisma.saleBooking.findUniqueOrThrow({ where: { id: hold.id } })).status).toBe('HELD');
    expect(await ctx.prisma.saleNoxhFile.findUniqueOrThrow({ where: { id: f.id } })).toMatchObject({ status: 'RETURNED', sxdNote: 'Thu nhập vượt mức', sxdDocNo: 'CV-9' });

    const x = await http().get('/sale/noxh-files/mau4.xlsx?project=08').set('Cookie', cookie).buffer(true).parse((res, cb) => { const c: Buffer[] = []; res.on('data', (d: Buffer) => c.push(d)); res.on('end', () => cb(null, Buffer.concat(c))); }).expect(200);
    const ExcelJS = (await import('exceljs')).default;
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(x.body as unknown as ArrayBuffer);
    const ws = wb.worksheets[0]!;
    expect([ws.getCell('R2').value, ws.getCell('D4').value, ws.getCell('S5').value, ws.getCell('T4').value]).toEqual(['Điều kiện thu nhập (mô tả theo đúng nội dung Giấy xác nhận)', 'Nguyễn Văn An', 'Vợ (Chồng)', 'A-02']);
  });

  it('checks a NOXH file paper by paper, sends it to SXD, records loans and issues a handover notice', async () => {
    const { cookie, k1 } = await seed();
    const { cookie: deal } = await signInAs('nvgd', ['HOME-SAL-02']);
    const body = { projectCode: '08', kind: 'BUY', receivedOn: today, household: [{ name: 'Nguyễn Văn An', idNo: '001099012345', relation: 'Chủ hộ', birthDate: '1990-04-02', housing: 'Chưa có nhà ở thuộc sở hữu của hộ gia đình', income: 'Có thu nhập bình quân hàng tháng thực nhận không quá 25 triệu đồng' }, { name: 'Trần Thị Bình', idNo: '001199054321', relation: 'Vợ / chồng', birthDate: '1992-07-15' }], target: 'Công nhân, người lao động tại doanh nghiệp, hợp tác xã', certifier: 'Công ty TNHH Điện tử Bắc Ninh', province: 'Bắc Ninh', district: 'Từ Sơn', ward: 'Đình Bảng', items: [{ item: 'Đơn đăng ký', qty: 1, ok: true }, { item: 'Xác nhận thu nhập', qty: 1, ok: false }], planSignOn: addDays(today, 2) };
    expect((await http().post('/sale/noxh-files').set('Cookie', deal).send({ ...body, target: 'Công nhân' }).expect(400)).body.message).toContain('đối tượng');
    const f = (await http().post('/sale/noxh-files').set('Cookie', deal).send(body).expect(201)).body;
    await http().post(`/sale/noxh-files/${f.id}/submit`).set('Cookie', deal).expect(400);
    expect((await http().get('/sale/noxh-files').set('Cookie', deal).expect(200)).body.items[0].household[0].idNo).toBe('•••••••••345');
    // The form sends the masked number back; the stored one stays.
    await http().put(`/sale/noxh-files/${f.id}`).set('Cookie', deal).send({ ...body, household: [{ ...body.household[0], idNo: '•••••••••345' }, { ...body.household[1], idNo: '•••••••••321' }], items: body.items.map((i) => ({ ...i, ok: true })) }).expect(200);
    expect((await ctx.prisma.saleNoxhFile.findUniqueOrThrow({ where: { id: f.id } })).household).toEqual(body.household);
    await http().post(`/sale/noxh-files/${f.id}/submit`).set('Cookie', deal).expect(201);
    await http().post(`/sale/noxh-files/${f.id}/result`).set('Cookie', deal).send({ result: 'OK', docNo: 'CV-1', on: addDays(today, -1) }).expect(400);
    await http().post(`/sale/noxh-files/${f.id}/result`).set('Cookie', deal).send({ result: 'OK', docNo: 'CV-1', on: addDays(today, 5) }).expect(201);
    // After sending, only the stamped dates and the signing appointment still move.
    await http().put(`/sale/noxh-files/${f.id}`).set('Cookie', deal).send({ ...body, sxdSubmitOn: addDays(today, 6) }).expect(400);
    await http().put(`/sale/noxh-files/${f.id}`).set('Cookie', deal).send({ ...body, sxdSubmitOn: addDays(today, -2), ward: 'Khác' }).expect(200);
    const list = (await http().get('/sale/noxh-files').set('Cookie', cookie).expect(200)).body;
    expect([list.items[0].status, list.items[0].result, list.counts]).toEqual(['APPROVED', 'OK', { APPROVED: 1 }]);
    expect(list.items[0]).toMatchObject({ sxdSubmitOn: addDays(today, -2), sxdResultOn: addDays(today, 5), certifier: 'Công ty TNHH Điện tử Bắc Ninh', province: 'Bắc Ninh', district: 'Từ Sơn', ward: 'Đình Bảng' });
    expect(list.items[0].household[1]).toMatchObject({ name: 'Trần Thị Bình', relation: 'Vợ / chồng', birthDate: '1992-07-15' });
    expect(list.targets).toContain(body.target);
    // The file's signing date shows on «Lịch ký hợp đồng».
    expect((await http().get('/sale/signing').set('Cookie', cookie).expect(200)).body.rows.map((r: { source: string }) => r.source)).toContain('NOXH');

    await http().put(`/sale/contracts/${k1.id}/loan`).set('Cookie', deal).send({ status: 'YES', bank: 'VCB', doc3: true }).expect(200);
    const loans = (await http().get('/sale/loans').set('Cookie', cookie).expect(200)).body;
    expect(loans.find((r: { id: string }) => r.id === k1.id)).toMatchObject({ loanStatus: 'YES', loanBank: 'VCB', loanDoc3: true, group: 'can-ho' });

    const { cookie: care } = await signInAs('nvcs2', ['HOME-SAL-02']);
    await ctx.prisma.saleInstallment.update({ where: { contractId_no: { contractId: k1.id, no: 2 } }, data: { title: 'Thanh toán khi bàn giao' } });
    await ctx.prisma.approvalRule.upsert({ where: { code: 'SALE_HANDOVER_NOTICE' }, update: {}, create: { code: 'SALE_HANDOVER_NOTICE', name: 'Thông báo bàn giao', tiers: { create: [{ sortOrder: 0, steps: ['HOME-SAL-01'] }] } } });
    const n = (await http().post('/sale/handover-notices').set('Cookie', care).send({ projectCode: '08', block: 'A', fromOn: today, toOn: addDays(today, 10), unitIds: [k1.unitId] }).expect(201)).body;
    await http().post(`/sale/handover-notices/${n.id}/submit`).set('Cookie', care).expect(201);
    const { cookie: head } = await signInAs('tpkd9', ['HOME-SAL-01']);
    await http().post(`/sale/handover-notices/${n.id}/decide`).set('Cookie', head).send({ decision: 'APPROVE' }).expect(201);
    const flow = (await http().get('/sale/handover-flow').set('Cookie', cookie).expect(200)).body;
    // The notice is out, but the Khối's first step, printing the minutes, is still open.
    expect(flow.find((r: { contractId: string }) => r.contractId === k1.id)).toMatchObject({ step: 'K1', noticeOn: today });
  });
  it('drafts the month collection plan from what falls due and lets only another approver approve it', async () => {
    const { k1 } = await seed();
    const { cookie: clerk, user: clerkUser } = await signInAs('kt2', ['HOME-SAL-02']);
    const { cookie: head } = await signInAs('tp2', ['HOME-SAL-01']);
    const month = today.slice(0, 7);
    const p = (await http().post('/sale/collect-plans').set('Cookie', clerk).send({ month, projectCode: '08' }).expect(201)).body;
    await http().post('/sale/collect-plans').set('Cookie', clerk).send({ month, projectCode: '08' }).expect(409);
    const plan = (await http().get(`/sale/collect-plans/${p.id}`).set('Cookie', clerk).expect(200)).body;
    // An owes 100 million late (expected on the 1st) and, if it falls in this month, the part due in three days.
    const line = plan.lines.find((l: { contractId: string }) => l.contractId === k1.id);
    expect(line.expected).toBe(100_000_000 + (addDays(today, 3).startsWith(month) ? 600_000_000 : 0));
    await http().put(`/sale/collect-plans/${p.id}`).set('Cookie', clerk).send({ lines: [{ ...line, expected: line.debtLeft + 1, note: '' }] }).expect(400);
    // «Tạo dòng thu bán mới»: 2 units × 1 billion × 30 % expected this month.
    const ns = (await http().post(`/sale/collect-plans/${p.id}/lines`).set('Cookie', clerk).send({ projectCode: '08', units: 2, unitPrice: 1_000_000_000, percent: 30, expectedOn: `${month}-28` }).expect(201)).body;
    expect([ns.unitCode, Number(ns.expected)]).toEqual(['Bán mới', 600_000_000]);
    await http().post(`/sale/collect-plans/${p.id}/submit`).set('Cookie', clerk).expect(201);
    expect(clerkUser.id).toBeTruthy();
    await http().post(`/sale/collect-plans/${p.id}/decide`).set('Cookie', clerk).send({ decision: 'APPROVE' }).expect(403);
    await http().post(`/sale/collect-plans/${p.id}/decide`).set('Cookie', head).send({ decision: 'APPROVE' }).expect(201);
    expect((await http().get(`/sale/collect-plans/${p.id}`).set('Cookie', head).expect(200)).body.status).toBe('APPROVED');
    // «Chuyển lịch»: inside the month, with a reason; the first planned day stays on the line.
    const other = month === addDays(today, 1).slice(0, 7) ? addDays(today, 1) : `${month}-01`;
    await http().post(`/sale/collect-plans/${p.id}/lines/${line.id}/move`).set('Cookie', clerk).send({ to: addDays(`${month}-01`, 40), reason: 'Khách hẹn' }).expect(400);
    await http().post(`/sale/collect-plans/${p.id}/lines/${line.id}/move`).set('Cookie', clerk).send({ to: other, reason: 'Khách hẹn' }).expect(201);
    const moved = (await http().get(`/sale/collect-plans/${p.id}`).set('Cookie', head).expect(200)).body.lines.find((l: { id: string }) => l.id === line.id);
    expect(moved).toMatchObject({ expectedOn: other, movedFrom: line.expectedOn, moveReason: 'Khách hẹn' });
    // «Lập phiên bản mới»: a draft v2; once approved it replaces v1.
    const v2 = (await http().post(`/sale/collect-plans/${p.id}/version`).set('Cookie', clerk).expect(201)).body;
    await http().post(`/sale/collect-plans/${p.id}/version`).set('Cookie', clerk).expect(409);
    await http().post(`/sale/collect-plans/${v2.id}/submit`).set('Cookie', clerk).expect(201);
    await http().post(`/sale/collect-plans/${v2.id}/decide`).set('Cookie', head).send({ decision: 'APPROVE' }).expect(201);
    const versions = (await http().get(`/sale/collect-plans?month=${month}&project=08`).set('Cookie', head).expect(200)).body;
    expect(versions.map((x: { version: number; status: string }) => [x.version, x.status]).sort()).toEqual([[1, 'SUPERSEDED'], [2, 'APPROVED']]);
  });

  it('puts the contracts ticked on the due-debt report into the month collection plan once', async () => {
    const { k1, k2 } = await seed();
    const { cookie: clerk } = await signInAs('kt3', ['HOME-SAL-02']);
    const { cookie: outsider } = await signInAs('giamsat3', ['HOME-PMO-06']);
    const month = today.slice(0, 7);
    await http().post('/sale/collect-plans/add').set('Cookie', outsider).send({ month, contractIds: [k1.id] }).expect(403);
    await http().post('/sale/collect-plans/add').set('Cookie', clerk).send({ month, contractIds: ['nope'] }).expect(400);
    // Bình owes nothing this month, so only An joins; the group-wide draft is made on the way.
    const first = (await http().post('/sale/collect-plans/add').set('Cookie', clerk).send({ month, contractIds: [k1.id, k2.id] }).expect(201)).body;
    expect(first.added).toBe(1);
    expect((await http().post('/sale/collect-plans/add').set('Cookie', clerk).send({ month, contractIds: [k1.id] }).expect(201)).body).toEqual({ planId: first.planId, added: 0 });
    const due = (await http().get('/sale/schedule?state=due').set('Cookie', clerk).expect(200)).body.items;
    expect(due.find((r: { contract: { id: string } }) => r.contract.id === k1.id).plan).toMatchObject({ code: `KHT-${month}`, expected: 100_000_000 + (addDays(today, 3).startsWith(month) ? 600_000_000 : 0) });
    // Once sent for approval, more units wait for a new version.
    await http().post(`/sale/collect-plans/${first.planId}/submit`).set('Cookie', clerk).expect(201);
    await http().post('/sale/collect-plans/add').set('Cookie', clerk).send({ month, contractIds: [k2.id] }).expect(409);
  });

  it('sets monthly sales targets and counts the contracts signed and the money collected against them', async () => {
    const { cookie, k1 } = await seed();
    const month = '2026-01';
    await ctx.prisma.saleReceipt.create({ data: { code: 'PT-1', contractId: k1.id, amount: 300_000_000, paidOn: new Date('2026-01-20'), createdById: (await ctx.prisma.user.findFirstOrThrow()).id } });
    const t = (await http().post('/sale/targets').set('Cookie', cookie).send({ month, projectCode: '08', units: 3, signedValue: 3_000_000_000, collected: 600_000_000 }).expect(201)).body;
    const list = (await http().get(`/sale/targets?month=${month}`).set('Cookie', cookie).expect(200)).body;
    // Both seeded contracts were signed on 5 January in project 08, one receipt landed that month.
    expect(list).toMatchObject({ canEdit: true, items: [{ id: t.id, units: 3, actual: { units: 2, signedValue: 2_000_000_000, collected: 300_000_000 } }] });
    const { cookie: marketing } = await signInAs('mkt', ['HOME-SAL-03']);
    await http().post('/sale/targets').set('Cookie', marketing).send({ month, units: 1, signedValue: 0, collected: 0 }).expect(403);
    expect((await http().get(`/sale/targets?month=${month}`).set('Cookie', marketing).expect(200)).body.canEdit).toBe(false);
    await http().put(`/sale/targets/${t.id}`).set('Cookie', cookie).send({ month, projectCode: '08', units: 4, signedValue: 0, collected: 0 }).expect(200);
    await http().delete(`/sale/targets/${t.id}`).set('Cookie', cookie).expect(200);
    expect((await http().get(`/sale/targets?month=${month}`).set('Cookie', cookie).expect(200)).body.items).toEqual([]);
  });

  it('lists the sales work of the day: late payers first, the missing collection plan for the head of sales', async () => {
    const { cookie, k1 } = await seed();
    const day = (await http().get('/sale/my-day').set('Cookie', cookie).expect(200)).body;
    expect(day.items.find((w: { kind: string }) => w.kind === 'OVERDUE')).toMatchObject({ contractId: k1.id, unit: 'A-01', link: `/hop-dong-ban/${k1.id}` });
    // A contract already late shows once, as late, not again for the part falling due.
    expect(day.items.filter((w: { kind: string }) => w.kind === 'OVERDUE' || w.kind === 'DUE')).toHaveLength(1);
    expect(day.items.some((w: { kind: string }) => w.kind === 'PLAN')).toBe(true);
    // A salesperson sees only their own deals and never the team switch.
    const { cookie: other } = await signInAs('nvkd9', ['HOME-SAL-02']);
    const theirs = (await http().get('/sale/my-day?all=1').set('Cookie', other).expect(200)).body;
    expect([theirs.team, theirs.items]).toEqual([false, []]);
  });

  it('works out a unit price from the base price as the Khối does', async () => {
    const { cookie } = await seed();
    const u = (await http().post('/sale/units').set('Cookie', cookie).send({ projectCode: '08', block: 'A', code: 'A-09', kind: 'Căn hộ', floorArea: 50, basePrice: 20_000_000, vatPct: 5, finishValue: 100_000_000, position: 'Căn góc', doorDir: 'Đông Nam' }).expect(201)).body;
    const row = (await http().get('/sale/units?project=08&q=A-09').set('Cookie', cookie).expect(200)).body.items[0];
    // 50 m² × 20 m = 1 000 m; VAT 50 m; maintenance 2 % = 20 m; total 1 000 + 50 + 20 + 100 = 1 170 m.
    expect(row).toMatchObject({ id: u.id, pretax: 1_000_000_000, vatPct: 5, taxAmount: 50_000_000, priceNet: 1_050_000_000, maintFee: 20_000_000, totalPrice: 1_170_000_000, position: 'Căn góc', doorDir: 'Đông Nam' });
  });

  it('answers sales questions and proposes commands that run only through the screens\' own endpoints', async () => {
    const { cookie } = await seed();
    const ask = async (text: string) => (await http().post('/sale/assistant').set('Cookie', cookie).send({ text }).expect(201)).body;
    expect((await ask('Tổng công nợ quá hạn hiện nay là bao nhiêu?')).lines[1].text).toMatch(/^1\. A-01 · Nguyễn Văn An — 100\.000\.000/);
    const fix = await ask('sửa SĐT KH-0002 thành 0988 777 666');
    expect(fix.proposal).toMatchObject({ method: 'PATCH', path: expect.stringMatching(/^\/api\/sale\/customers\//) });
    await http().patch(fix.proposal.path.replace('/api', '')).set('Cookie', cookie).send(fix.proposal.body).expect(200);
    expect((await ctx.prisma.saleCustomer.findFirstOrThrow({ where: { code: 'KH-0002' } })).phone).toBe('0988777666');
    const call = await ask('hẹn gọi lại khách LK-01 12/12');
    await http().post(call.proposal.path.replace('/api', '')).set('Cookie', cookie).send(call.proposal.body).expect(201);
    expect(dayOf('thứ 6', '2026-12-01')).toBe('2026-12-04');
    expect(dayOf('mai', '2026-12-31')).toBe('2027-01-01');
    expect(dayOf('05/01', '2026-12-01')).toBe('2027-01-05');
  });

  it('lays out the year of collections: late debt in this month, later parts in their month', async () => {
    const { cookie } = await seed();
    const year = today.slice(0, 4);
    const plan = (await http().get(`/sale/year-plan?year=${year}`).set('Cookie', cookie).expect(200)).body;
    const now = plan.months.find((m: { month: string }) => m.month === today.slice(0, 7));
    // An's 100 million late lands in this month; the 600 million due in three days lands in its own month of this year.
    expect(now.debt).toBe(100_000_000 + (addDays(today, 3).slice(0, 7) === today.slice(0, 7) ? 600_000_000 : 0));
    expect(plan.totals.debt).toBe(100_000_000 + (addDays(today, 3).startsWith(year) ? 600_000_000 : 0));
  });

  it('drafts a customer notice, previews the buyers it picks, approves it and lists them for the channel', async () => {
    const { cookie } = await seed();
    const { cookie: care } = await signInAs('cs1', ['HOME-SAL-06']);
    const n = (await http().post('/sale/customer-notices').set('Cookie', care).send({ title: 'Thông báo thu tiền', kind: 'PAYMENT', audience: 'OVERDUE', channel: 'ZNS', projectCode: '08', content: 'Kính gửi {ten_kh}, căn {ma_can} còn nợ {cong_no}.', payDays: 10 }).expect(201)).body;
    const people = (await http().get(`/sale/customer-notices/${n.id}/recipients`).set('Cookie', care).expect(200)).body;
    expect(people.map((p: { unit: string }) => p.unit)).toEqual(['A-01']);
    expect(people[0].message).toMatch(/^Kính gửi .+, căn A-01 còn nợ [\d.]+ đ\.$/);
    // AC-KD-29: a draft is not sent.
    expect((await http().post(`/sale/customer-notices/${n.id}/list`).set('Cookie', care).expect(409)).body.message).toBe('Thông báo phải được Trưởng phòng duyệt trước khi gửi.');
    // «Chọn từng căn» names its units.
    await http().post('/sale/customer-notices').set('Cookie', care).send({ title: 'Mời ký hợp đồng', kind: 'SIGN', audience: 'UNITS', channel: 'SMS' }).expect(400);
    const unit = await ctx.prisma.saleUnit.findFirstOrThrow({ where: { code: 'A-01' } });
    const picked = (await http().post('/sale/customer-notices').set('Cookie', care).send({ title: 'Mời ký hợp đồng', kind: 'SIGN', audience: 'UNITS', channel: 'SMS', unitIds: [unit.id] }).expect(201)).body;
    expect((await http().get(`/sale/customer-notices/${picked.id}/recipients`).set('Cookie', care).expect(200)).body.map((p: { unit: string }) => p.unit)).toEqual(['A-01']);
    await http().post(`/sale/customer-notices/${n.id}/submit`).set('Cookie', care).expect(201);
    await http().post(`/sale/customer-notices/${n.id}/decide`).set('Cookie', care).send({ decision: 'APPROVE' }).expect(403);
    await http().post(`/sale/customer-notices/${n.id}/decide`).set('Cookie', cookie).send({ decision: 'APPROVE' }).expect(201);
    expect((await http().post(`/sale/customer-notices/${n.id}/list`).set('Cookie', care).expect(201)).body).toHaveLength(1);
    expect((await http().get('/sale/customer-notices').set('Cookie', care).expect(200)).body.items.find((x: { id: string }) => x.id === n.id)).toMatchObject({ status: 'LISTED', recipients: 1 });
  });

  it('lets the head of sales read the action log of the sales screens only', async () => {
    const { cookie } = await seed();
    await http().post('/sale/targets').set('Cookie', cookie).send({ month: '2026-12', units: 1, signedValue: 0, collected: 0 }).expect(201);
    const log = (await http().get('/audit-log').set('Cookie', cookie).expect(200)).body;
    expect(log.items.length).toBeGreaterThan(0);
    expect(log.items.every((r: { path: string }) => r.path.startsWith('/sale/'))).toBe(true);
    const { cookie: staff } = await signInAs('nv-log', ['HOME-SAL-02']);
    await http().get('/audit-log').set('Cookie', staff).expect(403);
  });

  it('freezes the month report figures and sends it to the board', async () => {
    const { cookie } = await seed();
    const month = today.slice(0, 7);
    expect((await http().get(`/sale/month-report?month=${month}&project=08`).set('Cookie', cookie).expect(200)).body).toEqual({});
    await http().put('/sale/month-report').set('Cookie', cookie).send({ month, project: '08', note: 'Nợ quá hạn tập trung tòa A' }).expect(200);
    await http().post('/sale/month-report/submit').set('Cookie', cookie).send({ month, project: '08' }).expect(409);
    const closed = (await http().post('/sale/month-report/close').set('Cookie', cookie).send({ month, project: '08' }).expect(201)).body;
    expect([closed.status, closed.note, closed.figures.kind]).toEqual(['CLOSED', 'Nợ quá hạn tập trung tòa A', 'MONTH']);
    await http().put('/sale/month-report').set('Cookie', cookie).send({ month, project: '08', note: 'x' }).expect(409);
    expect((await http().post('/sale/month-report/submit').set('Cookie', cookie).send({ month, project: '08' }).expect(201)).body.status).toBe('SUBMITTED');
    const { cookie: staff } = await signInAs('nv-rep', ['HOME-SAL-02']);
    await http().post('/sale/month-report/close').set('Cookie', staff).send({ month: '2026-01' }).expect(403);
  });

  it('keeps commission schemes as their records', async () => {
    const { cookie } = await seed();
    await http().post('/sale/commission-schemes').set('Cookie', cookie).send({ code: 'CSHH-01', name: 'Đại lý dự án 08' }).expect(400);
    const x = (await http().post('/sale/commission-schemes').set('Cookie', cookie).send({ code: 'CSHH-01', name: 'Đại lý dự án 08', projectCode: '08', rate: 2.5, minPaidPct: 30, advancePct: 50, fromOn: '2026-01-01', toOn: '2026-12-31' }).expect(201)).body;
    await http().post('/sale/commission-schemes').set('Cookie', cookie).send({ code: 'CSHH-01', name: 'Trùng mã', rate: 1 }).expect(409);
    expect((await http().get('/sale/commission-schemes').set('Cookie', cookie).expect(200)).body.items[0]).toMatchObject({ id: x.id, rate: 2.5, minPaidPct: 30, fromOn: '2026-01-01' });
    // «Giỏ hàng phân phối»: units of the project given to an agent on the scheme; a unit of another project is refused.
    const agent = await ctx.prisma.saleAgent.create({ data: { code: 'DL-T1', name: 'Sàn thử' } });
    const free = await ctx.prisma.saleUnit.findFirstOrThrow({ where: { code: 'A-02' } });
    const other = await ctx.prisma.saleUnit.create({ data: { projectCode: '08', block: 'Z', code: 'Z-01', kind: 'Căn hộ', status: 'AVAILABLE' } });
    await ctx.prisma.project.create({ data: { code: '09', name: 'Khác', location: '', search: 'khac' } });
    await http().post('/sale/commission-schemes/allocations').set('Cookie', cookie).send({ agentId: agent.id, projectCode: '09', unitIds: [other.id] }).expect(400);
    await http().post('/sale/commission-schemes/allocations').set('Cookie', cookie).send({ agentId: agent.id, projectCode: '08', unitIds: [free.id], schemeId: x.id, fromOn: '2026-01-01' }).expect(201);
    expect((await http().get('/sale/commission-schemes/allocations').set('Cookie', cookie).expect(200)).body.items[0]).toMatchObject({ units: ['A-02'], quantity: 1, scheme: 'CSHH-01', agent: { code: 'DL-T1' } });
    const { cookie: mkt } = await signInAs('mkt-hh', ['HOME-SAL-03']);
    await http().delete(`/sale/commission-schemes/${x.id}`).set('Cookie', mkt).expect(403);
  });
});
