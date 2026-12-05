import { afterEach, describe, expect, it } from 'vitest';
import { modelFor } from '../src/chat/chat.service';
import { screenOf } from '../src/chat/guide';
import { mayOpen } from '../src/chat/tools';
import { MODELS } from '../src/intake/reader';
import { useApp } from './harness';

describe('chat starters, screen rights and model choice', () => {
  const { ctx, http, signInAs } = useApp();
  afterEach(() => { delete process.env.CHAT_MODEL; });

  it('offers questions from the screen and the person\'s own area of work', async () => {
    const fin = await signInAs('kt', ['HOME-FIN-02']);
    const asks = (await http().get('/chat/starters?path=/de-nghi-chi').set('Cookie', fin.cookie).expect(200)).body as string[];
    expect(asks).toHaveLength(4);
    expect(asks[0]).toContain('«');
    expect(asks.some((q) => q.includes('Tạm ứng') || q.includes('Đề nghị chi'))).toBe(true);
    expect(asks.some((q) => q.includes('Căn nào'))).toBe(false);

    const nobody = await signInAs('nv', []);
    const plain = (await http().get('/chat/starters?path=/').set('Cookie', nobody.cookie).expect(200)).body as string[];
    expect(plain[0]).toBe('Hôm nay tôi nên xử lý việc gì trước?');
    expect(plain.join(' ')).not.toContain('Đề nghị chi');
  });

  it('asks about the Khối\'s own rules only once they are in the library', async () => {
    const fin = await signInAs('kt', ['HOME-FIN-02']);
    const before = (await http().get('/chat/starters?path=/de-nghi-chi').set('Cookie', fin.cookie).expect(200)).body as string[];
    expect(before.join(' ')).not.toContain('Quy chế');
    await ctx.prisma.lawDocument.create({ data: { number: 'QC-TC', title: 'Quy chế tài chính Khối Home', docType: 'INTERNAL', createdById: fin.user.id, verifiedAt: new Date() } });
    const after = (await http().get('/chat/starters?path=/de-nghi-chi').set('Cookie', fin.cookie).expect(200)).body as string[];
    // The library is not truncated between tests.
    await ctx.prisma.lawDocument.deleteMany({ where: { number: 'QC-TC' } });
    expect(after).toContain('Quy chế tài chính quy định gì về tạm ứng?');
  });

  it('never points to a screen the menu hides from the person', () => {
    const gated = screenOf('/bao-cao-nhan-su')!;
    expect(gated.perm.length).toBeGreaterThan(0);
    expect(mayOpen({ auth: { admin: false, perms: [] } as never }, gated)).toBe(false);
    expect(mayOpen({ auth: { admin: false, perms: [gated.perm[0]!] } as never }, gated)).toBe(true);
  });

  it('keeps the light model for plain questions and the sharp one for files, staff and long requests', () => {
    expect(modelFor({ message: 'Ủy quyền nào sắp hết hạn?' }, 0)).toBe(MODELS.light());
    expect(modelFor({ message: 'Đọc giúp', files: 1 }, 0)).toBe(MODELS.sharp());
    expect(modelFor({ message: '@ke-toan kiểm phiếu' }, 1)).toBe(MODELS.sharp());
    process.env.CHAT_MODEL = 'pinned';
    expect(modelFor({ message: 'x', files: 2 }, 1)).toBe('pinned');
  });
});
