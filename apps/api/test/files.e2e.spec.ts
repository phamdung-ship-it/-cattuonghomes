import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();
const dir = mkdtempSync(join(tmpdir(), 'files-'));
process.env.FILES_DIR = dir;
afterAll(() => rmSync(dir, { recursive: true, force: true }));

async function project() {
  await ctx.prisma.project.create({ data: { code: '07', name: 'CTS' } });
}

describe('attachments', () => {
  it('keeps versions of a document, downloads by name, and hides it on delete', async () => {
    await project();
    const { cookie } = await signInAs('pmo', ['HOME-PMO-01']);
    const v1 = await http().post('/files').set('Cookie', cookie).field('ownerType', 'project').field('ownerId', '07')
      .attach('file', Buffer.from('ban 1'), 'Quyết định đầu tư.pdf').expect(201);
    expect(v1.body).toMatchObject({ name: 'Quyết định đầu tư.pdf', version: 1 });
    const v2 = await http().post('/files').set('Cookie', cookie).field('ownerType', 'project').field('ownerId', '07').field('documentId', v1.body.documentId)
      .attach('file', Buffer.from('ban 2 sua'), 'Quyết định đầu tư (sửa).pdf').expect(201);
    expect(v2.body.version).toBe(2);

    const list = await http().get('/files?ownerType=project&ownerId=07').set('Cookie', cookie).expect(200);
    expect(list.body.items.map((f: { id: string }) => f.id)).toEqual([v2.body.id]);
    const versions = await http().get(`/files/${v2.body.id}/versions`).set('Cookie', cookie).expect(200);
    expect(versions.body.map((f: { version: number }) => f.version)).toEqual([2, 1]);

    const reader = await signInAs('ketoan', ['HOME-FIN-02']);
    const got = await http().get(`/files/${v1.body.id}/download`).set('Cookie', reader.cookie).buffer(true).parse((res, cb) => {
      const parts: Buffer[] = [];
      res.on('data', (c: Buffer) => parts.push(c)).on('end', () => cb(null, Buffer.concat(parts)));
    }).expect(200);
    expect(got.body.toString()).toBe('ban 1');
    expect(got.headers['content-disposition']).toContain(encodeURIComponent('Quyết định đầu tư.pdf'));

    await http().delete(`/files/${v1.body.id}`).set('Cookie', reader.cookie).expect(403);
    await http().delete(`/files/${v1.body.id}`).set('Cookie', cookie).expect(200);
    expect((await http().get('/files?ownerType=project&ownerId=07').set('Cookie', cookie).expect(200)).body.total).toBe(0);
    await http().get(`/files/${v2.body.id}/download`).set('Cookie', cookie).expect(404);
  });

  it('answers 404 with a reason when the stored bytes are gone', async () => {
    await project();
    const { cookie } = await signInAs('pmo', ['HOME-PMO-01']);
    const f = await http().post('/files').set('Cookie', cookie).field('ownerType', 'project').field('ownerId', '07')
      .attach('file', Buffer.from('x'), 'Mất.pdf').expect(201);
    const { storageKey } = await ctx.prisma.storedFile.findUniqueOrThrow({ where: { id: f.body.id } });
    rmSync(join(dir, storageKey.slice(0, 2), storageKey));
    const res = await http().get(`/files/${f.body.id}/download?inline=1`).set('Cookie', cookie).expect(404);
    expect(res.body.message).toContain('không còn trên máy chủ');
  });

  it('refuses programs, unknown places and people without the right', async () => {
    await project();
    const pmo = await signInAs('pmo', ['HOME-PMO-01']);
    await http().post('/files').set('Cookie', pmo.cookie).field('ownerType', 'project').field('ownerId', '07').attach('file', Buffer.from('x'), 'setup.exe').expect(400);
    await http().post('/files').set('Cookie', pmo.cookie).field('ownerType', 'project').field('ownerId', '99').attach('file', Buffer.from('x'), 'a.pdf').expect(404);
    await http().post('/files').set('Cookie', pmo.cookie).field('ownerType', 'user').field('ownerId', '07').attach('file', Buffer.from('x'), 'a.pdf').expect(400);
    const fin = await signInAs('ketoan', ['HOME-FIN-02']);
    await http().post('/files').set('Cookie', fin.cookie).field('ownerType', 'project').field('ownerId', '07').attach('file', Buffer.from('x'), 'a.pdf').expect(403);
  });
});
