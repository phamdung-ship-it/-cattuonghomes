import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Tables read as noisy and faint (03/12/2026): their text and headers must stay well clear of WCAG AA in both tones.
const css = readFileSync(new URL('../../../../packages/ui/src/theme.css', import.meta.url), 'utf8');
const tone = (selector: string) => {
  const block = css.slice(css.indexOf(selector)).split('}')[0]!;
  return (name: string) => block.match(new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6})`))?.[1] ?? '';
};
const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
const ratio = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
};

describe.each([[':root {'], [":root[data-theme='dark'] {"]])('table colours in %s', (selector) => {
  const v = tone(selector);
  it('header text on the header band', () => expect(ratio(v('on-table-head'), v('table-head'))).toBeGreaterThanOrEqual(7));
  it('body text on a plain and a zebra row', () => {
    expect(ratio(v('text'), v('card'))).toBeGreaterThanOrEqual(7);
    expect(ratio(v('text'), v('surface'))).toBeGreaterThanOrEqual(7);
  });
  it('primary button label on its fill', () => expect(ratio(v('on-primary'), v('blue'))).toBeGreaterThanOrEqual(4.5));
  it('secondary lines inside cells (muted lifted to text-2)', () => expect(ratio(v('text-2'), v('surface'))).toBeGreaterThanOrEqual(4.5));
});

describe('primary button', () => {
  // The pale rose gradient with dark text read as a locked button on every screen (03/12/2026).
  const button = readFileSync(new URL('../../../../packages/ui/src/components/button.tsx', import.meta.url), 'utf8');
  const primary = button.match(/primary: '([^']+)'/)?.[1] ?? '';
  it('is a solid fill, greyed when disabled', () => {
    expect(primary).toContain('bg-primary ');
    expect(primary).not.toContain('grad');
    expect(primary).toMatch(/disabled:bg-surface-2/);
  });
});
