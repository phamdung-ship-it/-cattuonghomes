'use client';

import { Badge, Button, Card, CardContent, CardHeader, Checkbox, CopyButton, Field, FilePicker, Input, PageHeader, PasswordInput, Skeleton, StatCard, api, cn, formatDateTime, toast, useData } from '@home/ui';
import { AlertTriangle, CheckCircle2, Clock, Link2, RefreshCw, ShieldCheck } from 'lucide-react';
import { useEffect, useState } from 'react';

type Kind = 'SERVICE_ACCOUNT' | 'OAUTH';
interface DriveSetting {
  kind: Kind | null;
  folderId: string | null;
  enabled: boolean;
  serviceAccountEmail: string | null;
  clientId: string | null;
  hasClientSecret: boolean;
  connected: boolean;
  redirectUri: string;
  lastRunAt: string | null;
  lastError: string | null;
  synced: number;
  waiting: number;
  failed: number;
}

const KINDS: { value: Kind; title: string; hint: string }[] = [
  { value: 'SERVICE_ACCOUNT', title: 'Email công ty (Google Workspace)', hint: 'Tệp khoá .json + Bộ nhớ dùng chung' },
  { value: 'OAUTH', title: 'Gmail cá nhân', hint: 'Client ID, Client Secret + bấm Cho phép' },
];

