import { staffActive } from '../src/digital-staff/state';
import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();

describe('digital staff (QC-14)', () => {
  it('lists the thirteen, lets the owner pause, refuses others and any level above the maximum', async () => {
    const { cookie: legal } = await signInAs('pc', ['HOME-ADM-02']);
    const { cookie: other } = await signInAs('kt', ['HOME-FIN-01']);
    const { cookie: bod } = await signInAs('gd', ['HOME-BOD-01']);

    const list = (await http().get('/digital-staff').set('Cookie', other).expect(200)).body;
    expect(list.rows).toHaveLength(13);
    expect(list.rows.find((r: { code: string }) => r.code === 'HOME-AI-09')).toMatchObject({ level: 'L1', maxAutonomy: 'L2', active: true, canEdit: false, lines: 0 });

    await http().patch('/digital-staff/HOME-AI-04').set('Cookie', other).send({ active: false }).expect(403);
    await http().patch('/digital-staff/HOME-AI-04').set('Cookie', legal).send({ active: false, note: 'Rà soát mẫu' }).expect(200);
    expect(await staffActive(ctx.prisma, 'HOME-AI-04')).toBe(false);
    const paused = (await http().get('/digital-staff').set('Cookie', legal).expect(200)).body.rows.find((r: { code: string }) => r.code === 'HOME-AI-04');
    expect(paused).toMatchObject({ active: false, pausedBy: expect.any(String), note: 'Rà soát mẫu', canEdit: true, canRaise: false });

    await http().patch('/digital-staff/HOME-AI-04').set('Cookie', legal).send({ autonomy: 'L1' }).expect(400);
    await http().patch('/digital-staff/HOME-AI-09').set('Cookie', bod).send({ autonomy: 'L2' }).expect(200);
    await http().patch('/digital-staff/HOME-AI-09').set('Cookie', bod).send({ autonomy: 'L1' }).expect(200);
    const { cookie: sales } = await signInAs('cskh', ['HOME-SAL-02']);
    await http().patch('/digital-staff/HOME-AI-09').set('Cookie', sales).send({ autonomy: 'L2' }).expect(403);
    await http().patch('/digital-staff/HOME-AI-09').set('Cookie', sales).send({ autonomy: 'L0' }).expect(200);
    await http().patch('/digital-staff/HOME-AI-04').set('Cookie', legal).send({ active: true }).expect(200);
    expect(await staffActive(ctx.prisma, 'HOME-AI-04')).toBe(true);
    await http().patch('/digital-staff/NSS-01').set('Cookie', bod).send({ active: false }).expect(404);
  });
});
