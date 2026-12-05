'use client';

import { Badge, Button, Card, DataTable, RowAction, DatePicker, downloadXlsx, Field, Input, PageHeader, Select, Skeleton, StatCard, useData, type Column } from '@home/ui';
import { Archive, BookOpen, CheckCircle2, Clock, FileDown, FileSearch, Hourglass, Plus, Search } from 'lucide-react';
import { GazetteAddDialog } from '@/lib/legal-assistant';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { todayVn } from '@/lib/legal-office';
import { anchor, LawSheet, Marked, STATE_TONE } from '@/lib/laws';
import { vnDate } from '@/lib/schedule';
import { CsvButton, numbered, useQuickFind } from '@/lib/legal-table';
import { ScreenTabs } from '@/components/screen-tabs';

interface Hit { label: string; heading: string; snippet: string }
interface Row {
  id: string; number: string; title: string; typeLabel: string; issuer: string; issuedOn: string | null; validFrom: string | null; validTo: string | null;
  state: string; stateLabel: string; verified: boolean; articles: number; hits: Hit[]; docType: string; reliabilityLabel: string;
}
interface Data { on: string; canEdit: boolean; types: Record<string, string>; issuers: string[]; items: Row[] }
type Filter = 'all' | 'IN_FORCE' | 'NOT_YET' | 'ENDED' | 'SOON';

