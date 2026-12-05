import { describe, expect, it } from 'vitest';
import { legalMatrix, legalRolesOf } from './roles';

describe('legal roles', () => {
  it('reads the role off the rights a person holds', () => {
    expect(legalRolesOf({ rights: [], departments: ['SAL'], systemAdmin: false, signer: false })).toEqual(['NDV']);
    expect(legalRolesOf({ rights: ['legal.view', 'legal.review'], departments: ['ADM'], systemAdmin: false, signer: false })).toEqual(['NDV', 'PCCV']);
    expect(legalRolesOf({ rights: ['legal.advice', 'legal.review', 'system.positions'], departments: ['ADM'], systemAdmin: false, signer: true })).toEqual(['NDV', 'NKY', 'PCTP', 'QTHT']);
    expect(legalRolesOf({ rights: ['legal.view'], departments: ['BOD'], systemAdmin: true, signer: false })).toEqual(['LD', 'NDV', 'QTHT']);
  });

  it('gives every group a reader and orders letters X N K D', () => {
    const m = legalMatrix();
    for (const g of m.groups) expect(m.rights.some((r) => r.group === g.code && r.letters.includes('X'))).toBe(true);
    for (const r of m.rights) expect(r.letters).toMatch(/^X?N?K?D?$/);
  });
});
