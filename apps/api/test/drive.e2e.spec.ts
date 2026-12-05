import { generateKeyPairSync } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DriveService } from '../src/drive/drive.service';
import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();
const dir = mkdtempSync(join(tmpdir(), 'drive-'));
process.env.FILES_DIR = dir;
afterAll(() => rmSync(dir, { recursive: true, force: true }));
beforeEach(async () => {
  await ctx.prisma.driveSync.deleteMany({});
  await ctx.prisma.driveSetting.deleteMany({});
});

const privateKey = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
const ROOT = '0AFbCsharedDriveRoot';

/** Google Drive in memory: folders by parent and name, uploads by name, and the calls made. */
function fakeGoogle() {
  const folders = new Map<string, string>();
  const files = new Map<string, { name: string; parent: string; body: string }>();
  const calls: string[] = [];
  const failOnce = new Set<string>();
  let n = 0;
  const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } });
  const http = async (url: string, init: RequestInit = {}) => {
    const u = new URL(url);
    const method = init.method ?? 'GET';
    if (u.href === 'https://oauth2.googleapis.com/token') {
      calls.push('token');
      const form = new URLSearchParams(String(init.body));
      return json({ access_token: 'at', expires_in: 3600, ...(form.get('grant_type') === 'authorization_code' && { refresh_token: 'rt-from-google' }) });
    }
    if (u.pathname.startsWith('/upload/')) {
      const body = Buffer.from(init.body as Uint8Array).toString();
      const meta = JSON.parse(body.split('\r\n\r\n')[1]!.split('\r\n')[0]!) as { name: string; parents?: string[] };
      calls.push(`${method} ${meta.name}`);
      if (failOnce.delete(meta.name)) return json({ error: { errors: [{ reason: 'backendError' }] } }, 500);
      const id = method === 'PATCH' ? u.pathname.split('/').pop()! : `file${++n}`;
      const parent = meta.parents?.[0] ?? u.searchParams.get('addParents') ?? files.get(id)!.parent;
      files.set(id, { name: meta.name, parent, body: body.split('\r\n\r\n')[2]!.split('\r\n')[0]! });
      return json({ id });
    }
    if (method === 'POST') {
      const f = JSON.parse(String(init.body)) as { name: string; parents: string[] };
      calls.push(`mkdir ${f.name}`);
      const id = `dir${++n}`;
      folders.set(`${f.parents[0]}/${f.name}`, id);
      return json({ id });
    }
    const q = u.searchParams.get('q');
    if (q?.startsWith('name=')) {
      const [, name, parent] = q.match(/^name='(.*)' and '(.*)' in parents/)!;
      const id = folders.get(`${parent}/${name}`);
      return json({ files: id ? [{ id }] : [] });
    }
    if (q) return json({ files: [] });
    return u.pathname.endsWith(ROOT) ? json({ name: 'Hồ sơ ERP', mimeType: 'application/vnd.google-apps.folder' }) : json({ error: { errors: [{ reason: 'notFound' }] } }, 404);
  };
  return { http, folders, files, calls, failOnce };
}

