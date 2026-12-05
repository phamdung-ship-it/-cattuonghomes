'use client';

import { Badge, Button, Card, CardContent, CardHeader, Checkbox, CopyButton, Field, Input, PageHeader, PasswordInput, Skeleton, api, confirm, formatDateTime, toast, useData } from '@home/ui';
import { Link2, Plus, ShieldCheck, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';

interface Oa {
  id: string;
  label: string;
  appId: string;
  hasAppSecret: boolean;
  hasOaSecret: boolean;
  oaId: string | null;
  oaName: string;
  connected: boolean;
  connectedAt: string | null;
  lastEventAt: string | null;
  lastError: string | null;
  followers: number;
}
interface Settings {
  callbackUrl: string;
  webhookUrl: string;
  oas: Oa[];
  zns: { hasApiKey: boolean; hasSecretKey: boolean; oaId: string; sandbox: boolean };
}

const run = async (setBusy: (v: string) => void, name: string, fn: () => Promise<void>) => {
  setBusy(name);
  try {
    await fn();
  } catch (e) {
    toast.error((e as Error).message);
  } finally {
    setBusy('');
  }
};

function OaCard({ oa, onSaved }: { oa: Oa | null; onSaved: (s: Settings) => void }) {
  const [label, setLabel] = useState(oa?.label ?? '');
  const [appId, setAppId] = useState(oa?.appId ?? '');
  const [appSecret, setAppSecret] = useState('');
  const [oaSecret, setOaSecret] = useState('');
  const [busy, setBusy] = useState('');
  const id = oa?.id ?? 'new';

  const save = () => run(setBusy, 'save', async () => {
    const body = { label, appId, appSecret: appSecret || undefined, oaSecret: oaSecret || undefined };
    onSaved(await api<Settings>(oa ? `/api/zalo/oas/${oa.id}` : '/api/zalo/oas', { method: oa ? 'PUT' : 'POST', body }));
    setAppSecret('');
    setOaSecret('');
    if (!oa) { setLabel(''); setAppId(''); }
    toast.success('Đã lưu');
  });
  const connect = () => run(setBusy, 'connect', async () => {
    window.location.href = (await api<{ url: string }>(`/api/zalo/oas/${oa!.id}/connect`)).url;
  });
  const check = () => run(setBusy, 'check', async () => {
    const r = await api<{ name: string }>(`/api/zalo/oas/${oa!.id}/check`, { method: 'POST' });
    toast.success(`Kết nối tốt: ${r.name}`);
  });
  const remove = () => run(setBusy, 'remove', async () => {
    if (!(await confirm(`Xóa OA «${oa!.oaName || oa!.label}»? Tin nhắn mới của OA này sẽ không vào app nữa.`, { danger: true }))) return;
    onSaved(await api<Settings>(`/api/zalo/oas/${oa!.id}`, { method: 'DELETE' }));
  });

  const canSave = !!appId.trim() && (!!oa?.hasAppSecret || !!appSecret);
  return (
    <Card>
      <CardHeader
        title={oa ? oa.oaName || oa.label || `Ứng dụng ${oa.appId}` : 'Thêm Zalo OA'}
        actions={oa && (
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={oa.connected ? (oa.lastError ? 'danger' : 'success') : 'warning'}>{oa.connected ? (oa.lastError ? 'Lỗi kết nối' : 'Đã kết nối') : 'Chưa kết nối'}</Badge>
            {oa.connected && <span className="text-sm text-muted">{oa.followers} khách · tin cuối {oa.lastEventAt ? formatDateTime(oa.lastEventAt) : 'chưa có'}</span>}
          </div>
        )}
      />
      <CardContent className="space-y-4">
        {oa?.lastError && <Badge tone="danger">{oa.lastError}</Badge>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Tên gợi nhớ" htmlFor={`label-${id}`}>
            <Input id={`label-${id}`} placeholder="VD: OA Thống Nhất" value={label} onChange={(e) => setLabel(e.target.value)} />
          </Field>
          <Field label="App ID" htmlFor={`app-${id}`}>
            <Input id={`app-${id}`} autoComplete="off" inputMode="numeric" value={appId} onChange={(e) => setAppId(e.target.value)} />
          </Field>
          <Field label="Khóa bí mật của ứng dụng" htmlFor={`secret-${id}`}>
            <PasswordInput id={`secret-${id}`} autoComplete="off" placeholder={oa?.hasAppSecret ? 'Đã lưu, nhập để đổi' : ''} value={appSecret} onChange={(e) => setAppSecret(e.target.value)} />
          </Field>
          <Field label="OA Secret Key (mục Webhook)" htmlFor={`oas-${id}`}>
            <PasswordInput id={`oas-${id}`} autoComplete="off" placeholder={oa?.hasOaSecret ? 'Đã lưu, nhập để đổi' : ''} value={oaSecret} onChange={(e) => setOaSecret(e.target.value)} />
          </Field>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" disabled={!canSave || !!busy} onClick={save}>{!oa && <Plus />}{busy === 'save' ? 'Đang lưu…' : oa ? 'Lưu' : 'Thêm OA'}</Button>
          {oa && (
            <>
              <Button variant="secondary" disabled={!oa.hasAppSecret || !!busy} onClick={connect}><Link2 />{oa.connected ? 'Kết nối lại' : 'Kết nối Zalo OA'}</Button>
              <Button variant="secondary" disabled={!oa.connected || !!busy} onClick={check}><ShieldCheck />{busy === 'check' ? 'Đang kiểm tra…' : 'Kiểm tra kết nối'}</Button>
              <Button variant="ghost" disabled={!!busy} onClick={remove}><Trash2 />Xóa</Button>
            </>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

function ZnsCard({ data, onSaved }: { data: Settings; onSaved: (s: Settings) => void }) {
  const [apiKey, setApiKey] = useState('');
  const [secretKey, setSecretKey] = useState('');
  const [oaId, setOaId] = useState(data.zns.oaId);
  const [sandbox, setSandbox] = useState(data.zns.sandbox);
  const [busy, setBusy] = useState('');
  const save = () => run(setBusy, 'save', async () => {
    onSaved(await api<Settings>('/api/zalo/zns', { method: 'PUT', body: { apiKey: apiKey || undefined, secretKey: secretKey || undefined, oaId, sandbox } }));
    setApiKey('');
    setSecretKey('');
    toast.success('Đã lưu');
  });
  const check = () => run(setBusy, 'check', async () => {
    const r = await api<{ balance: number }>('/api/zalo/zns/check', { method: 'POST' });
    toast.success(`Khóa đúng. Số dư eSMS: ${r.balance.toLocaleString('vi-VN')} đ`);
  });
  const ready = data.zns.hasApiKey && data.zns.hasSecretKey;
  return (
    <Card>
      <CardHeader title="Tin ZNS qua eSMS" actions={<Badge tone={ready ? 'success' : 'warning'}>{ready ? (data.zns.sandbox ? 'Đã có khóa · chế độ thử' : 'Đã có khóa') : 'Chưa có khóa'}</Badge>} />
      <CardContent className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="API Key" htmlFor="esms-key">
            <PasswordInput id="esms-key" autoComplete="off" placeholder={data.zns.hasApiKey ? 'Đã lưu, nhập để đổi' : ''} value={apiKey} onChange={(e) => setApiKey(e.target.value)} />
          </Field>
          <Field label="Secret Key" htmlFor="esms-secret">
            <PasswordInput id="esms-secret" autoComplete="off" placeholder={data.zns.hasSecretKey ? 'Đã lưu, nhập để đổi' : ''} value={secretKey} onChange={(e) => setSecretKey(e.target.value)} />
          </Field>
          <Field label="Mã OA gửi ZNS" htmlFor="esms-oa">
            <Input id="esms-oa" autoComplete="off" inputMode="numeric" value={oaId} onChange={(e) => setOaId(e.target.value)} />
          </Field>
        </div>
        <Checkbox checked={sandbox} onChange={setSandbox}>Chế độ thử (eSMS nhận nhưng không gửi tới khách)</Checkbox>
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" disabled={!!busy || (!ready && (!apiKey || !secretKey))} onClick={save}>{busy === 'save' ? 'Đang lưu…' : 'Lưu'}</Button>
          <Button variant="secondary" disabled={!ready || !!busy} onClick={check}><ShieldCheck />{busy === 'check' ? 'Đang kiểm tra…' : 'Kiểm tra khóa'}</Button>
        </div>
      </CardContent>
    </Card>
  );
}

export function ZaloScreen() {
  const { data, setData } = useData<Settings>('/api/zalo/settings');

  // Zalo sends the browser back here after «Cho phép».
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    if (q.get('ket-noi') === 'ok') toast.success('Đã kết nối Zalo OA');
    if (q.get('loi')) toast.error(q.get('loi')!);
    if (q.size) window.history.replaceState(null, '', window.location.pathname);
  }, []);

  return (
    <>
      <PageHeader title="Kết nối Zalo" />
      {!data ? <Skeleton className="h-40" /> : (
        <div className="grid max-w-4xl gap-5">
          <Card>
            <CardHeader title="Dán vào trang ứng dụng trên Zalo for Developers" />
            <CardContent className="grid gap-4 sm:grid-cols-2">
              <Field label="Callback URL (Đăng nhập › Official Account)" htmlFor="callback">
                <div className="flex gap-2"><Input id="callback" readOnly value={data.callbackUrl} /><CopyButton text={data.callbackUrl} /></div>
              </Field>
              <Field label="Webhook URL" htmlFor="webhook">
                <div className="flex gap-2"><Input id="webhook" readOnly value={data.webhookUrl} /><CopyButton text={data.webhookUrl} /></div>
              </Field>
            </CardContent>
          </Card>
          {data.oas.map((oa) => <OaCard key={`${oa.id}-${oa.appId}`} oa={oa} onSaved={setData} />)}
          <OaCard key={`new-${data.oas.length}`} oa={null} onSaved={setData} />
          <ZnsCard data={data} onSaved={setData} />
        </div>
      )}
    </>
  );
}
