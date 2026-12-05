'use client';

import { api, Badge, Button, Card, CardContent, CardHeader, Dialog, PageHeader, Skeleton, useData } from '@home/ui';
import { ArrowLeft, FileDown, Pencil, Printer, Send } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Line, run } from '@/lib/legal-office';
import { vnDate } from '@/lib/schedule';
import { FigureTable, REPORT_TONE, ReportForm, type Figures } from '../reports-screen';

interface Report {
  id: string; code: string; version: number; current: boolean; kind: string; kindLabel: string; title: string; periodFrom: string; periodTo: string; summary: string;
  content: Record<string, string>; figures: Figures; figuresAt: string | null; status: string; statusLabel: string; returnNote: string; approvedAt: string | null; publishedAt: string | null;
  createdBy: string; approvedBy: string; steps: { label: string; status: string; decidedAt: string | null; note: string | null }[];
  previous: { id: string; code: string; figures: Figures } | null; kinds: Record<string, string>; sections: [string, string][]; figureRows: [string, string][];
  can: { edit: boolean; submit: boolean; publish: boolean };
}

export function ReportScreen({ id }: { id: string }) {
  const router = useRouter();
  const { data: r, reload } = useData<Report>(`/api/legal/executive/reports/${id}`);
  const [editing, setEditing] = useState(false);
  if (!r) return <><PageHeader title="Báo cáo điều hành" /><Skeleton className="h-96" /></>;
  const post = async (path: string, ok: string) => (await run(() => api(`/api/legal/executive/reports/${id}/${path}`, { method: 'POST' }), ok)) && reload();
  return (
    <>
      <PageHeader title={r.title} description={`${r.code}${r.version > 1 ? ` · phiên bản ${r.version}` : ''}`}
        actions={<div className="flex flex-wrap gap-2 print:hidden">
          <Button size="sm" variant="ghost" onClick={() => router.push('/bao-cao-phap-che')}><ArrowLeft />Báo cáo điều hành</Button>
          {r.can.submit && <Button size="sm" variant="primary" onClick={() => post('submit', 'Đã gửi Trưởng phòng duyệt.')}><Send />Gửi duyệt</Button>}
          {r.can.publish && <Button size="sm" variant="primary" onClick={() => post('publish', 'Đã phát hành báo cáo tới Ban lãnh đạo.')}><Send />Phát hành</Button>}
          {r.can.edit && r.status !== 'PENDING' && <Button size="sm" onClick={() => setEditing(true)}><Pencil />{r.status === 'APPROVED' ? 'Lập phiên bản mới' : 'Sửa'}</Button>}
          <Button size="sm" onClick={() => window.print()}><Printer />In / PDF</Button>
          <Button size="sm" onClick={() => window.open(`/api/legal/executive/reports/${id}/docx`, '_blank')}><FileDown />Tải Word</Button>
        </div>} />
      {r.returnNote && r.status === 'RETURNED' && <p className="mb-3 rounded-md bg-danger-soft px-3 py-2 text-sm text-danger">Trả lại: {r.returnNote}</p>}
      <div className="grid gap-4 xl:grid-cols-[1fr_420px]">
        <Card>
          <CardContent>
            <div className="mb-3 flex flex-wrap gap-2"><Badge tone={REPORT_TONE[r.status]}>{r.statusLabel}</Badge>{r.publishedAt && <Badge tone="info">Phát hành {new Date(r.publishedAt).toLocaleDateString('vi-VN')}</Badge>}{!r.current && <Badge tone="neutral">Phiên bản cũ</Badge>}</div>
            <Line label="Loại">{r.kindLabel}</Line>
            <Line label="Kỳ">{vnDate(r.periodFrom)} – {vnDate(r.periodTo)}</Line>
            <Line label="Người lập">{r.createdBy}</Line>
            <Line label="Người duyệt">{r.approvedBy ? `${r.approvedBy} · ${r.approvedAt ? new Date(r.approvedAt).toLocaleDateString('vi-VN') : ''}` : 'Chưa duyệt'}</Line>
            {r.summary && <p className="mt-3 whitespace-pre-wrap rounded-md bg-muted/10 px-3 py-2 text-sm">{r.summary}</p>}
            {r.sections.map(([k, label]) => (
              <section key={k} className="mt-4">
                <h3 className="mb-1 text-sm font-semibold text-primary">{label}</h3>
                <p className="whitespace-pre-wrap text-sm text-navy">{r.content[k] || <span className="text-faint">—</span>}</p>
              </section>
            ))}
          </CardContent>
        </Card>
        <div className="flex flex-col gap-4">
          <Card>
            <CardHeader title={`Số liệu kỳ${r.previous ? ` · so với ${r.previous.code}` : ''}`} />
            <CardContent>
              <FigureTable rows={r.figureRows} now={r.figures} before={r.previous?.figures} />
              <p className="mt-2 text-xs text-faint">Số chụp lúc {r.figuresAt ? new Date(r.figuresAt).toLocaleString('vi-VN') : '—'}; «chờ xác minh» chưa phải kết luận.</p>
            </CardContent>
          </Card>
          {r.steps.length > 0 && (
            <Card className="print:hidden">
              <CardHeader title="Phê duyệt" />
              <CardContent>{r.steps.map((s, i) => <Line key={i} label={s.label}>{s.status === 'APPROVED' ? `Đã duyệt ${s.decidedAt ? new Date(s.decidedAt).toLocaleDateString('vi-VN') : ''}` : s.status === 'REJECTED' ? `Trả lại: ${s.note ?? ''}` : 'Chờ duyệt'}</Line>)}</CardContent>
            </Card>
          )}
        </div>
      </div>
      <Dialog open={editing} onOpenChange={setEditing}>{editing && <ReportForm list={r} initial={{ id: r.id, kind: r.kind, title: r.title, periodFrom: r.periodFrom, periodTo: r.periodTo, summary: r.summary, content: r.content, approved: r.status === 'APPROVED' }} onDone={(nid) => { setEditing(false); if (nid !== id) router.push(`/bao-cao-phap-che/${nid}`); else reload(); }} />}</Dialog>
    </>
  );
}
