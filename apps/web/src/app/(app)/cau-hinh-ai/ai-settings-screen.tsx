'use client';

import { Badge, Button, Card, CardContent, CardHeader, Field, PageHeader, PasswordInput, Select, Skeleton, api, confirm, toast, useData } from '@home/ui';
import { useState } from 'react';
import { vnDate } from '@/lib/schedule';

interface AiSetting {
  source: 'web' | 'env' | 'none';
  hint: string | null;
  updatedAt: string | null;
  envKey: boolean;
  monthlyTokens: number;
  usedTokens: number;
}

const CAPS = [0, 5, 10, 20, 50, 100, 200].map((m) => ({ value: String(m * 1_000_000), label: m ? `${m} triệu token / tháng` : 'Tắt đọc tài liệu bằng AI' }));
const millions = (n: number) => `${(n / 1_000_000).toLocaleString('vi-VN', { maximumFractionDigits: 1 })} triệu`;

const SOURCE: Record<AiSetting['source'], { label: string; tone: 'success' | 'info' | 'warning' }> = {
  web: { label: 'Đang dùng key nhập trên web', tone: 'success' },
  env: { label: 'Đang dùng key cài trên máy chủ', tone: 'info' },
  none: { label: 'Chưa có mã kết nối, việc tự đọc và phân loại tài liệu nạp vào đang tắt', tone: 'warning' },
};

export function AiSettingsScreen() {
  const { data, setData } = useData<AiSetting>('/api/ai-settings');
  const [key, setKey] = useState('');

  const save = async () => {
    try {
      setData(await api<AiSetting>('/api/ai-settings', { method: 'PUT', body: { apiKey: key } }));
      setKey('');
      toast.success('Đã kiểm tra và lưu key');
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  const clear = async () => {
    if (!(await confirm(data?.envKey ? 'Xoá key trên web và quay lại key cài trên máy chủ?' : 'Xoá key trên web? Máy chủ không có key dự phòng nên các tính năng AI sẽ tắt.', { confirmLabel: 'Xoá key', danger: true }))) return;
    try {
      setData(await api<AiSetting>('/api/ai-settings', { method: 'DELETE' }));
      toast.success('Đã xoá key trên web');
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const setCap = async (v: string) => {
    try {
      setData(await api<AiSetting>('/api/ai-settings/cap', { method: 'PUT', body: { monthlyTokens: Number(v) } }));
      toast.success('Đã đổi hạn mức');
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  const pct = data && data.monthlyTokens ? Math.min(100, Math.round((data.usedTokens / data.monthlyTokens) * 100)) : 100;

  return (
    <>
      <PageHeader title="Cấu hình AI" />
      <Card className="max-w-2xl">
        <CardContent className="space-y-4 pt-5">
          {!data ? <Skeleton className="h-28" /> : (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={SOURCE[data.source].tone}>{SOURCE[data.source].label}</Badge>
                {data.hint && <span className="text-sm text-muted">{data.hint}</span>}
                {data.source === 'web' && data.updatedAt && <span className="text-sm text-muted">· cập nhật {vnDate(data.updatedAt.slice(0, 10))}</span>}
              </div>
              <Field label="Mã kết nối dịch vụ AI (OpenAI) mới" htmlFor="apiKey">
                <PasswordInput id="apiKey" autoComplete="off" placeholder="sk-..." value={key} onChange={(e) => setKey(e.target.value)} />
              </Field>
              <div className="flex flex-wrap gap-2">
                <Button variant="primary" disabled={key.trim().length < 20} onClick={save}>Kiểm tra và lưu</Button>
                {data.source === 'web' && <Button variant="secondary" onClick={clear}>Xoá key trên web</Button>}
              </div>
            </>
          )}
        </CardContent>
      </Card>
      <Card className="mt-5 max-w-2xl">
        <CardHeader title="Hạn mức AI đọc tài liệu" description="Hết hạn mức thì tài liệu mới vẫn vào Hộp nạp, chờ đọc khi nâng hạn mức hoặc sang tháng sau" />
        <CardContent className="space-y-3">
          {!data ? <Skeleton className="h-16" /> : (
            <>
              <div className="flex items-baseline justify-between text-sm">
                <span>Tháng này đã dùng <strong>{millions(data.usedTokens)}</strong> / {millions(data.monthlyTokens)} token</span>
                <Badge tone={pct >= 100 ? 'danger' : pct >= 80 ? 'warning' : 'success'}>{pct}%</Badge>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-surface-2"><div className={`h-full ${pct >= 100 ? 'bg-danger' : pct >= 80 ? 'bg-warning' : 'bg-success'}`} style={{ width: `${pct}%` }} /></div>
              <Field label="Hạn mức mỗi tháng" htmlFor="cap">
                <Select id="cap" value={String(data.monthlyTokens)} options={CAPS.some((c) => c.value === String(data.monthlyTokens)) ? CAPS : [...CAPS, { value: String(data.monthlyTokens), label: `${millions(data.monthlyTokens)} token / tháng` }]} onChange={setCap} />
              </Field>
            </>
          )}
        </CardContent>
      </Card>
    </>
  );
}
