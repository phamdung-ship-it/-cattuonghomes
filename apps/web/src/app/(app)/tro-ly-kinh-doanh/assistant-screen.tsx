'use client';

import { api, Button, Card, CardContent, cn, Input, PageHeader, toast } from '@home/ui';
import { Check, RotateCcw, Send, Sparkles, X } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';

interface Line { text: string; link?: string }
interface Proposal { summary: string; method: 'POST' | 'PATCH'; path: string; body: unknown; done: string }
interface Turn { q: string; lines?: Line[]; proposal?: Proposal; state?: 'asked' | 'done' | 'dropped' }

// Their opening suggestions: sales questions and a command, each confirmed before it runs.
const SUGGEST = [
  'Tổng công nợ quá hạn hiện nay là bao nhiêu? Top 10 khách nợ nhiều nhất',
  'Tiến độ doanh số so với chỉ tiêu năm nay theo từng dự án',
  'Căn nào đủ điều kiện bàn giao mà chưa có lịch hẹn?',
  'Duyệt hết hồ sơ đang chờ tôi',
  'Hẹn gọi lại khách căn 0603 thứ 6',
];

/** «Trợ lý AI tra cứu» of Kinh doanh: questions on the app's own sales data, and commands proposed for confirmation. */
export function AssistantScreen() {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ behavior: 'smooth' }); }, [turns]);
  const ask = async (q: string) => {
    if (!q.trim() || busy) return;
    setText('');
    setBusy(true);
    setTurns((t) => [...t, { q }]);
    try {
      const r = await api<{ lines: Line[]; proposal?: Proposal }>('/api/sale/assistant', { method: 'POST', body: { text: q } });
      setTurns((t) => t.map((x, i) => (i === t.length - 1 ? { ...x, ...r, state: r.proposal ? 'asked' : undefined } : x)));
    } catch (e) {
      setTurns((t) => t.map((x, i) => (i === t.length - 1 ? { ...x, lines: [{ text: (e as Error).message }] } : x)));
    } finally { setBusy(false); }
  };
  const settle = async (i: number, run: boolean) => {
    const p = turns[i]!.proposal!;
    if (run) {
      try { await api(p.path, { method: p.method, body: p.body }); toast.success(p.done); } catch (e) { toast.error((e as Error).message); return; }
    }
    setTurns((t) => t.map((x, k) => (k === i ? { ...x, state: run ? 'done' : 'dropped' } : x)));
  };
  return (
    <>
      <PageHeader title="Trợ lý AI tra cứu" actions={<Button size="sm" onClick={() => setTurns([])}><RotateCcw />Cuộc trò chuyện mới</Button>} />
      <Card>
        <CardContent>
          <div className="flex min-h-[28rem] flex-col">
            <div className="flex-1 space-y-4 overflow-y-auto pb-4">
              {!turns.length && (
                <div className="mx-auto flex max-w-xl flex-col items-center gap-3 py-8 text-center">
                  <span className="flex size-12 items-center justify-center rounded-xl bg-primary text-primary-foreground"><Sparkles /></span>
                  <h2 className="text-lg font-semibold text-navy">Trợ lý AI tra cứu</h2>
                  <p className="text-sm text-muted">Hỏi về căn hộ, khách hàng, hợp đồng, công nợ, bàn giao… hoặc <b>ra lệnh</b>: sửa số điện thoại, gia hạn giữ chỗ, hẹn gọi lại. Lệnh luôn hỏi xác nhận trước khi làm, đúng quyền của bạn.</p>
                  <div className="flex w-full flex-col gap-2">
                    {SUGGEST.map((s) => <button key={s} type="button" onClick={() => ask(s)} className="rounded-lg border border-border px-4 py-2.5 text-left text-sm hover:bg-surface-2">{s}</button>)}
                  </div>
                </div>
              )}
              {turns.map((t, i) => (
                <div key={i} className="space-y-2">
                  <div className="ml-auto w-fit max-w-[80%] rounded-lg bg-primary-soft px-3 py-2 text-sm">{t.q}</div>
                  {t.lines ? (
                    <div className="w-fit max-w-[90%] space-y-1 rounded-lg border border-border px-3 py-2 text-sm">
                      {t.lines.map((l, k) => <p key={k}>{l.link ? <Link className="text-link underline" href={l.link}>{l.text}</Link> : l.text}</p>)}
                      {t.proposal && (
                        <div className={cn('mt-2 rounded-md border p-2', t.state === 'asked' ? 'border-warning bg-warning-soft' : 'border-border')}>
                          <p className="font-medium">{t.proposal.summary}</p>
                          {t.state === 'asked' ? (
                            <div className="mt-2 flex gap-2">
                              <Button size="sm" variant="primary" onClick={() => settle(i, true)}><Check />Xác nhận</Button>
                              <Button size="sm" onClick={() => settle(i, false)}><X />Bỏ qua</Button>
                            </div>
                          ) : <p className="mt-1 text-xs text-muted">{t.state === 'done' ? 'Đã thực hiện' : 'Đã bỏ qua'}</p>}
                        </div>
                      )}
                    </div>
                  ) : <p className="text-sm text-muted">Đang tra cứu…</p>}
                </div>
              ))}
              <div ref={end} />
            </div>
            <form className="flex gap-2 border-t border-border pt-3" onSubmit={(e) => { e.preventDefault(); ask(text); }}>
              <Input aria-label="Câu hỏi hoặc lệnh" value={text} onChange={(e) => setText(e.target.value)} placeholder="Hỏi hoặc ra lệnh: «sửa SĐT KH-2026-0141 thành …», «gia hạn giữ chỗ căn … thêm 3 ngày»… (Enter để gửi)" />
              <Button type="submit" variant="primary" disabled={busy || !text.trim()} aria-label="Gửi"><Send /></Button>
            </form>
            <p className="mt-1 text-xs text-muted">Trợ lý nội sinh: tra cứu thẳng dữ liệu trong app, không gửi ra ngoài.</p>
          </div>
        </CardContent>
      </Card>
    </>
  );
}
