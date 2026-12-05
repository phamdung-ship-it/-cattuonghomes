import type { HTMLAttributes, ReactNode } from 'react';
import { cn } from '../lib/cn';

/**
 * A list placed straight in a card, or in a padless CardContent so its rows run edge to edge, still keeps its search box
 * and buttons off the card's edge (03/12/2026: the search box sat on the border).
 */
const INSET = '[&>[data-table]]:p-4 [&_.p-0>[data-table]>[data-table-toolbar]]:px-4 [&_.p-0>[data-table]>[data-table-toolbar]]:pt-3 [&_.p-0>[data-table]>[data-table-box]]:rounded-none [&_.p-0>[data-table]>[data-table-box]]:border-x-0 [&_.p-0>[data-table]>[data-table-box]]:border-b-0 [&_.p-0>[data-table]>[data-table-box]]:shadow-none';

export function Card({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  // min-w-0: as a grid or flex item a card would otherwise grow to its widest table instead of letting the table scroll.
  return <div className={cn('min-w-0 rounded-lg border border-border bg-card shadow-card', INSET, className)} {...props} />;
}

export function CardHeader({ title, description, actions }: { title: string; description?: string; actions?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 border-b border-border px-4 py-3">
      <div className="min-w-0">
        <h3 className="truncate text-lg font-semibold text-navy">{title}</h3>
        {description && <p className="mt-0.5 text-sm text-muted">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
    </div>
  );
}

export function CardContent({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('p-4', className)} {...props} />;
}