describe('copying filed dossier papers to Google Drive', () => {
  it('keeps the key secret, admits only the system admin, and pushes each paper once into the same tree', async () => {
    const { cookie: it } = await signInAs('it', ['HOME-ADM-04']);
    const { cookie: other } = await signInAs('kt', ['HOME-FIN-02']);
    const { cookie: pmo } = await signInAs('pmo', ['HOME-PMO-01']);
    await http().get('/drive/settings').set('Cookie', other).expect(403);
    await http().put('/drive/settings').set('Cookie', other).send({ kind: 'SERVICE_ACCOUNT', folder: ROOT, enabled: true }).expect(403);
    await http().post('/drive/sync').set('Cookie', other).expect(403);

    const google = fakeGoogle();
    const drive = ctx.app.get(DriveService);
    drive.http = google.http;
    const key = JSON.stringify({ type: 'service_account', client_email: 'erp@cattuong.iam.gserviceaccount.com', private_key: privateKey });
    await http().put('/drive/settings').set('Cookie', it).send({ kind: 'SERVICE_ACCOUNT', folder: 'https://example.com', serviceAccountJson: key, enabled: true }).expect(400);
    await http().put('/drive/settings').set('Cookie', it).send({ kind: 'SERVICE_ACCOUNT', folder: ROOT, serviceAccountJson: '{"client_email":"x"}', enabled: true }).expect(400);
    const saved = (await http().put('/drive/settings').set('Cookie', it).send({ kind: 'SERVICE_ACCOUNT', folder: `https://drive.google.com/drive/folders/${ROOT}?usp=sharing`, serviceAccountJson: key, enabled: true }).expect(200)).body;
    expect(saved).toMatchObject({ kind: 'SERVICE_ACCOUNT', folderId: ROOT, serviceAccountEmail: 'erp@cattuong.iam.gserviceaccount.com', connected: true, enabled: true });
    const shown = JSON.stringify((await http().get('/drive/settings').set('Cookie', it).expect(200)).body);
    expect(shown).not.toContain('PRIVATE KEY');
    expect((await ctx.prisma.driveSetting.findUniqueOrThrow({ where: { id: 1 } })).serviceAccountKey).not.toContain('PRIVATE KEY');
    expect((await http().post('/drive/check').set('Cookie', it).expect(200)).body).toEqual({ ok: true, folderName: 'Hồ sơ ERP' });

    await ctx.prisma.project.create({ data: { code: '08', name: 'Đại Hưng Phát', search: '08', t1On: new Date('2026-12-01') } });
    const folders: { id: string; code: string | null; parentId: string | null }[] = (await http().get('/dossier/08').set('Cookie', pmo).expect(200)).body.folders;
    const byCode = (code: string) => folders.find((f) => f.code === code && (code.length > 2 || !f.parentId))!;
    const upload = (folder: string, name: string) => http().post('/files').set('Cookie', pmo).field('ownerType', 'dossier').field('ownerId', folder).attach('file', Buffer.from(`bytes of ${name}`), name).expect(201);
    const a = (await upload(byCode('01.1.01').id, 'A.pdf')).body;
    await upload(byCode('01.1.01').id, 'B.pdf');
    await ctx.prisma.storedFile.updateMany({ where: { name: 'B.pdf' }, data: { createdAt: new Date(Date.now() + 1000) } });
    await upload(byCode('00').id, 'Chua-xep.pdf');

    google.failOnce.add('B.pdf');
    await drive.run();
    const tree = ['Đại Hưng Phát', '01 Pháp lý dự án', '01.1 Chuẩn bị đầu tư', '01.1.01 Giới thiệu, khảo sát địa điểm'];
    expect(google.calls.filter((c) => c.startsWith('mkdir'))).toEqual(tree.map((t) => `mkdir ${t}`));
    expect(google.calls.filter((c) => c.startsWith('POST'))).toEqual(['POST A.pdf', 'POST B.pdf']);
    expect(google.calls.filter((c) => c === 'token')).toHaveLength(1);
    const leaf = google.folders.get(`${google.folders.get(`${google.folders.get(`${google.folders.get(`${ROOT}/${tree[0]}`)}/${tree[1]}`)}/${tree[2]}`)}/${tree[3]}`)!;
    expect([...google.files.values()]).toEqual([{ name: 'A.pdf', parent: leaf, body: 'bytes of A.pdf' }]);
    const failed = await ctx.prisma.driveSync.findFirstOrThrow({ where: { error: { not: null } } });
    expect(failed).toMatchObject({ driveFileId: null, attempts: 1, error: 'Google đang bận, sẽ thử lại sau.' });
    expect(failed.nextTryAt!.getTime()).toBeGreaterThan(Date.now());
    expect((await http().get('/drive/settings').set('Cookie', it).expect(200)).body).toMatchObject({ synced: 1, failed: 1, waiting: 0, lastError: null });

    // The failed paper waits for its turn; «Đồng bộ lại» tries it now, and nothing already there goes again.
    google.calls.length = 0;
    await drive.run();
    expect(google.calls).toEqual([]);
    await http().post('/drive/sync').set('Cookie', it).expect(200);
    await drive.run();
    expect(google.calls.filter((c) => c !== 'token')).toEqual(['POST B.pdf']);
    expect((await http().get('/drive/settings').set('Cookie', it).expect(200)).body).toMatchObject({ synced: 2, failed: 0, waiting: 0 });

    // Moved to «90 Hết hiệu lực»: the same Drive file follows, under a folder made once and found again after.
    await http().post(`/dossier/files/${a.documentId}/move`).set('Cookie', pmo).send({ folderId: byCode('90').id }).expect(200);
    google.calls.length = 0;
    await drive.run();
    expect(google.calls.filter((c) => c !== 'token')).toEqual(['mkdir 90 Hết hiệu lực', 'PATCH A.pdf']);
    expect(google.files.size).toBe(2);
    expect([...google.files.values()].find((f) => f.name === 'A.pdf')!.parent).toBe(google.folders.get(`${google.folders.get(`${ROOT}/${tree[0]}`)}/90 Hết hiệu lực`));
  });

  it('connects a personal Gmail through the consent link and keeps only the refresh token', async () => {
    const { cookie: it } = await signInAs('it', ['HOME-ADM-04']);
    const google = fakeGoogle();
    ctx.app.get(DriveService).http = google.http;
    vi.stubEnv('WEB_URL', 'https://home.example.vn');
    await http().put('/drive/settings').set('Cookie', it).send({ kind: 'OAUTH', folder: ROOT, clientId: 'cid.apps.googleusercontent.com', enabled: true }).expect(400);
    const saved = (await http().put('/drive/settings').set('Cookie', it).send({ kind: 'OAUTH', folder: ROOT, clientId: 'cid.apps.googleusercontent.com', clientSecret: 'GOCSPX-secret', enabled: true }).expect(200)).body;
    expect(saved).toMatchObject({ connected: false, hasClientSecret: true, redirectUri: 'https://home.example.vn/api/drive/oauth/callback' });
    expect(JSON.stringify(saved)).not.toContain('GOCSPX');

    const { url } = (await http().get('/drive/oauth/start').set('Cookie', it).expect(200)).body;
    const consent = new URL(url);
    expect(consent.searchParams.get('redirect_uri')).toBe('https://home.example.vn/api/drive/oauth/callback');
    const state = consent.searchParams.get('state')!;
    expect((await http().get('/drive/oauth/callback').query({ code: 'c', state: `${state}x` }).expect(302)).headers.location).toContain('/dong-bo-drive?loi=');
    expect((await http().get('/drive/oauth/callback').query({ code: 'c', state }).expect(302)).headers.location).toBe('https://home.example.vn/dong-bo-drive?ket-noi=ok');
    const after = (await http().get('/drive/settings').set('Cookie', it).expect(200)).body;
    expect(after.connected).toBe(true);
    expect(JSON.stringify(after)).not.toContain('rt-from-google');
    expect((await ctx.prisma.driveSetting.findUniqueOrThrow({ where: { id: 1 } })).refreshToken).not.toContain('rt-from-google');
    vi.unstubAllEnvs();
  });
});
