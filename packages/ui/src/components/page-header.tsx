'use client';

import { createContext, useContext, type ComponentType, type ReactNode } from 'react';

/** Something the app adds after every page's own actions (a «Khác» menu of related screens); renders nothing when unset. */
export const PageHeaderExtra = createContext<ComponentType | null>(null);

export function PageHeader({ title, description, actions }: { title: string; description?: ReactNode; actions?: ReactNode }) {
  const Extra = useContext(PageHeaderExtra);
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-2xl font-bold text-navy">{title}</h1>
        {description && <p className="mt-1 text-base text-text-2">{description}</p>}
      </div>
      {(actions || Extra) && <div className="flex flex-wrap items-center gap-2 print:hidden">{actions}{Extra && <Extra />}</div>}
    </div>
  );
}
