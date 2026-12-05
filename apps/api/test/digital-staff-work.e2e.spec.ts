import { describe, expect, it } from 'vitest';
import { StaffWorker } from '../src/digital-staff/worker';
import { useApp } from './harness';

describe('digital staff work', () => {
  const { ctx, http, signInAs } = useApp();

  async function spendWithoutPapers(createdById: string) {
    return ctx.prisma.spendRequest.create({ data: { code: 'DNC-2026-0001', kind: 'EXPENSE', payee: 'Văn phòng phẩm A', purpose: 'Giấy in', amount: '1500000', dueOn: new Date('2026-12-10'), status: 'IN_APPROVAL', createdById } });
  }

  it('runs on demand for the owner, lands in their waiting list, and is accepted or sent back with a reason', async () => {
    const owner = await signInAs('kt', ['HOME-FIN-02']);
    const other = await signInAs('kd', ['HOME-SAL-01']);
    await spendWithoutPapers(owner.user.id);

    await http().post('/digital-staff-work/run/HOME-AI-05').set('Cookie', other.cookie).expect(403);
    const [w] = (await http().post('/digital-staff-work/run/HOME-AI-05').set('Cookie', owner.cookie).expect(201)).body;
    expect(w).toMatchObject({ staffCode: 'HOME-AI-05', status: 'NEW', flagged: 1, trigger: 'MANUAL' });

    const full = (await http().get(`/digital-staff-work/${w.id}`).set('Cookie', owner.cookie).expect(200)).body;
    expect(full.body).toContain('DNC-2026-0001');
    await http().get(`/digital-staff-work/${w.id}`).set('Cookie', other.cookie).expect(403);
    expect(await ctx.prisma.notification.count({ where: { userId: owner.user.id } })).toBe(1);

    const mine = (await http().get('/my-work').set('Cookie', owner.cookie).expect(200)).body;
    expect(mine.find((i: { kind: string }) => i.kind === 'staff')).toMatchObject({ id: w.id, group: 'Nhân sự số' });

    await http().post(`/digital-staff-work/${w.id}/return`).set('Cookie', owner.cookie).send({}).expect(400);
    await http().post(`/digital-staff-work/${w.id}/return`).set('Cookie', owner.cookie).send({ note: 'Phiếu này đã có hoá đơn giấy' }).expect(200);
    await http().post(`/digital-staff-work/${w.id}/accept`).set('Cookie', owner.cookie).send({}).expect(409);
  });

  it('runs each scheduled duty once per period, keeps a run that found nothing, and skips a paused staff', async () => {
    const worker = ctx.app.get(StaffWorker);
    const morning = new Date('2026-12-03T02:30:00Z'); // 09:30 in Vietnam
    await worker.tick(morning);
    await worker.tick(morning);
    const runs = await ctx.prisma.digitalStaffWork.findMany({ where: { staffCode: 'HOME-AI-13', job: 'catalogue-quality' } });
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({ period: '2026-12-03', status: 'NOTHING', trigger: 'SCHEDULE' });

    await ctx.prisma.digitalStaffState.create({ data: { code: 'HOME-AI-05', active: false, autonomy: 'L1' } });
    await worker.tick(new Date('2026-12-04T02:30:00Z'));
    expect(await ctx.prisma.digitalStaffWork.count({ where: { staffCode: 'HOME-AI-05', period: '2026-12-04' } })).toBe(0);
    const owner = await signInAs('kt2', ['HOME-FIN-02']);
    await http().post('/digital-staff-work/run/HOME-AI-05').set('Cookie', owner.cookie).expect(409);
  });

  it('flags look-alike partners for the data steward', async () => {
    const steward = await signInAs('qtdl', ['HOME-ADM-04']);
    await ctx.prisma.partner.createMany({ data: [{ taxCode: '0101', name: 'Công ty TNHH Xây dựng Minh An', role: 'NCC', bank: 'BIDV', accountNo: '1', search: 'a' }, { taxCode: '0102', name: 'CTY XÂY DỰNG MINH AN', role: 'NCC', bank: 'BIDV', accountNo: '2', search: 'b' }] });
    const [w] = (await http().post('/digital-staff-work/run/HOME-AI-13').set('Cookie', steward.cookie).expect(201)).body;
    const full = (await http().get(`/digital-staff-work/${w.id}`).set('Cookie', steward.cookie).expect(200)).body;
    expect(full.body).toContain('Đối tác trùng tên');
  });
});
