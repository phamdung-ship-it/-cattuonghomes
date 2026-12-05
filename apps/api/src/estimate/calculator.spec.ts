import architecture from './fixtures/g8-architecture-1.2b.json';
import structure from './fixtures/g8-structure-1.2a.json';
import { calculate, excelRound, type Rate } from './calculator';

interface Fixture {
  sections: { name: string; thkp: { rates: Record<string, number>; VL: number; NC: number; M: number; T: number; C: number; LT: number; TT: number; GT: number; TL: number; G: number; GTGT: number; Gxd: number } }[];
  lines: { section: string; code: string; name: string; unit: string; qty: number; vl: number; nc: number; m: number; amount_vl: number; amount_nc: number; amount_m: number }[];
}

/** The nhà A workbook priced every line from G8's unit prices; its rates are the THKP sheet's. */
function run(f: Fixture) {
  const r = f.sections[0]!.thkp.rates;
  const rates: Rate[] = [
    { rate_type: 'CHI_PHI_CHUNG', base_code: 'T', rate_value: r.C! * 100 }, { rate_type: 'NHA_TAM', base_code: 'T', rate_value: r.LT! * 100 },
    { rate_type: 'KL_KHONG_XD', base_code: 'T', rate_value: r.TT! * 100 }, { rate_type: 'TNCTTT', base_code: 'T_GT', rate_value: r.TL! * 100 },
    { rate_type: 'GTGT', base_code: 'G', rate_value: r.GTGT! * 100 }, { rate_type: 'LAM_TRON_TONG', rate_value: -3, value_unit: 'EXPONENT' },
  ];
  return calculate({
    lib: { norms: [], prices: [], rates },
    sections: f.sections.map((s) => ({ name: s.name, lines: f.lines.filter((l) => l.section === s.name).map((l) => ({ name: l.name, unit: l.unit, quantity: l.qty, direct_prices: { vl: l.vl, nc: l.nc, m: l.m } })) })),
  });
}

describe('G8 calculator (golden figures of nhà A)', () => {
  it.each([['1.2b Kiến trúc', architecture as Fixture, 26_283_623_833], ['1.2a Kết cấu', structure as Fixture, 23_029_638_621]])('%s matches the workbook to the đồng', (_n, f, before) => {
    const out = run(f);
    expect(out.status).toBe('OK');
    out.sections.forEach((s, i) => {
      const g = f.sections[i]!.thkp;
      expect([s.vl, s.nc, s.m, s.t, s.overhead, s.temp_site, s.unmeasured, s.indirect, s.taxable_income, s.before_tax, s.vat, s.after_tax]).toEqual([g.VL, g.NC, g.M, g.T, g.C, g.LT, g.TT, g.GT, g.TL, g.G, g.GTGT, g.Gxd]);
    });
    expect(out.total!.before_tax).toBe(before);
    const line = f.lines[0]!;
    expect(out.sections[0]!.lines[0]!.amount).toMatchObject({ vl: line.amount_vl, nc: line.amount_nc, m: line.amount_m });
  });

  it('rounds like Excel, half away from zero on 15 significant digits', () => {
    expect(excelRound(2.5)).toBe(3);
    expect(excelRound(-2.5)).toBe(-3);
    expect(excelRound(1.005, 2)).toBe(1.01);
    expect(excelRound(26_283_623_833, -3)).toBe(26_283_624_000);
  });

  it('prices a line from its norm and blocks on a missing price', () => {
    const lib = {
      norms: [{ code: 'AF.1', unit: 'm3', other_material_pct: 2, consumption: [{ resource_code: 'XM', quantity: 0.3 }, { resource_code: 'N1', quantity: 1.5 }] }],
      prices: [{ code: 'XM', type: 'VL' as const, price: 1_500_000.04, freight: 20_000 }, { code: 'N1', type: 'NC' as const, price: 300_000 }],
      rates: [{ rate_type: 'CHI_PHI_CHUNG' as const, rate_value: 5.8 }, { rate_type: 'NHA_TAM' as const, rate_value: 0.9 }, { rate_type: 'KL_KHONG_XD' as const, rate_value: 2.5 }, { rate_type: 'TNCTTT' as const, base_code: 'T_GT' as const, rate_value: 5.5 }, { rate_type: 'GTGT' as const, base_code: 'G' as const, rate_value: 10 }],
    };
    const ok = calculate({ lib, sections: [{ name: 'A', lines: [{ code: 'AF.1', quantity: 10 }] }] });
    expect(ok.sections[0]!.lines[0]!.unit_price).toMatchObject({ vl: 465_120, nc: 450_000 });
    const blocked = calculate({ lib: { ...lib, prices: lib.prices.slice(1) }, sections: [{ name: 'A', lines: [{ code: 'AF.1', quantity: 10 }] }] });
    expect(blocked).toMatchObject({ status: 'BLOCKED', total: null, missing_prices: [{ resource_code: 'XM', line_count: 1 }] });
  });
});
