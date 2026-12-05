'use client';

import { Badge, DataTable, fold, PageHeader, RowAction, useData, type Column } from '@home/ui';
import { ExternalLink } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { ScreenTabs } from '@/components/screen-tabs';
import { STEP_STATUS, type Plan, type Step } from '@/lib/legal-plan';
import { useProject, vnDate } from '@/lib/schedule';

const d = (v: string | null) => (v ? vnDate(v) : null);

/** SCR-T1-07 «Hồ sơ nộp cơ quan nhà nước»: every legal step filed with an authority, with its clock and result. */
export function FilingsScreen() {
  const project = useProject();
  const router = useRouter();
  const { data } = useData<Plan>(project.code ? `/api/projects/${project.code}/legal-plan` : null);
  const [q, setQ] = useState('');
  const [state, setState] = useState<string[]>([]);
  const filed = (s: Step) => !!s.actualSubmit || s.status === 'FILED';
  const late = (s: Step) => s.status === 'FILED' && !!s.planEnd && !!data && s.planEnd < data.today;
  const rows = useMemo(() => { const t = fold(q.trim()); return data?.steps.filter((s) => filed(s) && (!t || fold(`${s.seq ?? ''} ${s.name} ${s.agency}`).includes(t)) && (!state.length || state.includes(late(s) ? 'LATE' : s.status))); }, [data, q, state]);
  const open = (s: Step) => router.push(`/phap-ly/ke-hoach?project=${project.code}&buoc=${s.id}`);
  const columns: Column<Step>[] = [
    { id: 'name', header: 'Thủ tục, bước', cell: (s) => <span className="min-w-0 truncate"><b className="text-navy">{s.seq ? `${s.seq}. ` : ''}</b>{s.name}</span> },
    { id: 'agency', header: 'Cơ quan', value: (s) => s.agency || null },
    { id: 'filed', header: 'Ngày nộp', kind: 'date', value: (s) => d(s.actualSubmit) },
    { id: 'due', header: 'Hạn kết quả', kind: 'date', value: (s) => d(s.planEnd) },
    { id: 'days', header: 'Thời hạn giải quyết', value: (s) => (s.procDays ? `${s.procDays} ${s.workdays ? 'ngày làm việc' : 'ngày'}` : null) },
    { id: 'status', header: 'Trạng thái', kind: 'status', cell: (s) => (late(s) ? <Badge tone="danger">Quá hạn {s.late} ngày</Badge> : <Badge tone={STEP_STATUS[s.status].tone}>{STEP_STATUS[s.status].label}</Badge>) },
    { id: 'result', header: 'Có kết quả', kind: 'date', value: (s) => d(s.actualEnd) },
    { id: 'act', header: '', kind: 'actions', cell: (s) => <RowAction label="Mở công việc" icon={<ExternalLink />} onClick={() => open(s)} /> },
  ];
  return (
    <>
      <PageHeader title="Hồ sơ nộp cơ quan nhà nước" description={project.current ? project.current.displayName ?? project.current.name : undefined} actions={<Link href={`/bao-cao-co-quan?project=${project.code}`} className="text-sm text-primary hover:underline">Lịch báo cáo pháp định</Link>} />
      <ScreenTabs />
      <DataTable columns={columns} rows={rows} rowKey={(s) => s.id} onRowClick={open} paging="local" loading={!data}
        search={{ value: q, onChange: setQ, placeholder: 'Tìm thủ tục, cơ quan…' }}
        filters={[{ id: 'state', label: 'Trạng thái', options: [{ value: 'FILED', label: 'Đã nộp, chờ kết quả' }, { value: 'LATE', label: 'Quá hạn' }, { value: 'DONE', label: 'Có kết quả' }], value: state, onChange: setState }]}
        emptyText="Chưa có hồ sơ nào nộp cơ quan" />
    </>
  );
}
