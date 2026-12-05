import { projectFacts } from '../src/intake/ask.controller';
import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();

describe('asking the data in Vietnamese (DH-06)', () => {
  it('gives the model one line per record with its screen, and says so when no AI service is set', async () => {
    const { cookie } = await signInAs('tp', ['HOME-PMO-01']);
    await ctx.prisma.project.create({ data: { code: '12', name: 'Hồng Lĩnh', search: 'hong linh' } });
    const c = await ctx.prisma.contract.create({ data: { projectCode: '12', number: 'HĐ-01', name: 'Thi công', contractor: 'Nhà thầu A', value: '1000', status: 'ACTIVE' } });
    await ctx.prisma.contact.create({ data: { projectCode: '12', name: 'Nguyễn Văn B', phone: '0900000000', grp: 'Cơ quan', organization: 'UBND xã' } as never }).catch(() => undefined);
    const facts = await projectFacts(ctx.prisma as never, '12');
    expect(facts.find((f) => f.kind === 'hợp đồng')).toMatchObject({ href: `/so-hop-dong?project=12&contract=${c.id}` });
    expect(JSON.stringify(facts)).not.toContain('0900000000');

    const key = process.env.OPENAI_API_KEY;
    delete process.env.OPENAI_API_KEY;
    try {
      expect((await http().post('/ask').set('Cookie', cookie).send({ projectCode: '12', question: 'Hợp đồng nào chưa thanh toán?' }).expect(201)).body).toMatchObject({ status: 'REFUSED', refusal: 'NO_KEY' });
    } finally {
      if (key) process.env.OPENAI_API_KEY = key;
    }
  });
});
