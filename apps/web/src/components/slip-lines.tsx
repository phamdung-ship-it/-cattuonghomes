import { formatMoney } from '@home/ui';
import type { PayLine } from '@/lib/payroll';

/** The lines of one payslip, totals in bold. */
export function SlipLines({ lines }: { lines: PayLine[] }) {
  return (
    <table className="w-full text-sm">
      <tbody>
        {lines.map((l, i) => {
          const total = l.key === 'gross' || l.key === 'net';
          return (
            <tr key={i} className={total ? 'border-t border-border font-semibold text-navy' : ''}>
              <td className="py-1.5 pr-3">{l.label}{l.note && <div className="text-xs text-muted">{l.note}</div>}</td>
              <td className="py-1.5 text-right tabular-nums">{formatMoney(l.amount)}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
