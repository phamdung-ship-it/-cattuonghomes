import { aiKey } from '../src/intake/ai-key';
import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();

describe('AI key typed on the web, falling back to the environment', () => {
  afterEach(() => vi.restoreAllMocks());

  it('tries the key, keeps it sealed, uses it before OPENAI_API_KEY and goes back to it when cleared', async () => {
    vi.stubEnv('OPENAI_API_KEY', 'sk-env-key-0000000000000000');
    const { cookie: it } = await signInAs('it', ['HOME-ADM-04']);
    const { cookie: other } = await signInAs('kt', ['HOME-FIN-02']);
    await http().get('/ai-settings').set('Cookie', other).expect(403);
    expect((await http().get('/ai-settings').set('Cookie', it).expect(200)).body).toMatchObject({ source: 'env', hint: '…0000' });

    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response('{}', { status: 401 }));
    await http().put('/ai-settings').set('Cookie', it).send({ apiKey: 'sk-wrong-key-1111111111111111' }).expect(400);
    expect(aiKey()).toBe('sk-env-key-0000000000000000');

    fetch.mockResolvedValueOnce(new Response('{"data":[]}', { status: 200 }));
    const saved = (await http().put('/ai-settings').set('Cookie', it).send({ apiKey: ' sk-web-key-2222222222229999 ' }).expect(200)).body;
    expect(saved).toMatchObject({ source: 'web', hint: '…9999' });
    expect(aiKey()).toBe('sk-web-key-2222222222229999');
    const row = await ctx.prisma.aiSetting.findUniqueOrThrow({ where: { id: 1 } });
    expect(row.apiKey).not.toContain('sk-web-key');

    expect((await http().delete('/ai-settings').set('Cookie', it).expect(200)).body).toMatchObject({ source: 'env' });
    expect(aiKey()).toBe('sk-env-key-0000000000000000');
    vi.unstubAllEnvs();
  });
});
