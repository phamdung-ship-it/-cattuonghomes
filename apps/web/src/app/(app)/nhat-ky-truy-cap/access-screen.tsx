'use client';

import { Badge, Card, CardContent, CardHeader, DataTable, DatePicker, Field, formatDate, formatDateTime, PageHeader, Skeleton, StatCard, Tabs, useData } from '@home/ui';
import { Ban, Eye, KeyRound } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { ROLE_LABEL } from '@/lib/control';

interface Report {
  from: string; to: string;
  failedBursts: { ip: string; hour: string; count: number }[];
  offHours: { userId: string | null; name: string; at: string; ip: string | null; what: string }[];
  heavy: { userId: string; name: string; day: string; count: number }[];
  denied: { id: string; at: string; name: string; method: string; path: string; ip: string | null; what: string }[];
  changes: { id: string; at: string; status: string; appliedAt: string | null; seat: string; by: string; approvalId: string | null; added: string[]; removed: string[]; roleBefore: string; roleAfter: string }[];
  holders: { id: string; at: string; name: string; method: string; path: string }[];
  totals: { failed: number; sensitiveReads: number; denied: number };
}
const STATUS: Record<string, string> = { PENDING: 'Chờ Giám đốc Khối duyệt', APPLIED: 'Đã áp dụng', REJECTED: 'Không duyệt' };
const METHOD: Record<string, string> = { POST: 'Thêm', PATCH: 'Sửa', PUT: 'Sửa', DELETE: 'Xoá' };
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' });
const weekAgo = () => new Date(Date.now() - 6 * 86_400_000).toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' });

