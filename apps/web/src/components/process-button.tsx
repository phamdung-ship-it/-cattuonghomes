'use client';

import { Button, Dialog, DialogContent } from '@home/ui';
import { FileText, Info } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';

/** The «Quy trình» and «Mẫu biểu» buttons every record screen of the Khối's sales app carries. */
export function ProcessButtons({ title, steps }: { title: string; steps: string[] }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" variant="ghost" onClick={() => setOpen(true)}><Info />Quy trình</Button>
      <Button size="sm" asChild><Link href="/thu-vien-mau?group=A"><FileText />Mẫu biểu</Link></Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent title={`Quy trình · ${title}`}>
          <ol className="list-decimal space-y-1.5 pl-5 text-sm text-text-2">{steps.map((s) => <li key={s}>{s}</li>)}</ol>
        </DialogContent>
      </Dialog>
    </>
  );
}
