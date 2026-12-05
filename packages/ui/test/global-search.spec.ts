import { describe, expect, it } from 'vitest';
import { featureResults } from '../src/global-search';
import type { AppModule } from '../src/mega-menu';

const mod = (key: string, title: string, items: { href: string; label: string }[], soon = false): AppModule =>
  ({ key, title, desc: '', icon: null, tone: 'info', group: 'Phân hệ', items, soon });

describe('featureResults', () => {
  const modules = [
    mod('pm', 'Quản lý dự án', [{ href: '/goi-thau', label: 'Gói thầu' }, { href: '/du-an', label: 'Dự án' }]),
    mod('system', 'Quản trị hệ thống', [{ href: '/ma-tran-duyet', label: 'Ma trận phê duyệt' }]),
    mod('sales', 'Bán hàng', [{ href: '/gio-hang', label: 'Giỏ hàng' }], true),
  ];

  it('matches without accents and puts a label that starts with the word first', () => {
    expect(featureResults(modules, 'phe duyet').map((r) => r.href)).toEqual(['/ma-tran-duyet']);
    expect(featureResults(modules, 'du an').map((r) => r.href)).toEqual(['/du-an', '/goi-thau']);
  });

  it('never offers a module that is not built yet', () => {
    expect(featureResults(modules, 'gio hang')).toEqual([]);
  });
});