/** IC-04 «Nhật ký, phân quyền»: abnormal access, refused calls, and every change to who may do what. */
export function AccessScreen() {
  const params = useSearchParams();
  const [tab, setTab] = useState<'access' | 'changes'>(params.get('tab') === 'changes' ? 'changes' : 'access');
  const [from, setFrom] = useState(weekAgo());
  const [to, setTo] = useState(today());
  const { data: r } = useData<Report>(`/api/control/access?from=${from}&to=${to}`);
  const { data: perms } = useData<{ items: { key: string; feature: string; action: string }[] }>('/api/permissions');
  const label = (k: string) => { const p = perms?.items.find((x) => x.key === k); return p ? `${p.feature} · ${p.action}` : k; };
  return (
    <>
      <PageHeader title="Nhật ký, phân quyền" actions={<div className="flex flex-wrap items-end gap-2"><Field label="Từ ngày" htmlFor="af"><DatePicker id="af" value={from} onChange={setFrom} /></Field><Field label="Đến ngày" htmlFor="at"><DatePicker id="at" value={to} onChange={setTo} /></Field></div>} />
      <div className="mb-4"><Tabs tabs={[{ value: 'access', label: 'Truy cập bất thường' }, { value: 'changes', label: 'Thay đổi phân quyền', count: r?.changes.length }]} value={tab} onChange={setTab} /></div>
      {!r ? <Skeleton className="h-96" /> : tab === 'access' ? (
        <div className="grid gap-4">
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-3">
            <StatCard label="Đăng nhập sai" value={String(r.totals.failed)} hint={`${r.failedBursts.length} đợt dồn dập`} icon={KeyRound} tone={r.failedBursts.length ? 'danger' : 'success'} />
            <StatCard label="Lượt xem dữ liệu nhạy cảm" value={String(r.totals.sensitiveReads)} hint={`${r.heavy.length} người xem nhiều bất thường`} icon={Eye} tone={r.heavy.length ? 'warning' : 'info'} />
            <StatCard label="Bị từ chối quyền" value={String(r.totals.denied)} icon={Ban} tone={r.totals.denied ? 'warning' : 'success'} />
          </div>
          <div className="grid gap-4 xl:grid-cols-2">
            <Card>
              <CardHeader title="Đăng nhập sai dồn dập" />
              <CardContent>
                {/* short list: report section, capped by the API. */}
                <DataTable columns={[
                  { id: 'h', header: 'Giờ', value: (x) => `${formatDate(x.hour.slice(0, 10))} ${x.hour.slice(11)}h` },
                  { id: 'i', header: 'Địa chỉ IP', kind: 'code', value: (x) => x.ip },
                  { id: 'c', header: 'Số lần', kind: 'number', cell: (x) => <span className="text-danger">{x.count}</span> },
                ]} rows={r.failedBursts} rowKey={(x) => `${x.ip}${x.hour}`} emptyText="Không có" />
              </CardContent>
            </Card>
            <Card>
              <CardHeader title="Xem dữ liệu nhạy cảm nhiều trong ngày" />
              <CardContent>
                {/* short list: report section, capped by the API. */}
                <DataTable columns={[
                  { id: 'd', header: 'Ngày', kind: 'date', value: (x) => formatDate(x.day) },
                  { id: 'n', header: 'Người dùng', value: (x) => x.name },
                  { id: 'c', header: 'Lượt xem', kind: 'number', cell: (x) => <span className="text-warning">{x.count}</span> },
                ]} rows={r.heavy} rowKey={(x) => `${x.userId}${x.day}`} emptyText="Không có" />
              </CardContent>
            </Card>
            <Card>
              <CardHeader title="Ngoài giờ 06:00 – 22:00" />
              <CardContent>
                {/* short list: report section, capped by the API. */}
                <DataTable columns={[
                  { id: 't', header: 'Thời điểm', kind: 'date', value: (x) => formatDateTime(x.at) },
                  { id: 'n', header: 'Người dùng', value: (x) => x.name || null },
                  { id: 'w', header: 'Thao tác', value: (x) => x.what },
                  { id: 'i', header: 'IP', kind: 'code', value: (x) => x.ip },
                ]} rows={r.offHours} rowKey={(x) => `${x.at}${x.what}${x.userId}`} emptyText="Không có" />
              </CardContent>
            </Card>
            <Card>
              <CardHeader title="Bị từ chối quyền" />
              <CardContent>
                {/* short list: report section, capped by the API. */}
                <DataTable columns={[
                  { id: 't', header: 'Thời điểm', kind: 'date', value: (x) => formatDateTime(x.at) },
                  { id: 'n', header: 'Người dùng', value: (x) => x.name || null },
                  { id: 'p', header: 'Việc bị chặn', cell: (x) => <span title={`${x.method} ${x.path}`}>{x.what}</span>, value: (x) => x.what },
                ]} rows={r.denied} rowKey={(x) => x.id} emptyText="Không có" />
              </CardContent>
            </Card>
          </div>
        </div>
      ) : (
        <div className="grid gap-4">
          <Card>
            <CardHeader title="Thay đổi quyền của vị trí" />
            <CardContent>
              {/* short list: report section, capped by the API. */}
              <DataTable columns={[
                { id: 't', header: 'Thời điểm', kind: 'date', value: (x) => formatDateTime(x.at) },
                { id: 's', header: 'Vị trí', value: (x) => x.seat },
                { id: 'c', header: 'Thay đổi', cell: (x) => <div className="text-sm">{x.added.map((k) => <div key={k}>+ {label(k)}</div>)}{x.removed.map((k) => <div key={k} className="text-muted">− {label(k)}</div>)}{x.roleBefore !== x.roleAfter && <div>Thẩm quyền duyệt: {ROLE_LABEL[x.roleBefore]} → {ROLE_LABEL[x.roleAfter]}</div>}</div> },
                { id: 'b', header: 'Người đề nghị', value: (x) => x.by },
                { id: 'st', header: 'Trạng thái', kind: 'status', cell: (x) => (x.approvalId ? <Link href={`/phe-duyet/${x.approvalId}`}><Badge>{STATUS[x.status]}</Badge></Link> : <Badge>{STATUS[x.status]}</Badge>) },
              ]} rows={r.changes} rowKey={(x) => x.id} emptyText="Không có thay đổi quyền" />
            </CardContent>
          </Card>
          <Card>
            <CardHeader title="Thay đổi người giữ vị trí, ủy quyền" />
            <CardContent>
              {/* short list: report section, capped by the API. */}
              <DataTable columns={[
                { id: 't', header: 'Thời điểm', kind: 'date', value: (x) => formatDateTime(x.at) },
                { id: 'n', header: 'Người thực hiện', value: (x) => x.name || null },
                { id: 'm', header: 'Thao tác', value: (x) => `${METHOD[x.method] ?? x.method} ${x.path.startsWith('/delegations') ? 'ủy quyền' : 'người giữ vị trí'}` },
              ]} rows={r.holders} rowKey={(x) => x.id} emptyText="Không có" />
            </CardContent>
          </Card>
        </div>
      )}
    </>
  );
}
