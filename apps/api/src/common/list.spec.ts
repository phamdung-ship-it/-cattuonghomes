import { pageArgs } from './list';

describe('pageArgs', () => {
  it('caps the page size so no screen can pull a whole table', () => {
    expect(pageArgs({ size: '100000' }, ['name'], 'name:asc').take).toBe(100);
    expect(pageArgs({ size: '0' }, ['name'], 'name:asc').take).toBe(20);
    expect(pageArgs({ page: '-3', size: 'abc' }, ['name'], 'name:asc')).toMatchObject({ skip: 0, take: 20 });
    expect(pageArgs({ page: '2', size: '50' }, ['name'], 'name:asc')).toMatchObject({ skip: 100, take: 50 });
  });

  it('sorts only by allowed fields', () => {
    expect(pageArgs({ sort: 'name:desc' }, ['name'], 'code:asc').orderBy).toEqual([{ name: 'desc' }, { id: 'asc' }]);
    expect(pageArgs({ sort: 'passwordHash:asc' }, ['name'], 'code:asc').orderBy).toEqual([{ code: 'asc' }, { id: 'asc' }]);
  });

  it('keeps empty values last for a field that may be empty', () => {
    expect(pageArgs({ sort: 'budget:desc' }, ['budget?'], 'code:asc').orderBy).toEqual([{ budget: { sort: 'desc', nulls: 'last' } }, { id: 'asc' }]);
  });

  it('sorts by a relation and breaks ties by code', () => {
    expect(pageArgs({}, ['project.stage'], 'project.stage:asc', 'code').orderBy).toEqual([{ project: { stage: 'asc' } }, { code: 'asc' }]);
    expect(pageArgs({ sort: 'code:desc' }, ['code'], 'code:asc', 'code').orderBy).toEqual({ code: 'desc' });
  });
});
