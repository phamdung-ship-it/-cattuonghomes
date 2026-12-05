'use client';

import { Toaster as Sonner } from 'sonner';

export { toast } from 'sonner';

export function Toaster() {
  return (
    <Sonner
      position="top-center"
      duration={3000}
      toastOptions={{ classNames: { toast: 'rounded-lg border border-border bg-card text-base text-navy shadow-pop', description: 'text-sm text-muted' } }}
    />
  );
}
