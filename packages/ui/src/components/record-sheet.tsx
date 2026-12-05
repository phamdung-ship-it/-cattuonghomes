'use client';

import { Trash2 } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Button } from './button';
import { confirm } from './confirm';
import { SheetClose, SheetContent } from './dialog';
import { toast } from './toaster';

/** Hands onDone what the write resolved to: a caller opening the new record cannot read it from state set during the write. */
export async function writeThenDone(write: () => Promise<unknown>, message: string | undefined, onDone: (saved?: unknown) => void) {
  const out = await write();
  if (message) toast.success(message);
  onDone(out);
}

/**
 * The one add / edit / delete panel every list screen uses, so each has the same buttons in the same
 * place and the same error handling. Put it inside <Sheet open>. The server's refusal is shown in
 * the panel; the panel closes through onDone only after a write succeeded.
 */
export function RecordSheet({ title, description, size, children, readOnly, canSave = true, onSave, saveLabel = 'Lưu', saved, onDelete, deleteQuestion, deleted, actions, onDone }: {
  title: string;
  description?: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  children: ReactNode;
  readOnly?: boolean;
  /** False while the form is incomplete. */
  canSave?: boolean;
  onSave?: () => Promise<unknown>;
  /** The save button's word when «Lưu» undersells it, e.g. «Thay kế hoạch». */
  saveLabel?: string;
  /** Toast after saving, e.g. «Đã thêm pháp nhân». */
  saved?: string;
  /** Leave out when the record cannot be deleted from here. */
  onDelete?: () => Promise<unknown>;
  deleteQuestion?: string;
  deleted?: string;
  /** Other buttons for this record (reset password, revoke), left of Save; shown on a read-only record too, where they are its workflow. */
  actions?: ReactNode;
  /** Gets what onSave resolved to, e.g. the new record to open. */
  onDone: (saved?: unknown) => void;
}) {
  const [busy, setBusy] = useState<'save' | 'delete' | null>(null);
  const [error, setError] = useState('');

  async function run(kind: 'save' | 'delete', write: () => Promise<unknown>, message?: string) {
    setBusy(kind);
    setError('');
    try {
      await writeThenDone(write, message, onDone);
    } catch (e) {
      setError((e as Error).message);
      setBusy(null);
    }
  }

  async function remove() {
    if (!onDelete || !(await confirm(deleteQuestion ?? 'Xoá dữ liệu này?', { danger: true, confirmLabel: 'Xoá' }))) return;
    await run('delete', onDelete, deleted ?? 'Đã xoá');
  }

  return (
    <SheetContent
      title={title}
      description={description}
      size={size}
      footer={
        <>
          {!readOnly && onDelete && (
            <Button variant="danger" className="mr-auto" loading={busy === 'delete'} disabled={!!busy} onClick={remove}><Trash2 />Xoá</Button>
          )}
          {actions}
          <SheetClose asChild><Button>{readOnly || !onSave ? 'Đóng' : 'Huỷ'}</Button></SheetClose>
          {!readOnly && onSave && (
            <Button variant="primary" loading={busy === 'save'} disabled={!canSave || !!busy} onClick={() => run('save', onSave, saved ?? 'Đã lưu')}>{saveLabel}</Button>
          )}
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {children}
        {error && <p className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger" role="alert">{error}</p>}
      </div>
    </SheetContent>
  );
}
