'use client';

import { ActiveBadge, api, Button, DataTable, Field, Input, PageHeader, RecordSheet, RowActions, Select, Sheet, useData, type Column } from '@home/ui';
import { Plus } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { ProjectName } from '@/components/project-name';
import type { TemplateSummary } from '../tao-du-an/new-project-screen';

const COLUMNS: Column<TemplateSummary>[] = [
  { id: 'name', header: 'Tên khuôn', value: (t) => t.name },
  { id: 'source', header: 'Lấy từ', value: (t) => t.source || null },
  { id: 'months', header: 'Thời gian', kind: 'number', value: (t) => (t.months ? `${t.months} tháng` : null) },
  { id: 'lots', header: 'Gói thầu', kind: 'number', value: (t) => t.lots.length },
  { id: 'lines', header: 'Dòng kế hoạch', kind: 'number', value: (t) => t.lines },
  { id: 'milestones', header: 'Mốc', kind: 'number', value: (t) => t.milestones },
  { id: 'projects', header: 'Dự án đã dùng', value: (t) => t.projects, cell: (t) => (t.projectCodes?.length
    ? <span className="flex flex-wrap gap-1">{t.projectCodes.map((c) => <Link key={c} href={`/tong-quan?project=${c}`} onClick={(e) => e.stopPropagation()} className="text-link"><ProjectName code={c} /></Link>)}</span>
    : t.projects || null) },
  { id: 'active', header: 'Trạng thái', kind: 'status', cell: (t) => <ActiveBadge active={t.active} /> },
];

/** Spec 15.3: the Khối keeps its own project templates and adds one by copying a template or a project it has run. */
export function TemplatesScreen({ canEdit }: { canEdit: boolean }) {
  const router = useRouter();
  const { data, loading, reload } = useData<TemplateSummary[]>('/api/templates');
  const [adding, setAdding] = useState(false);
  return (
    <>
      <PageHeader title="Khuôn dự án" />
      {/* short list: a handful of templates, one per kind of project */}
      <DataTable
        columns={canEdit ? [...COLUMNS, {
          id: 'act', header: '', kind: 'actions', cell: (t) => (
            <RowActions
              onDelete={t.projects === 0 ? () => api(`/api/templates/${t.code}`, { method: 'DELETE' }) : undefined}
              deleteQuestion={`Xoá khuôn «${t.name}»?`}
              deleteBlocked={t.projects ? 'Khuôn đã dùng cho dự án nên không xoá được' : undefined}
              onDeleted={reload}
            />
          ),
        }] : COLUMNS}
        rows={data}
        rowKey={(t) => t.code}
        loading={loading}
        onRowClick={(t) => router.push(`/khuon-du-an/${t.code}`)}
        actions={canEdit && <Button variant="primary" size="sm" onClick={() => setAdding(true)}><Plus />Thêm khuôn</Button>}
        emptyText="Chưa có khuôn nào"
      />
      <Sheet open={adding} onOpenChange={setAdding}>
        {adding && <NewTemplate templates={data ?? []} onDone={(code) => { setAdding(false); if (code) router.push(`/khuon-du-an/${code}`); }} />}
      </Sheet>
    </>
  );
}

function NewTemplate({ templates, onDone }: { templates: TemplateSummary[]; onDone: (code?: string) => void }) {
  const [projects, setProjects] = useState<{ value: string; label: string }[]>([]);
  const [from, setFrom] = useState<string>(templates[0] ? `t:${templates[0].code}` : 'blank');
  const [name, setName] = useState('');
  const touched = useRef(false);
  useEffect(() => {
    void api<{ code: string; name: string; displayName: string | null; tasks: number }[]>('/api/schedule/projects')
      .then((ps) => {
        const planned = ps.filter((p) => p.tasks).map((p) => ({ value: `p:${p.code}`, label: `Kế hoạch dự án ${p.code} ${p.displayName ?? p.name}` }));
        setProjects(planned);
        // A plan the Khối has already built is the likeliest start for a new template.
        if (planned[0]) setFrom((f) => (touched.current ? f : planned[0]!.value));
      }, () => setProjects([]));
  }, []);
  const options = [
    ...projects,
    ...templates.map((t) => ({ value: `t:${t.code}`, label: `Sao chép khuôn «${t.name}»` })),
    { value: 'blank', label: 'Khuôn trống' },
  ];
  const made = useRef('');
  return (
    <RecordSheet
      title="Thêm khuôn dự án"
      size="sm"
      canSave={!!name.trim()}
      onSave={async () => {
        const body = { name, ...(from.startsWith('t:') && { copyOf: from.slice(2) }), ...(from.startsWith('p:') && { fromProject: from.slice(2) }) };
        made.current = (await api<{ code: string }>('/api/templates', { method: 'POST', body })).code;
      }}
      saved="Đã thêm khuôn"
      onDone={() => onDone(made.current)}
    >
      <Field label="Bắt đầu từ" htmlFor="from"><Select id="from" value={from} options={options} onChange={(v) => { touched.current = true; setFrom(v); }} /></Field>
      <Field label="Tên khuôn" htmlFor="tpl-name"><Input id="tpl-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="VD: Nhà ở xã hội theo kế hoạch Đại Hưng Phát" autoFocus /></Field>
    </RecordSheet>
  );
}
