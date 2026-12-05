import { describe, expect, it } from 'vitest';
import { fitColumns, type FitColumn } from './fit-columns';

const col = (id: string, text: boolean, natural: number, keep = false, header = 40): FitColumn => ({ id, text, natural, header, keep });

describe('fitColumns', () => {
  it('gives text its natural width when there is room', () => {
    const fit = fitColumns([col('code', false, 80, true), col('name', true, 200, true)], 1000, 24);
    expect(fit).toEqual({ widths: { name: 200 }, hidden: [], fits: true });
  });

  it('shrinks text between floor and cap before hiding anything', () => {
    const fit = fitColumns([col('a', true, 400, true), col('b', true, 400), col('n', false, 100)], 24 * 3 + 100 + 300, 24, 100, 360);
    expect(fit.hidden).toEqual([]);
    expect(fit.widths.a! + fit.widths.b!).toBeLessThanOrEqual(300);
    expect(fit.widths.a).toBeGreaterThanOrEqual(100);
  });

  it('hides the rightmost column that may go, never a kept one', () => {
    const fit = fitColumns([col('name', true, 300, true), col('by', true, 120), col('status', false, 100, true), col('note', true, 200)], 24 * 2 + 100 + 150, 24, 96);
    expect(fit.hidden).toEqual(['note', 'by']);
    expect(fit.widths.name).toBe(150);
  });

  it('never cuts a column narrower than its header', () => {
    const fit = fitColumns([col('a', true, 300, true, 150)], 100, 0, 96);
    expect(fit.widths.a).toBe(150);
  });

  it('says when even the kept columns do not fit', () => {
    expect(fitColumns([col('a', false, 500, true)], 300, 0).fits).toBe(false);
  });

  it('holds the main text at its own floor', () => {
    const fit = fitColumns([col('main', true, 400, true), col('other', true, 400, true)], 400, 0, 96);
    expect(fit.widths.main).toBeGreaterThanOrEqual(96);
    const held = fitColumns([{ ...col('main', true, 400, true), floor: 200 }, col('other', true, 400, true)], 300, 0, 96);
    expect(held.widths.main).toBeGreaterThanOrEqual(200);
  });
});

describe('fitColumns with a header wider than its values', () => {
  // The bank account list on 03/12/2026: «Dự án» holds 06, 07, — under a wider header, beside text cut at the cap.
  it('never lays text out wider than the room, nor a column narrower than its header', () => {
    const cols = [col('bank', true, 120, true, 80), col('number', false, 110, true, 100), col('entity', true, 300, false, 70), col('project', true, 16, false, 45)];
    for (const room of [700, 958, 1400, 2600]) {
      const fit = fitColumns(cols, room, 24, 96, 360);
      const used = Object.values(fit.widths).reduce((s, w) => s + w, 0) + 110 + 24 * 4;
      expect(used).toBeLessThanOrEqual(room);
      expect(fit.widths.project).toBeGreaterThanOrEqual(45);
      expect(fit.widths.project).toBeLessThan(100);
    }
  });

  it('gives spare room only to text that was cut at the cap', () => {
    const fit = fitColumns([col('long', true, 900, true, 60), col('short', true, 10, true, 50)], 2000, 24, 96, 360);
    expect(fit.widths).toEqual({ long: 900, short: 50 });
  });
});