export function DriveSyncScreen() {
  const { data, setData } = useData<DriveSetting>('/api/drive/settings');
  const [kind, setKind] = useState<Kind>('SERVICE_ACCOUNT');
  const [folder, setFolder] = useState('');
  const [enabled, setEnabled] = useState(true);
  const [keyFile, setKeyFile] = useState<File | null>(null);
  const [clientId, setClientId] = useState('');
  const [clientSecret, setClientSecret] = useState('');
  const [busy, setBusy] = useState('');

  useEffect(() => {
    if (!data) return;
    setKind(data.kind ?? 'SERVICE_ACCOUNT');
    setFolder(data.folderId ?? '');
    setEnabled(data.kind ? data.enabled : true);
    setClientId(data.clientId ?? '');
  }, [data?.kind, data?.folderId, data?.enabled, data?.clientId]);

  // Google sends the browser back here after «Cho phép».
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    if (q.get('ket-noi') === 'ok') toast.success('Đã kết nối Google Drive');
    if (q.get('loi')) toast.error(q.get('loi')!);
    if (q.size) window.history.replaceState(null, '', window.location.pathname);
  }, []);

  const act = async (name: string, run: () => Promise<void>) => {
    setBusy(name);
    try {
      await run();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy('');
    }
  };

  const save = () => act('save', async () => {
    const serviceAccountJson = kind === 'SERVICE_ACCOUNT' && keyFile ? await keyFile.text() : undefined;
    const body = { kind, folder, enabled, serviceAccountJson, ...(kind === 'OAUTH' && { clientId, clientSecret: clientSecret || undefined }) };
    setData(await api<DriveSetting>('/api/drive/settings', { method: 'PUT', body }));
    setKeyFile(null);
    setClientSecret('');
    toast.success('Đã lưu');
  });
  const check = () => act('check', async () => {
    const r = await api<{ folderName: string }>('/api/drive/check', { method: 'POST' });
    toast.success(`Kết nối tốt: thư mục «${r.folderName}»`);
  });
  const sync = () => act('sync', async () => {
    setData(await api<DriveSetting>('/api/drive/sync', { method: 'POST' }));
    toast.success('Đang đồng bộ');
  });
  const connect = () => act('connect', async () => {
    window.location.href = (await api<{ url: string }>('/api/drive/oauth/start')).url;
  });

  const savedKind = data?.kind === kind;
  const canSave = !!folder.trim() && (kind === 'SERVICE_ACCOUNT' ? !!keyFile || (savedKind && !!data?.serviceAccountEmail) : !!clientId.trim() && (!!clientSecret || (savedKind && !!data?.hasClientSecret)));

  return (
    <>
      <PageHeader title="Đồng bộ Google Drive" />
      {!data ? <Skeleton className="h-40" /> : (
        <div className="grid max-w-4xl gap-5">
          <Card>
            <CardContent className="space-y-4 pt-5">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={data.connected ? (data.enabled ? 'success' : 'neutral') : 'warning'}>{data.connected ? (data.enabled ? 'Đang đồng bộ' : 'Đã kết nối, đang tắt') : 'Chưa kết nối'}</Badge>
                {data.serviceAccountEmail && data.kind === 'SERVICE_ACCOUNT' && <span className="text-sm text-muted">{data.serviceAccountEmail}</span>}
                {data.lastRunAt && <span className="text-sm text-muted">· lần chạy cuối {formatDateTime(data.lastRunAt)}</span>}
              </div>
              {data.lastError && <Badge tone="danger">{data.lastError}</Badge>}
              <div className="grid gap-3 sm:grid-cols-3">
                <StatCard label="Đã đồng bộ" value={String(data.synced)} icon={CheckCircle2} tone="success" />
                <StatCard label="Đang chờ" value={String(data.waiting)} icon={Clock} tone="info" />
                <StatCard label="Lỗi, sẽ thử lại" value={String(data.failed)} icon={AlertTriangle} tone={data.failed ? 'danger' : 'neutral'} />
              </div>
              <div className="flex flex-wrap gap-2">
                <Button variant="secondary" disabled={!data.connected || !!busy} onClick={check}><ShieldCheck />{busy === 'check' ? 'Đang kiểm tra…' : 'Kiểm tra kết nối'}</Button>
                <Button variant="secondary" disabled={!data.connected || !data.enabled || !!busy} onClick={sync}><RefreshCw />{busy === 'sync' ? 'Đang gửi…' : 'Đồng bộ lại'}</Button>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader title="Tài khoản Google" />
            <CardContent className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2" role="radiogroup" aria-label="Loại tài khoản">
                {KINDS.map((k) => (
                  <button key={k.value} type="button" role="radio" aria-checked={kind === k.value} onClick={() => setKind(k.value)}
                    className={cn('rounded-lg border p-4 text-left transition', kind === k.value ? 'border-primary bg-primary-soft' : 'border-border hover:border-border-strong')}>
                    <div className="font-semibold">{k.title}</div>
                    <div className="text-sm text-muted">{k.hint}</div>
                  </button>
                ))}
              </div>

              {kind === 'SERVICE_ACCOUNT' ? (
                <Field label="Tệp khoá tài khoản dịch vụ (.json)" htmlFor="saKey">
                  <FilePicker id="saKey" accept=".json,application/json" file={keyFile} onChange={setKeyFile} />
                  {!keyFile && savedKind && data.serviceAccountEmail && <p className="mt-1 text-sm text-muted">Đã lưu khoá của {data.serviceAccountEmail}</p>}
                </Field>
              ) : (
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Client ID" htmlFor="clientId">
                    <Input id="clientId" autoComplete="off" value={clientId} onChange={(e) => setClientId(e.target.value)} />
                  </Field>
                  <Field label="Client Secret" htmlFor="clientSecret">
                    <PasswordInput id="clientSecret" autoComplete="off" placeholder={savedKind && data.hasClientSecret ? 'Đã lưu, nhập để đổi' : ''} value={clientSecret} onChange={(e) => setClientSecret(e.target.value)} />
                  </Field>
                  <div className="sm:col-span-2">
                    <Field label="URI chuyển hướng (dán vào Google Cloud)" htmlFor="redirectUri">
                      <div className="flex gap-2">
                        <Input id="redirectUri" readOnly value={data.redirectUri} />
                        <CopyButton text={data.redirectUri} />
                      </div>
                    </Field>
                  </div>
                </div>
              )}

              <Field label="Đường dẫn thư mục Google Drive" htmlFor="folder">
                <Input id="folder" placeholder="https://drive.google.com/drive/folders/..." value={folder} onChange={(e) => setFolder(e.target.value)} />
              </Field>
              <Checkbox checked={enabled} onChange={setEnabled}>Bật đồng bộ</Checkbox>

              <div className="flex flex-wrap gap-2">
                <Button variant="primary" disabled={!canSave || !!busy} onClick={save}>{busy === 'save' ? 'Đang lưu…' : 'Lưu'}</Button>
                {kind === 'OAUTH' && (
                  <Button variant="secondary" disabled={!savedKind || !data.hasClientSecret || !!busy} onClick={connect}><Link2 />{data.connected && savedKind ? 'Kết nối lại với Google' : 'Kết nối với Google'}</Button>
                )}
              </div>
            </CardContent>
          </Card>
        </div>
      )}
    </>
  );
}
