'use client';

import { useEffect, useState } from 'react';
import { Button } from './button';
import { Dialog, DialogClose, DialogContent } from './dialog';
import { Textarea } from './input';

export interface ConfirmOptions {
  title?: string;
  confirmLabel?: string;
  /** Red confirm button, for deleting. */
  danger?: boolean;
}

interface Ask extends ConfirmOptions { message: string; input?: boolean; resolve: (answer: string | false) => void }

let show: ((ask: Ask) => void) | null = null;

/** The app's own confirm popup, in place of the browser's `window.confirm`. Needs <ConfirmHost /> mounted. */
export function confirm(message: string, options: ConfirmOptions = {}): Promise<boolean> {
  return new Promise((resolve) => (show ? show({ message, ...options, resolve: (a) => resolve(a !== false) }) : resolve(window.confirm(message))));
}

/** Asks for a short text, such as the reason for returning a document; null when cancelled or left empty. */
export function prompt(label: string, options: ConfirmOptions = {}): Promise<string | null> {
  return new Promise((resolve) => {
    const done = (a: string | false) => resolve(a === false || !a.trim() ? null : a.trim());
    if (show) show({ message: label, input: true, ...options, resolve: done });
    else done(window.prompt(label) ?? false);
  });
}

export function ConfirmHost() {
  const [ask, setAsk] = useState<Ask | null>(null);
  const [text, setText] = useState('');
  useEffect(() => {
    show = (a) => { setText(''); setAsk(a); };
    return () => { show = null; };
  }, []);
  const close = (ok: boolean) => { ask?.resolve(ok && (ask.input ? text : '')); setAsk(null); };
  return (
    <Dialog open={!!ask} onOpenChange={(open) => !open && close(false)}>
      {ask && (
        <DialogContent
          size="sm"
          title={ask.title ?? titleOf(ask)}
          footer={
            <>
              <DialogClose asChild><Button>Huỷ</Button></DialogClose>
              <Button variant={ask.danger ? 'danger' : 'primary'} autoFocus={!ask.input} disabled={ask.input && !text.trim()} onClick={() => close(true)}>{ask.confirmLabel ?? (ask.danger ? 'Xoá' : 'Đồng ý')}</Button>
            </>
          }
        >
          {ask.input
            ? <label className="flex flex-col gap-1.5 text-sm font-medium text-text-2">{ask.message}<Textarea autoFocus rows={3} value={text} onChange={(e) => setText(e.target.value)} /></label>
            : <p className="text-base text-text-2">{ask.message}</p>}
        </DialogContent>
      )}
    </Dialog>
  );
}

/** The title names the action on the button: «Khoá» asks «Xác nhận khoá», not a delete it is not. */
function titleOf(ask: { confirmLabel?: string; danger?: boolean }) {
  const verb = ask.confirmLabel ?? (ask.danger ? 'Xoá' : '');
  return verb ? `Xác nhận ${verb.charAt(0).toLowerCase()}${verb.slice(1)}` : 'Xác nhận';
}
