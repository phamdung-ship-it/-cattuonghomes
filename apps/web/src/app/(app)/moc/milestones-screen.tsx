'use client';

import { api, Badge, DataTable, DatePicker, Field, Input, PageHeader, RecordSheet, RowAction, Sheet, Skeleton, StatCard, useData, type Column, type Tone } from '@home/ui';
import { CalendarClock, Diamond, FileCheck, TriangleAlert } from 'lucide-react';
import { useState } from 'react';
import { Attachments } from '@/components/attachments';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useProject, vnDate } from '@/lib/schedule';

interface Milestone {
  id: string; code: string | null; name: string; lotCode: string | null; condition: string | null;
  plannedOn: string | null; forecastOn: string | null; doneOn: string | null; slip: number; record: string | null; href: string | null; canReach: boolean;
}

/** Slips past 30 days are what the overview flags too. */
const LATE_DAYS = 30;
const daysTo = (d: string, today: string) => Math.round((Date.parse(d) - Date.parse(today)) / 86_400_000);

function state(m: Milestone, today: string): { label: string; tone: Tone } {
  if (m.doneOn) return { label: `Đạt ${vnDate(m.doneOn)}`, tone: 'success' };
  if (m.plannedOn && m.plannedOn < today) return { label: 'Quá hạn', tone: 'danger' };
  if (m.slip > 0) return { label: `Dự báo trễ ${m.slip} ngày`, tone: m.slip > LATE_DAYS ? 'danger' : 'warning' };
  return { label: 'Chưa đạt', tone: 'neutral' };
}

/** MD-04 / C-07: the 17 milestones, each reached only by the record its condition names. */
export function MilestonesScreen({ bare = false }: { bare?: boolean }) {
  const project = useProject();
  const router = useRouter();
  const [reaching, setReaching] = useState<Milestone | null>(null);
  const { data, reload } = useData<{ today: string; milestones: Milestone[] }>(project.code ? `/api/schedule/${project.code}/milestones` : null);
  const today = data?.today ?? '';
  const rows = data?.milestones ?? [];
  const next = rows.find((m) => !m.doneOn);
  const columns: Column<Milestone>[] = [
    // Only a project loaded from the customer's plan numbers its milestones (M1–M17).
    ...(rows.some((m) => m.code) ? [{ id: 'code', header: 'Mốc', kind: 'code' as const, value: (m: Milestone) => m.code ?? '—' }] : []),
    { id: 'planned', header: 'Ngày kế hoạch', kind: 'date', value: (m) => vnDate(m.plannedOn) },
    { id: 'name', header: 'Nội dung', value: (m) => m.name },
    { id: 'condition', header: 'Điều kiện hệ thống tự xác nhận', value: (m) => m.condition ?? '—' },
    {
      id: 'record', header: 'Bản ghi',
      cell: (m) => (m.record ? <span className="text-sm">{m.record}</span>
        : m.href ? <Link className="text-sm text-primary hover:underline" href={m.href} onClick={(e) => e.stopPropagation()}>Điều kiện khởi công</Link>
        : <span className="text-sm text-muted">Chưa có</span>),
    },
    { id: 'forecast', header: 'Dự báo', kind: 'date', value: (m) => (m.doneOn ? '—' : vnDate(m.forecastOn)) },
    { id: 'state', header: 'Trạng thái', kind: 'status', cell: (m) => <Badge tone={state(m, today).tone}>{state(m, today).label}</Badge> },
    { id: 'act', header: '', kind: 'actions', cell: (m) => (!m.record && !m.href && m.canReach ? <span className="flex justify-end" onClick={(e) => e.stopPropagation()}><RowAction label="Ghi nhận đạt" icon={<FileCheck />} onClick={() => setReaching(m)} /></span> : null) },
  ];

  return (
    <>
      {!bare && <PageHeader title="Mốc dự án" description={project.current ? `${project.current.displayName ?? project.current.name}` : undefined} />}
      {!data ? <Skeleton className="h-64" /> : (
        <>
          <div className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-3">
            <StatCard label="Đã đạt" value={`${rows.filter((m) => m.doneOn).length}/${rows.length}`} icon={Diamond} tone="violet" />
            <StatCard
              label="Mốc kế tiếp"
              value={next ? [next.code, vnDate(next.forecastOn)].filter(Boolean).join(' · ') : '—'}
              hint={next?.forecastOn ? `${next.name} · còn ${daysTo(next.forecastOn, today)} ngày` : undefined}
              icon={CalendarClock}
              tone="info"
            />
            <StatCard label={`Dự báo trễ quá ${LATE_DAYS} ngày`} value={String(rows.filter((m) => !m.doneOn && m.slip > LATE_DAYS).length)} icon={TriangleAlert} tone={rows.some((m) => !m.doneOn && m.slip > LATE_DAYS) ? 'danger' : 'success'} />
          </div>
          {/* short list: the project's milestones, seventeen for Đại Hưng Phát */}
          <DataTable columns={columns} rows={rows} rowKey={(m) => m.id}
            onRowClick={(m) => router.push(`/ke-hoach?project=${project.code}&${m.lotCode ? `lot=${m.lotCode}` : `view=list&q=${encodeURIComponent(m.name)}`}&task=${m.id}`)}
            emptyText="Dự án chưa có mốc nào" />
        </>
      )}
      <Sheet open={!!reaching} onOpenChange={(v) => !v && setReaching(null)}>
        {reaching && <ReachForm milestone={reaching} today={today} onDone={() => { setReaching(null); reload(); }} />}
      </Sheet>
    </>
  );
}

/** The signed paper is the record; without one attached the server refuses. */
function ReachForm({ milestone, today, onDone }: { milestone: Milestone; today: string; onDone: () => void }) {
  const [on, setOn] = useState(today);
  const [note, setNote] = useState('');
  return (
    <RecordSheet
      title={`${milestone.code ? `${milestone.code} · ` : ''}${milestone.name}`}
      description={milestone.condition ?? undefined}
      canSave={!!on}
      onSave={() => api(`/api/tasks/${milestone.id}/reach`, { method: 'POST', body: { on, note: note || undefined } })}
      saved="Đã ghi nhận mốc đạt"
      onDone={onDone}
    >
      <h3 className="text-sm font-medium text-text-2">Biên bản làm căn cứ</h3>
      <Attachments ownerType="task" ownerId={milestone.id} canEdit />
      <Field label="Ngày đạt" htmlFor="reach-on"><DatePicker id="reach-on" value={on} onChange={(v) => setOn(v)} /></Field>
      <Field label="Ghi chú" htmlFor="reach-note"><Input id="reach-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="VD: Biên bản số 12/BB-NT ngày ký" /></Field>
    </RecordSheet>
  );
}
