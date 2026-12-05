import { formatAgo, formatDateTime } from '../lib/format';

/** A recent moment read at a glance; the exact time shows on hover. */
export function Ago({ value }: { value: Date | string | null | undefined }) {
  if (!value) return <span className="text-muted">—</span>;
  return <time dateTime={typeof value === 'string' ? value : value.toISOString()} title={formatDateTime(value)}>{formatAgo(value)}</time>;
}
