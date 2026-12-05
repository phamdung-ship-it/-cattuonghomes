'use client';

import { Pencil, Trash2 } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import type { Column } from './data-table';
import { cn } from '../lib/cn';
import { Button } from './button';
import { confirm } from './confirm';
import { toast } from './toaster';

/** Actions everyone reads from the icon alone; every other row action shows its words too (users missed icon-only ones). */
const PLAIN = new Set(['Sửa', 'Xoá', 'Mở']);

/** One button in a row; a reason in `blocked` greys it out and says why on hover. */
export function RowAction({ label, icon, onClick, blocked, danger }: { label: string; icon: ReactNode; onClick: () => unknown; blocked?: string; danger?: boolean }) {
  const [busy, setBusy] = useState(false);
  const words = !PLAIN.has(label);
  return (
    <span title={blocked ?? label}>
      <Button
        size={words ? 'sm' : 'icon'}
        variant="ghost"
        aria-label={label}
        loading={busy}
        disabled={!!blocked}
        className={cn(words ? 'h-8 gap-1.5 whitespace-nowrap px-2' : 'size-8', danger ? 'text-danger hover:bg-danger-soft hover:text-danger' : words ? 'text-primary hover:text-navy' : 'text-muted hover:text-navy')}
        onClick={async () => {
          setBusy(true);
          try {
            await onClick();
          } finally {
            setBusy(false);
          }
        }}
      >
        {icon}
        {words && <span className="text-sm" data-row-label>{label}</span>}
      </Button>
    </span>
  );
}

/**
 * The edit / delete buttons at the end of every list row, so nobody has to guess that a row opens.
 * Delete asks first, then reports the server's answer, including why it refused.
 */
export function RowActions({ onEdit, editBlocked, onDelete, deleteQuestion, deleteBlocked, onDeleted, children }: {
  onEdit?: () => void;
  /** Why the server will refuse an edit of this row (its state moved on); the button stays visible but disabled. */
  editBlocked?: string;
  onDelete?: () => Promise<unknown>;
  deleteQuestion?: string;
  /** Why this row cannot be deleted; the button stays visible but disabled. */
  deleteBlocked?: string;
  onDeleted?: () => void;
  /** More buttons (lock, revoke), placed between edit and delete. */
  children?: ReactNode;
}) {
  async function remove() {
    if (!onDelete || !(await confirm(deleteQuestion ?? 'Xoá dữ liệu này?', { danger: true, confirmLabel: 'Xoá' }))) return;
    try {
      await onDelete();
      toast.success('Đã xoá');
      onDeleted?.();
    } catch (e) {
      toast.error((e as Error).message);
    }
  }
  return (
    <div className="flex justify-end gap-0.5" onClick={(e) => e.stopPropagation()}>
      {onEdit && <RowAction label="Sửa" icon={<Pencil />} onClick={onEdit} blocked={editBlocked} />}
      {children}
      {(onDelete || deleteBlocked) && <RowAction label="Xoá" icon={<Trash2 />} danger onClick={remove} blocked={deleteBlocked} />}
    </div>
  );
}

/** Appends the edit / delete column every editable list screen ends with. */
export function withRowActions<T>(columns: Column<T>[], enabled: boolean, opts: {
  onEdit: (row: T) => void;
  editBlocked?: (row: T) => string | undefined;
  onDelete?: (row: T) => Promise<unknown>;
  deleteQuestion?: (row: T) => string;
  deleteBlocked?: (row: T) => string | undefined;
  onDeleted: () => void;
}): Column<T>[] {
  if (!enabled) return columns;
  return [...columns, {
    id: 'actions', header: '', kind: 'actions', cell: (row) => (
      <RowActions
        onEdit={() => opts.onEdit(row)}
        editBlocked={opts.editBlocked?.(row)}
        onDelete={opts.onDelete && (() => opts.onDelete!(row))}
        deleteQuestion={opts.deleteQuestion?.(row)}
        deleteBlocked={opts.deleteBlocked?.(row)}
        onDeleted={opts.onDeleted}
      />
    ),
  }];
}
