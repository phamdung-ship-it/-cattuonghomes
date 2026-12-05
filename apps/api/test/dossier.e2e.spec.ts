import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();
const dir = mkdtempSync(join(tmpdir(), 'dossier-'));
process.env.FILES_DIR = dir;
afterAll(() => rmSync(dir, { recursive: true, force: true }));

interface Folder { id: string; parentId: string | null; code: string | null; name: string; adds: string | null; fixed: boolean; files: number; private: boolean }
const child = (all: Folder[], parent: Folder | null, name: string) => all.find((f) => f.parentId === (parent?.id ?? null) && f.name === name)!;
const kids = (all: Folder[], parent: Folder) => all.filter((f) => f.parentId === parent.id).map((f) => `${f.code ?? ''} ${f.name}`.trim());
// Two-digit codes repeat inside every lot (01–09), so those are looked up among the top groups only.
const byCode = (all: Folder[], code: string) => all.find((f) => f.code === code && (code.length > 2 || !f.parentId))!;

describe('project records (cây thư mục hồ sơ, phương án 3)', () => {
  it('lays the numbered tree down once, adds lots and contracts, and keeps the filing rules', async () => {
    await ctx.prisma.project.create({ data: { code: '08', name: 'Đại Hưng Phát', search: '08', t1On: new Date('2026-12-01') } });
    await ctx.prisma.work.create({ data: { code: '08.01', projectCode: '08', name: 'NOXH-01' } });
    await ctx.prisma.work.create({ data: { code: '08.09', projectCode: '08', name: 'Hạ tầng kỹ thuật' } });
    const { cookie: pmo } = await signInAs('pmo', ['HOME-PMO-01']);
    const { cookie: qs } = await signInAs('qs', ['HOME-PMO-04']);
    const { cookie: sales } = await signInAs('kinhdoanh', ['HOME-SAL-01']);
    const { cookie: ic } = await signInAs('ksnb', ['HOME-IC-01']);
    const upload = (cookie: string, folder: Folder, name: string) =>
      http().post('/files').set('Cookie', cookie).field('ownerType', 'dossier').field('ownerId', folder.id).attach('file', Buffer.from(name), name);
    const load = async () => (await http().get('/dossier/08').set('Cookie', pmo).expect(200)).body;

    // Two first visits at once still give one tree.
    const [a] = await Promise.all([http().get('/dossier/08').set('Cookie', pmo).expect(200), http().get('/dossier/08').set('Cookie', ic).expect(200)]);
    let all: Folder[] = a.body.folders;
    expect(all.filter((f) => !f.parentId).map((f) => `${f.code} ${f.name}`)).toEqual([
      '00 Hộp nạp', '01 Pháp lý dự án', '02 Thiết kế và quy hoạch', '03 Bồi thường, hỗ trợ, tái định cư', '04 Xây dựng', '05 Tư vấn, quản lý dự án, chi phí khác', '06 Văn bản đi đến, báo cáo', '07 Tài chính kế toán', '90 Hết hiệu lực', '99 Rác',
    ]);
    expect(await ctx.prisma.dossierFolder.count({ where: { projectCode: '08' } })).toBe(all.length);
    expect(kids(all, child(all, null, 'Pháp lý dự án'))).toEqual(['01.1 Chuẩn bị đầu tư', '01.2 Thực hiện đầu tư', '01.3 Kết thúc đầu tư']);
    const build = child(all, null, 'Xây dựng');
    expect(kids(all, build)).toEqual(['04.1 NOXH-01', '04.2 Hạ tầng kỹ thuật']);
    await http().get('/dossier/08').set('Cookie', sales).expect(403);

    const works = child(all, child(all, build, 'NOXH-01'), 'Chi phí xây dựng');
    const lot = await http().post('/dossier/08/folders').set('Cookie', pmo).send({ parentId: works.id, name: 'G01 - Thi công NOXH-01' }).expect(201);
    await http().post('/dossier/08/folders').set('Cookie', pmo).send({ parentId: works.id, name: 'G01 - Thi công NOXH-01' }).expect(409);
    await http().post('/dossier/08/folders').set('Cookie', ic).send({ parentId: works.id, name: 'G02' }).expect(403);
    const legal = child(all, null, 'Pháp lý dự án');
    await http().post('/dossier/08/folders').set('Cookie', pmo).send({ parentId: legal.id, name: 'Thêm' }).expect(400);
    await http().patch(`/dossier/folders/${legal.id}`).set('Cookie', pmo).send({ name: 'Đổi' }).expect(400);
    const consult = await http().post('/dossier/08/folders').set('Cookie', pmo).send({ parentId: byCode(all, '05.1').id, name: '01/2026/HĐTV - Thẩm tra BVTC' }).expect(201);
    const parcel = await http().post('/dossier/08/folders').set('Cookie', pmo).send({ parentId: byCode(all, '03.3').id, name: 'T19-0492' }).expect(201);

    all = (await load()).folders;
    const added = all.find((f) => f.id === lot.body.id)!;
    expect(added.fixed).toBe(false);
    expect(kids(all, added)).toEqual(['01 Pháp lý nội bộ', '02 Dự toán', '03 Hồ sơ yêu cầu', '04 Hồ sơ đề xuất', '05 Hợp đồng và phụ lục', '06 Quản lý chất lượng', '07 Thanh quyết toán', '08 Chi thanh toán', '09 Bản vẽ hoàn công']);
    expect(kids(all, all.find((f) => f.id === consult.body.id)!)).toHaveLength(6);
    const plot = all.find((f) => f.id === parcel.body.id)!;
    expect(kids(all, plot)).toEqual([]);
    expect(plot.private).toBe(true);
    const contract = child(all, added, 'Hợp đồng và phụ lục');

    // Files only in last-level folders, never archives.
    await upload(pmo, legal, 'QD.pdf').expect(400);
    await upload(pmo, contract, 'ho-so.zip').expect(400);
    const file = await upload(pmo, contract, 'HĐ thi công G01.pdf').expect(201);
    await upload(ic, contract, 'x.pdf').expect(403);
    expect((await load()).folders.find((f: Folder) => f.id === contract.id).files).toBe(1);
    await http().get(`/files/${file.body.id}/download`).set('Cookie', ic).expect(200);
    await http().get(`/files/${file.body.id}/download`).set('Cookie', sales).expect(403);

    // Households' papers: only seats given the private right open them.
    const household = await upload(pmo, plot, 'Ho-so-thua-492.pdf').expect(201);
    await upload(qs, plot, 'x.pdf').expect(403);
    await http().get('/files').query({ ownerType: 'dossier', ownerId: plot.id }).set('Cookie', ic).expect(403);
    await http().get(`/files/${household.body.id}/download`).set('Cookie', qs).expect(403);
    await http().get(`/files/${household.body.id}/download`).set('Cookie', pmo).expect(200);

    // The inbox: new papers wait there, are counted late after five working days, and are filed by moving them.
    const inbox = byCode(all, '00');
    const fresh = await upload(qs, inbox, 'Cong-van-den.pdf').expect(201);
    await ctx.prisma.storedFile.update({ where: { id: fresh.body.id }, data: { createdAt: new Date(Date.now() - 20 * 86_400_000) } });
    expect((await load()).inbox).toEqual({ files: 1, overdue: 1 });
    await http().post(`/dossier/files/${fresh.body.documentId}/move`).set('Cookie', qs).send({ folderId: legal.id }).expect(400);
    await http().post(`/dossier/files/${fresh.body.documentId}/move`).set('Cookie', qs).send({ folderId: plot.id }).expect(403);
    await http().post(`/dossier/files/${fresh.body.documentId}/move`).set('Cookie', ic).send({ folderId: byCode(all, '06.1').id }).expect(403);
    await http().post(`/dossier/files/${fresh.body.documentId}/move`).set('Cookie', qs).send({ folderId: byCode(all, '06.1').id }).expect(200);
    expect((await load()).inbox).toEqual({ files: 0, overdue: 0 });
    await http().post(`/dossier/files/${file.body.documentId}/move`).set('Cookie', qs).send({ folderId: byCode(all, '90').id }).expect(200);

    await http().delete(`/dossier/folders/${plot.id}`).set('Cookie', pmo).expect(409);
    await http().delete(`/files/${household.body.id}`).set('Cookie', pmo).expect(200);
    await http().patch(`/dossier/folders/${added.id}`).set('Cookie', pmo).send({ name: 'G01 - Thi công nhà NOXH-01' }).expect(200);
    await http().delete(`/dossier/folders/${added.id}`).set('Cookie', pmo).expect(200);
    expect(await ctx.prisma.dossierFolder.count({ where: { parentId: added.id } })).toBe(0);
  });
  it('gives every consultancy contract its own folder under 05.1, once', async () => {
    await ctx.prisma.project.create({ data: { code: '07', name: 'Cát Tường Smart', search: '07', t1On: new Date('2026-12-01') } });
    const { cookie: pmo } = await signInAs('pmo2', ['HOME-PMO-01']);
    const consult = (number: string | null, name: string) => ctx.prisma.contract.create({ data: { projectCode: '07', number, name, contractor: 'Tư vấn A', value: '100000000', status: 'ACTIVE', kind: 'CONSULTING' } });
    await consult('01/2026/HĐTV', 'Thẩm tra BVTC');
    await consult(null, 'Thẩm định giá bán');
    await ctx.prisma.contract.create({ data: { projectCode: '07', number: 'HĐ-G01', name: 'Thi công', contractor: 'Nhà thầu B', value: '1000000000', status: 'ACTIVE', kind: 'CONSTRUCTION' } });
    const load = async (): Promise<Folder[]> => (await http().get('/dossier/07').set('Cookie', pmo).expect(200)).body.folders;
    let all = await load();
    const jobs = byCode(all, '05.1');
    expect(kids(all, jobs)).toEqual(['01/2026/HĐTV - Thẩm tra BVTC']);
    expect(kids(all, child(all, jobs, '01/2026/HĐTV - Thẩm tra BVTC'))).toHaveLength(6);

    // A contract signed later gets its folder; one already filed by hand under its number is not doubled.
    await http().post('/dossier/07/folders').set('Cookie', pmo).send({ parentId: jobs.id, name: '02/2026/HĐTV' }).expect(201);
    await consult('02/2026/HĐTV', 'Giám sát');
    await consult('03/2026/HĐTV', 'Khảo sát');
    all = await load();
    expect(kids(all, byCode(all, '05.1')).sort()).toEqual(['01/2026/HĐTV - Thẩm tra BVTC', '02/2026/HĐTV', '03/2026/HĐTV - Khảo sát']);
  });
});
