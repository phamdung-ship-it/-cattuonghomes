import { contractKind, load, sameName, type HtqtStaff } from '../scripts/load-htqt-staff';
import { useApp } from './harness';

const { ctx, createUser } = useApp();

const blank = { position: null, birthDate: null, gender: null, idNumber: null, idIssuedOn: null, idIssuedBy: null, phone: null, email: null, address: null, joinedOn: null, leftOn: null, socialInsuranceNo: null, note: null };
const data: HtqtStaff = {
  entities: [{ id: 'MAU_A', taxCode: '0100000001' }, { id: 'MAU_X', taxCode: '0199999999' }],
  employees: [
    { ...blank, id: 'e1', code: 'NV0901', fullName: 'Trần Văn Mẫu', entityId: 'MAU_A', department: 'HOME-KD', position: 'Chuyên viên', status: 'ACTIVE', gender: 'Nam', idNumber: '001', joinedOn: '2024-05-02', phone: '0900000001' },
    { ...blank, id: 'e2', code: 'NV0902', fullName: 'Lê Thị Huyên', entityId: 'MAU_A', department: 'HOME-QLDA', position: 'Chuyên viên', status: 'ACTIVE' },
    { ...blank, id: 'e3', code: 'NV0903', fullName: 'Phạm Thị Thử', entityId: 'MAU_X', department: 'HOME-HCNS', position: 'Trưởng phòng', status: 'LEFT' },
  ],
  contracts: [
    { id: 'c1', employeeId: 'e1', number: 'HĐ-01', kind: 'FIXED_TERM', startsOn: '2024-05-02', endsOn: '2025-05-01', entityId: 'MAU_A', note: null, closedAt: null, closeReason: null },
    { id: 'c2', employeeId: 'e3', number: 'HĐ-02', kind: 'INDEFINITE', startsOn: null, endsOn: null, entityId: null, note: null, closedAt: null, closeReason: null },
  ],
};

describe('moving the Khối staff out of HTQT', () => {
  it('keeps accents when matching names and reads contract kinds', () => {
    expect(sameName(' Lê  Thị Huyên ')).toBe(sameName('lê thị huyên'));
    expect(sameName('Lê Thị Huyên')).not.toBe(sameName('Lê Thị Huyền'));
    expect([contractKind('FIXED_TERM'), contractKind('PROBATION'), contractKind('INDEFINITE'), contractKind('X')]).toEqual(['FIXED', 'PROBATION', 'INDEFINITE', 'SERVICE']);
  });

  it('links a person to the account of the same name, keeps what was typed here, and adds nothing on a second run', async () => {
    await ctx.prisma.legalEntity.create({ data: { code: 'MA', name: 'Công ty Mẫu A', taxCode: '0100000001', search: 'ma' } });
    const tran = await createUser('kinhdoanh.09', { fullName: 'Trần Văn Mẫu', employeeCode: 'NV0901' });
    const huyen = await createUser('hcns.09', { fullName: 'Lê Thị Huyền' });
    await ctx.prisma.employeeRecord.create({ data: { userId: tran.id, address: 'Địa chỉ đã sửa' } });

    expect(await load(ctx.prisma, data, false)).toMatchObject({ 'staff matched to an account': 1, 'account created (password closed)': 2, 'labour contract': 1, 'labour contract skipped: person or start date': 1 });
    expect(await ctx.prisma.employeeRecord.count()).toBe(1);

    await load(ctx.prisma, data, true);
    const rec = await ctx.prisma.employeeRecord.findUniqueOrThrow({ where: { userId: tran.id } });
    expect(rec).toMatchObject({ address: 'Địa chỉ đã sửa', gender: 'Nam', idNumber: '001', joinedOn: new Date('2024-05-02') });
    expect(rec.note).toContain('HOME-KD');
    expect((await ctx.prisma.user.findUniqueOrThrow({ where: { id: tran.id } })).phone).toBe('0900000001');
    expect(await ctx.prisma.labourContract.findFirstOrThrow({ where: { userId: tran.id } })).toMatchObject({ kind: 'FIXED', number: 'HĐ-01', legalEntityCode: 'MA' });

    // «Huyên» is not «Huyền»: she gets her own account, closed until an administrator opens it; the one who left is closed.
    const made = await ctx.prisma.user.findMany({ where: { username: { in: ['nv0902', 'nv0903'] } }, orderBy: { username: 'asc' } });
    expect(made.map((u) => [u.fullName, u.status, u.mustChangePassword])).toEqual([['Lê Thị Huyên', 'ACTIVE', true], ['Phạm Thị Thử', 'DISABLED', true]]);
    expect(await ctx.prisma.employeeRecord.findUnique({ where: { userId: huyen.id } })).toBeNull();

    const again = await load(ctx.prisma, data, true);
    expect(again).toMatchObject({ 'staff already in': 3, 'labour contract already in': 1 });
    expect(again['labour contract']).toBeUndefined();
    expect(await ctx.prisma.user.count()).toBe(4);
    expect(await ctx.prisma.labourContract.count()).toBe(1);
  });
});
