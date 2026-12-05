'use client';

import * as DialogPrimitive from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import type { CSSProperties, ReactNode } from 'react';
import { cn } from '../lib/cn';

export const Dialog = DialogPrimitive.Root;
export const DialogTrigger = DialogPrimitive.Trigger;
export const DialogClose = DialogPrimitive.Close;

const MODAL_WIDTH = { sm: 'max-w-sm', md: 'max-w-lg', lg: 'max-w-3xl', xl: 'max-w-7xl' };
const SHEET_WIDTH = { sm: 'sm:max-w-sm', md: 'sm:max-w-lg', lg: 'sm:max-w-3xl', xl: 'sm:max-w-7xl' };

interface PanelProps {
  title: string;
  description?: string;
  footer?: ReactNode;
  children?: ReactNode;
  size?: 'sm' | 'md' | 'lg' | 'xl';
}

function Head({ title, description }: Pick<PanelProps, 'title' | 'description'>) {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-border px-5 py-4">
      <div className="min-w-0">
        <DialogPrimitive.Title className="text-lg font-semibold text-navy">{title}</DialogPrimitive.Title>
        {description ? (
          <DialogPrimitive.Description className="mt-1 text-sm text-muted">{description}</DialogPrimitive.Description>
        ) : (
          <DialogPrimitive.Description className="sr-only">{title}</DialogPrimitive.Description>
        )}
      </div>
      <DialogPrimitive.Close className="-mr-1 rounded-md p-1.5 text-muted hover:bg-surface-2 hover:text-navy" aria-label="Đóng">
        <X className="size-4" />
      </DialogPrimitive.Close>
    </div>
  );
}

function Overlay() {
  return <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-overlay data-[state=open]:animate-[ct-fade_150ms_ease-out]" />;
}

/** Centred modal: confirmations and short forms (up to ~5 fields). */
export function DialogContent({ title, description, footer, children, size = 'md' }: PanelProps) {
  return (
    <DialogPrimitive.Portal>
      <Overlay />
      <DialogPrimitive.Content
        className={cn(
          'fixed left-1/2 top-1/2 z-50 flex max-h-[90vh] w-[calc(100%-32px)] -translate-x-1/2 -translate-y-1/2 flex-col rounded-lg bg-card shadow-pop outline-none',
          'data-[state=open]:animate-[ct-pop_180ms_ease-out]',
          MODAL_WIDTH[size],
        )}
      >
        <Head title={title} description={description} />
        {children && <div className="overflow-y-auto px-5 py-4">{children}</div>}
        {footer && <div className="flex justify-end gap-2 border-t border-border px-5 py-3">{footer}</div>}
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}

/** Panel from the right: a record's details, or a long form, while the list stays in view. */
export function SheetContent({ title, description, footer, children, size = 'md' }: PanelProps) {
  return (
    <DialogPrimitive.Portal>
      <Overlay />
      <DialogPrimitive.Content
        // Opened by clicking a row: putting focus on the close button would draw its ring for no reason.
        onOpenAutoFocus={(e) => e.preventDefault()}
        className={cn(
          'fixed inset-y-0 right-0 z-50 flex w-full flex-col bg-card shadow-pop outline-none',
          'data-[state=open]:animate-[ct-slide-in_240ms_cubic-bezier(0.33,1,0.68,1)]',
          SHEET_WIDTH[size],
        )}
      >
        <Head title={title} description={description} />
        <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {footer && <div className="flex justify-end gap-2 border-t border-border px-5 py-3">{footer}</div>}
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}

/**
 * The right panel without the standard head and body, for a panel that lays itself out (the chat): same overlay,
 * page scroll lock, Esc and focus handling as SheetContent. `title` is for screen readers.
 */
export function SheetFrame({ title, className, style, children }: { title: string; className?: string; style?: CSSProperties; children: ReactNode }) {
  return (
    <DialogPrimitive.Portal>
      <Overlay />
      <DialogPrimitive.Content
        onOpenAutoFocus={(e) => e.preventDefault()}
        style={style}
        className={cn('fixed inset-y-0 right-0 z-50 flex w-full flex-col bg-card shadow-pop outline-none data-[state=open]:animate-[ct-slide-in_240ms_cubic-bezier(0.33,1,0.68,1)]', className)}
      >
        <DialogPrimitive.Title className="sr-only">{title}</DialogPrimitive.Title>
        <DialogPrimitive.Description className="sr-only">{title}</DialogPrimitive.Description>
        {children}
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}

export { Dialog as Sheet, DialogTrigger as SheetTrigger, DialogClose as SheetClose };
