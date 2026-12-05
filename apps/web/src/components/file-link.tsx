'use client';

import { cn, Sheet, SheetContent } from '@home/ui';
import { useState, type ReactNode } from 'react';
import { DocViewer } from './doc-viewer';

const VIEWABLE: Record<string, string> = { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' };

/** A paper's name that opens it beside the page; kinds the browser cannot draw (Word, Excel…) still download. */
export function FileLink({ id, name, className, children, page }: { id: string; name: string; className?: string; children?: ReactNode; page?: number }) {
  const [open, setOpen] = useState(false);
  const mime = VIEWABLE[name.split('.').pop()?.toLowerCase() ?? ''];
  const style = cn('text-left text-primary hover:underline', className);
  if (!mime) return <a href={`/api/files/${id}/download`} onClick={(e) => e.stopPropagation()} className={style}>{children ?? name}</a>;
  return (
    <>
      <button type="button" onClick={(e) => { e.stopPropagation(); setOpen(true); }} className={style}>{children ?? name}</button>
      <Sheet open={open} onOpenChange={setOpen}>
        {open && (
          <SheetContent title={name} size="xl">
            <DocViewer fileId={id} name={name} mime={mime} page={page} className="-mx-5 -my-4 h-[calc(100vh-4.5rem)]" />
          </SheetContent>
        )}
      </Sheet>
    </>
  );
}
