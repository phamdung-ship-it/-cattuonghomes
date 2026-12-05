'use client';

import { api, Badge, Button, Dialog, DialogContent, Field, Input, toast } from '@home/ui';
import { Loader2, Search } from 'lucide-react';
import { useState } from 'react';
import { vnDate } from '@/lib/schedule';


interface GazetteDoc { id: number; number: string; issuedOn: string | null; summary: string | null; type: string | null; issuer: string | null; validFrom: string | null; validTo: string | null; url: string; inLibrary: boolean; hasWord: boolean }

/** «Thêm theo số hiệu»: look the number up on Công báo, pick the right entry, and the library gets it with its Word original. */
export function GazetteAddDialog({ onClose, onManual, onAdded }: { onClose: () => void; onManual: () => void; onAdded: (id: string) => void }) {
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<GazetteDoc[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const search = async () => {
    setBusy('search');
    try {
      setHits(await api<GazetteDoc[]>(`/api/legal/gazette/search?q=${encodeURIComponent(q.trim())}`));
    } catch (e) {
      toast.error((e as Error).message);
    }
    setBusy(null);
  };
  const add = async (h: GazetteDoc) => {
    setBusy(h.number);
    try {
      const r = await api<{ id: string; articles: number; existed: boolean }>('/api/legal/laws/from-gazette', { method: 'POST', body: { number: h.number, issuedOn: h.issuedOn } });
      toast.success(r.existed ? 'Văn bản đã có trong kho.' : `Đã thêm từ Công báo${r.articles ? `, tách ${r.articles} điều` : ''}. Văn bản cần xác minh.`);
      onAdded(r.id);
    } catch (e) {
      toast.error((e as Error).message);
    }
    setBusy(null);
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Thêm văn bản theo số hiệu" description="Tìm trên Công báo Chính phủ, chọn đúng văn bản; thông tin và bản gốc lấy từ Công báo." size="lg"
        footer={<Button onClick={onManual}>Không thấy, nhập tay</Button>}>
        <form className="mb-3 flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); void search(); }}>
          <div className="flex-1"><Field label="Số hiệu hoặc từ khoá" htmlFor="gz-q"><Input id="gz-q" autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ví dụ: 06/2022/NĐ-CP" /></Field></div>
          <Button type="submit" variant="primary" disabled={q.trim().length < 3 || busy === 'search'}>{busy === 'search' ? <Loader2 className="animate-spin" /> : <Search />}Tìm</Button>
        </form>
        {hits && !hits.length && <p className="text-sm text-muted">Công báo không có kết quả.</p>}
        <div className="flex max-h-96 flex-col gap-2 overflow-y-auto">
          {hits?.map((h) => (
            <div key={h.id} className="flex items-start justify-between gap-3 rounded-md border border-border p-3 text-sm">
              <div className="min-w-0">
                <a href={h.url} target="_blank" rel="noreferrer" className="font-medium text-primary hover:underline">{h.number}</a>
                <div className="line-clamp-2">{h.summary}</div>
                <div className="text-xs text-muted">{[h.type, h.issuer, h.issuedOn && `ban hành ${vnDate(h.issuedOn)}`, h.validFrom && `hiệu lực ${vnDate(h.validFrom)}`].filter(Boolean).join(' · ')}</div>
                <div className="mt-1 flex gap-1">{h.hasWord && <Badge tone="success">Có bản Word</Badge>}{h.inLibrary && <Badge tone="neutral">Đã có trong kho</Badge>}</div>
              </div>
              <Button size="sm" disabled={!!busy} onClick={() => add(h)}>{busy === h.number ? <Loader2 className="animate-spin" /> : null}{h.inLibrary ? 'Mở' : 'Thêm'}</Button>
            </div>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