/** Legal spec v3 §1 «Tra cứu pháp luật»: find a law by number, name or a phrase in its articles, as it stood on a chosen day. */
export function LawsScreen() {
  const router = useRouter();
  // The same book is «Văn bản pháp luật và hiệu lực» in their project menu and «Tra cứu pháp luật» in Pháp chế.
  const project = useSearchParams().get('pham-vi') === 'du-an';
  const title = project ? 'Văn bản pháp luật và hiệu lực' : 'Tra cứu pháp luật';
  const [on, setOn] = useState(todayVn());
  const [typed, setTyped] = useState('');
  const [q, setQ] = useState('');
  useEffect(() => { const t = setTimeout(() => setQ(typed.trim()), 300); return () => clearTimeout(t); }, [typed]);
  const [filter, setFilter] = useState<Filter>('all');
  const [adding, setAdding] = useState(false);
  const [byNumber, setByNumber] = useState(false);
  const [type, setType] = useState('');
  const [issuer, setIssuer] = useState('');
  const [checked, setChecked] = useState('');
  const { data } = useData<Data>(`/api/legal/laws?on=${on}${q ? `&q=${encodeURIComponent(q)}` : ''}`);
  const soon = (r: Row) => r.state === 'IN_FORCE' && !!r.validTo && (Date.parse(r.validTo) - Date.parse(on)) / 864e5 <= 30;
  const matched = useMemo(() => (data?.items ?? []).filter((r) => (filter === 'all' || (filter === 'SOON' ? soon(r) : r.state === filter)) && (!type || r.docType === type) && (!issuer || r.issuer === issuer) && (!checked || (checked === 'yes') === r.verified)), [data, filter, type, issuer, checked]);
  const find = useQuickFind(matched);
  const rows = find.rows ?? [];
  const cols: Column<Row>[] = numbered<Row>(rows, [
    { id: 'number', header: 'Số hiệu', kind: 'code', value: (r) => r.number },
    {
      id: 'title', header: 'Trích yếu', cell: (r) => (
        <div className="min-w-0">
          <div className="font-medium text-navy">{r.title}</div>
          <div className="text-xs text-muted">{r.articles ? `${r.articles} điều` : 'chưa có toàn văn'}</div>
        </div>
      ),
    },
    { id: 'type', header: 'Loại', value: (r) => r.typeLabel },
    { id: 'issuer', header: 'Cơ quan ban hành', value: (r) => r.issuer },
    { id: 'issuedOn', header: 'Ngày ban hành', kind: 'date', value: (r) => r.issuedOn },
    { id: 'valid', header: 'Hiệu lực', value: (r) => (r.validFrom ? `${vnDate(r.validFrom)}${r.validTo ? ` – ${vnDate(r.validTo)}` : ''}` : '') },
    { id: 'state', header: `Tình trạng ngày ${vnDate(on)}`, kind: 'status', value: (r) => r.stateLabel, cell: (r) => <Badge tone={STATE_TONE[r.state]}>{r.stateLabel}</Badge> },
    { id: 'verified', header: 'Xác minh', kind: 'status', value: (r) => (r.verified ? 'Đã xác minh' : 'Chưa xác minh'), cell: (r) => <Badge tone={r.verified ? 'success' : 'warning'}>{r.verified ? 'Đã xác minh' : 'Chưa xác minh'}</Badge> },
    { id: 'reliability', header: 'Mức tin cậy', value: (r) => r.reliabilityLabel },
    { id: 'act', header: '', kind: 'actions', cell: (r) => <RowAction icon={<BookOpen />} label="Đọc" onClick={() => router.push(`/tra-cuu-phap-luat/${r.id}?on=${on}`)} /> },
  ]);
  if (!data) return <><PageHeader title={title} /><Skeleton className="h-96" /></>;
  const count = (s: string) => data.items.filter((r) => r.state === s).length;
  const pick = (f: Filter) => setFilter((cur) => (cur === f ? 'all' : f));
  return (
    <>
      <PageHeader title={title} description={project ? `Danh mục văn bản pháp luật dùng chung. Tình trạng tính theo ngày hiệu lực từ – đến tại ${vnDate(on)}; sắp hết là còn ≤ 30 ngày.` : undefined} />
      <ScreenTabs />
      {project ? <ProjectCards data={data} on={on} filter={filter} pick={pick} soon={soon} /> : <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatCard label="Văn bản" value={String(data.items.length)} tone="neutral" onClick={() => setFilter('all')} active={filter === 'all'} />
        <StatCard label={`Còn hiệu lực ngày ${vnDate(on)}`} value={String(count('IN_FORCE'))} tone="success" onClick={() => pick('IN_FORCE')} active={filter === 'IN_FORCE'} />
        <StatCard label="Chưa có hiệu lực" value={String(count('NOT_YET'))} tone="info" onClick={() => pick('NOT_YET')} active={filter === 'NOT_YET'} />
        <StatCard label="Hết hiệu lực" value={String(count('ENDED'))} tone="neutral" onClick={() => pick('ENDED')} active={filter === 'ENDED'} />
      </div>}
      <Card className="p-4">
      <form className="mb-4 grid gap-3 rounded-lg bg-surface-2 p-3 sm:grid-cols-2 lg:grid-cols-6" onSubmit={(e) => { e.preventDefault(); setQ(typed.trim()); }}>
        <div className="lg:col-span-2"><Field label="Từ khoá / số hiệu" htmlFor="lq"><Input id="lq" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Ví dụ: xử phạt xây dựng, 16/2022" /></Field></div>
        <Field label="Ngày áp dụng" htmlFor="lon"><DatePicker id="lon" value={on} onChange={(v) => setOn(v || todayVn())} /></Field>
        <Field label="Loại văn bản" htmlFor="lt"><Select id="lt" value={type} options={[{ value: '', label: 'Tất cả' }, ...Object.entries(data.types).map(([value, label]) => ({ value, label }))]} onChange={setType} /></Field>
        <Field label="Cơ quan ban hành" htmlFor="li"><Select id="li" value={issuer} options={[{ value: '', label: 'Tất cả' }, ...[...new Set(data.items.map((r) => r.issuer).filter(Boolean))].sort().map((v) => ({ value: v, label: v }))]} onChange={setIssuer} /></Field>
        <Field label="Tình trạng tại ngày" htmlFor="ls"><Select id="ls" value={filter === 'all' ? '' : filter} options={[{ value: '', label: 'Tất cả' }, { value: 'IN_FORCE', label: 'Còn hiệu lực' }, { value: 'SOON', label: 'Sắp hết hiệu lực' }, { value: 'NOT_YET', label: 'Chưa có hiệu lực' }, { value: 'ENDED', label: 'Hết hiệu lực' }]} onChange={(v) => setFilter((v || 'all') as Filter)} /></Field>
        {data.canEdit && <Field label="Xác minh" htmlFor="lv"><Select id="lv" value={checked} options={[{ value: '', label: 'Tất cả' }, { value: 'yes', label: 'Đã xác minh' }, { value: 'no', label: 'Chưa xác minh' }]} onChange={setChecked} /></Field>}
        <div className="flex items-end"><Button type="submit"><Search />Tra cứu</Button></div>
      </form>
      {q && rows.some((r) => r.hits.length) ? (
        <div className="flex flex-col gap-3">
          {rows.map((r) => (
            <Card key={r.id} className="p-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <Link href={`/tra-cuu-phap-luat/${r.id}?on=${on}&q=${encodeURIComponent(q)}`} className="font-semibold text-primary hover:underline">{r.number} · <Marked text={r.title} term={q} /></Link>
                <div className="flex gap-1.5"><Badge tone={STATE_TONE[r.state]}>{r.stateLabel}</Badge>{!r.verified && <Badge tone="warning">Chưa xác minh</Badge>}</div>
              </div>
              <div className="text-xs text-muted">{[r.typeLabel, r.issuer, r.validFrom && `hiệu lực ${vnDate(r.validFrom)}`].filter(Boolean).join(' · ')}</div>
              {r.hits.map((h) => (
                <Link key={h.label} href={`/tra-cuu-phap-luat/${r.id}?on=${on}&q=${encodeURIComponent(q)}#${anchor(h.label)}`} className="mt-2 block rounded-md border border-border px-3 py-2 text-sm hover:bg-muted/10">
                  <span className="font-medium">{h.label}</span>{h.heading && `. ${h.heading}`}
                  <div className="mt-0.5 text-muted"><Marked text={h.snippet} term={q} /></div>
                </Link>
              ))}
            </Card>
          ))}
        </div>
      ) : (
      <DataTable
        // no export: the screen has its own Excel button
        noExport
        rows={find.rows}
        search={find.search}
        actions={<span className="flex gap-2">{data.canEdit && <Button size="sm" variant="primary" onClick={() => setByNumber(true)}><FileSearch />Thêm theo số hiệu</Button>}{data.canEdit && <Button size="sm" onClick={() => setAdding(true)}><Plus />Thêm văn bản</Button>}<CsvButton name={`tra-cuu-phap-luat-${on}`} columns={cols} rows={find.rows} />{project && <Button size="sm" onClick={() => downloadXlsx(`Van-ban-phap-luat-${on}`, ['Số hiệu', 'Loại', 'Trích yếu', 'Cơ quan ban hành', 'Ngày ban hành', 'Hiệu lực từ', 'Hiệu lực đến', `Tình trạng ngày ${vnDate(on)}`, 'Xác minh'], rows.map((r) => [r.number, r.typeLabel, r.title, r.issuer, r.issuedOn ? vnDate(r.issuedOn) : null, r.validFrom ? vnDate(r.validFrom) : null, r.validTo ? vnDate(r.validTo) : null, soon(r) ? 'Sắp hết hiệu lực' : r.stateLabel, r.verified ? 'Đã xác minh' : 'Chưa xác minh']))}><FileDown />Xuất Excel</Button>}</span>}
        rowKey={(r) => r.id}
        paging="local"
        onRowClick={(r) => router.push(`/tra-cuu-phap-luat/${r.id}?on=${on}`)}
        emptyText={q ? 'Không có văn bản nào khớp' : 'Kho chưa có văn bản'}
        emptyAction={data.canEdit && !q ? <Button size="sm" variant="primary" onClick={() => setAdding(true)}><Plus />Thêm văn bản</Button> : undefined}
        columns={cols}
      />
      )}
      </Card>
      {byNumber && <GazetteAddDialog onClose={() => setByNumber(false)} onManual={() => { setByNumber(false); setAdding(true); }} onAdded={(id) => router.push(`/tra-cuu-phap-luat/${id}`)} />}
      {adding && <LawSheet initial={null} types={data.types} issuers={data.issuers} onClose={() => setAdding(false)} onSaved={(id) => router.push(`/tra-cuu-phap-luat/${id}`)} />}
    </>
  );
}

