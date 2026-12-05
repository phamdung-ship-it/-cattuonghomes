'use client';

import { Paperclip } from 'lucide-react';
import { useRef } from 'react';
import { Button } from './button';

/** In place of the browser's file box, which speaks the browser's language («Choose File», «No file chosen»). */
export function FilePicker({ id, accept, file, onChange, disabled, 'aria-label': label }: {
  id?: string; accept?: string; file: File | null; onChange: (file: File | null) => void; disabled?: boolean; 'aria-label'?: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="flex min-w-0 items-center gap-2">
      <input ref={input} id={id} aria-label={label} type="file" accept={accept} className="hidden" disabled={disabled} onChange={(e) => { onChange(e.target.files?.[0] ?? null); e.target.value = ''; }} />
      <Button type="button" size="sm" disabled={disabled} onClick={() => input.current?.click()}><Paperclip />{file ? 'Chọn tệp khác' : 'Chọn tệp'}</Button>
      <span className="truncate text-sm text-muted">{file ? file.name : 'Chưa chọn tệp'}</span>
    </div>
  );
}
