import { randomUUID } from 'node:crypto';
import { useApp } from './harness';

const { ctx, http, signInAs } = useApp();

describe('tracing a value to its paper (TL-05)', () => {
  it('names the paper, the page of each field, who confirmed it and what was corrected', async () => {
    const { cookie, user } = await signInAs('qs', ['HOME-PMO-04']);
    await ctx.prisma.project.create({ data: { code: '12', name: 'Hồng Lĩnh', search: 'hong linh' } });
    const documentId = randomUUID();
    await ctx.prisma.storedFile.create({ data: { ownerType: 'dossier', ownerId: randomUUID(), documentId, version: 1, name: 'HD-01.pdf', mime: 'application/pdf', size: 1, sha256: 'x', storageKey: randomUUID(), uploadedById: user.id } });
    await ctx.prisma.intakeItem.create({ data: { projectCode: '12', documentId, status: 'FILED', result: { fields: [{ key: 'value', value: '1000000000', confidence: 0.92, page: 3 }, { key: 'contractor', value: 'Nhà thầu A', confidence: 0.6, page: 1 }] }, corrections: { contractor: 'Nhà thầu A (đã sửa)' }, confirmedById: user.id, confirmedAt: new Date() } });
    const contract = await ctx.prisma.contract.create({ data: { projectCode: '12', number: 'HĐ-01', name: 'Thi công', contractor: 'Nhà thầu A', value: '1000000000', status: 'ACTIVE', sourceDocumentId: documentId } });

    const t = (await http().get(`/trace?owner=contract&id=${contract.id}`).set('Cookie', cookie).expect(200)).body;
    expect(t.source).toMatchObject({ name: 'HD-01.pdf', confirmedBy: user.fullName });
    expect(t.source.fields.map((f: { key: string; page: number; corrected: boolean }) => [f.key, f.page, f.corrected])).toEqual([['value', 3, false], ['contractor', 1, true]]);
    await http().get('/trace?owner=risk&id=x').set('Cookie', cookie).expect(400);
  });
});