/** Their project menu's four effect cards and the warning box, counted on the chosen day. */
function ProjectCards({ data, on, filter, pick, soon }: { data: Data; on: string; filter: Filter; pick: (f: Filter) => void; soon: (r: Row) => boolean }) {
  const n = (s: string) => data.items.filter((r) => r.state === s).length;
  const ending = data.items.filter(soon);
  const unverifiedEnded = data.items.filter((r) => r.state === 'ENDED' && !r.verified).length;
  return (
    <>
      <div className="mb-3 grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatCard label="Còn hiệu lực" value={`${n('IN_FORCE')} văn bản`} hint={`Trên ${data.items.length} văn bản của danh mục`} icon={CheckCircle2} tone="success" onClick={() => pick('IN_FORCE')} active={filter === 'IN_FORCE'} />
        <StatCard label="Sắp hết hiệu lực" value={`${ending.length} văn bản`} hint="Còn ≤ 30 ngày" icon={Hourglass} tone="warning" onClick={() => pick('SOON')} active={filter === 'SOON'} />
        <StatCard label="Hết hiệu lực" value={`${n('ENDED')} văn bản`} hint="Giữ để cảnh báo căn cứ lỗi thời" icon={Archive} tone="danger" onClick={() => pick('ENDED')} active={filter === 'ENDED'} />
        <StatCard label="Chưa có hiệu lực" value={`${n('NOT_YET')} văn bản`} hint="Đã ban hành, hiệu lực từ ngày sau" icon={Clock} tone="info" onClick={() => pick('NOT_YET')} active={filter === 'NOT_YET'} />
      </div>
      <Card className="mb-4 p-4">
        <h3 className="mb-1 text-sm font-semibold text-navy">Cảnh báo hiệu lực</h3>
        <p className="text-sm text-text-2">
          {ending.length ? `${ending.length} văn bản hết hiệu lực trong 30 ngày tới: ${ending.slice(0, 3).map((r) => r.number).join(', ')}${ending.length > 3 ? '…' : ''}.` : 'Không có văn bản sắp hết hiệu lực trong 30 ngày tới.'}
          {' '}{unverifiedEnded ? `${unverifiedEnded} văn bản hết hiệu lực chưa xác minh, cần rà soát danh mục.` : 'Không có văn bản cần rà soát danh mục.'}
        </p>
      </Card>
    </>
  );
}
