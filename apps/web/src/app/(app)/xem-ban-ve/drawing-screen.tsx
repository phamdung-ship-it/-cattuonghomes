'use client';

import { Button, Card, Checkbox, Input, PageHeader, Skeleton, useData } from '@home/ui';
import { Eye, EyeOff, Maximize, Ruler } from 'lucide-react';
import dynamic from 'next/dynamic';
import { useState } from 'react';
import { usePoll } from '@/lib/bim';
import { quantity } from '@/lib/design-track';
import type { Point } from './canvas-2d';

const Canvas2D = dynamic(() => import('./canvas-2d'), { ssr: false, loading: () => <Skeleton className="h-full min-h-96" /> });

interface View { id: string; code: string; status: string; message: string; fileName: string; format: string; nLayers: number | null; nEntities: number | null; units: { label?: string; meters_per_unit?: number | null; is_assumed?: boolean } | null; error: string | null; dataPath: string | null; converter: string }
const PHASE: Record<string, string> = { fetch: 'Đang tải', parse: 'Đang đọc bản vẽ', font: 'Đang nạp phông chữ', prepare: 'Đang dựng hình' };

/** D12 «Xem bản vẽ DWG/DXF»: pan, zoom, layers on and off, a distance between two points. */
export function DrawingScreen({ id }: { id: string }) {
  const { data: v, reload } = useData<View>(id ? `/api/drawing-views/${id}` : null);
  usePoll(!!v && (v.status === 'QUEUED' || v.status === 'RUNNING'), reload, 2000);
  const [layers, setLayers] = useState<{ name: string; color: number }[]>([]);
  const [on, setOn] = useState<Record<string, boolean>>({});
  const [q, setQ] = useState('');
  const [fit, setFit] = useState(0);
  const [measuring, setMeasuring] = useState(false);
  const [pts, setPts] = useState<Point[]>([]);
  const [status, setStatus] = useState('');
  const [error, setError] = useState<string | null>(null);
  if (!id) return <Card className="p-6 text-sm text-muted">Chưa chọn bản vẽ. Mở từ nút «Xem bản vẽ» của tệp DWG hoặc DXF trong hồ sơ thiết kế.</Card>;
  if (!v) return <Skeleton className="h-96" />;
  const mpu = v.units?.meters_per_unit ?? null;
  const dist = pts.length === 2 ? Math.hypot(pts[1]!.x - pts[0]!.x, pts[1]!.y - pts[0]!.y) : null;
  const all = (b: boolean) => setOn(Object.fromEntries(layers.map((l) => [l.name, b])));
  const shown = layers.filter((l) => !q || l.name.toLowerCase().includes(q.toLowerCase()));
  return (
    <>
      <PageHeader title={`Xem bản vẽ · ${v.fileName}`} description={[v.code, v.format.toUpperCase(), v.nLayers != null ? `${v.nLayers} lớp` : null, v.nEntities != null ? `${v.nEntities} đối tượng` : null, v.units?.label ? `đơn vị ${v.units.label}${v.units.is_assumed ? ' (giả định)' : ''}` : null].filter(Boolean).join(' · ')}
        actions={v.status === 'DONE' && <div className="flex gap-2"><Button onClick={() => setFit((x) => x + 1)}><Maximize />Vừa khung</Button><Button variant={measuring ? 'primary' : undefined} onClick={() => { setMeasuring(!measuring); setPts([]); }}><Ruler />Đo khoảng cách</Button></div>} />
      {v.status !== 'DONE' ? (
        <Card className="p-6 text-sm">{v.status === 'FAILED' ? <span className="text-danger">{v.error}</span> : <><b className="text-navy">Đang chuyển bản vẽ</b> · {v.message || 'Đang chờ'}</>}</Card>
      ) : (
        <div className="grid gap-4 min-[1100px]:grid-cols-[1fr_18rem]">
          <Card className="relative h-[75vh] overflow-hidden p-0">
            {error ? <div className="flex h-full items-center justify-center p-6 text-sm text-danger">{error}</div> : (
              <Canvas2D dataUrl={v.dataPath!} layersOn={on} fitCommand={fit} measuring={measuring} onProgress={(ph) => setStatus(PHASE[ph] ?? '')} onReady={() => setStatus('')} onError={setError} onMeasure={setPts}
                onLayers={(l) => { setLayers(l); setOn((o) => ({ ...Object.fromEntries(l.map((x) => [x.name, true])), ...o })); }} />
            )}
            {status && <div className="absolute left-3 top-3 rounded-md bg-card px-2 py-1 text-xs text-muted shadow-pop">{status}…</div>}
            {measuring && <div className="absolute bottom-3 left-3 rounded-md bg-card px-3 py-2 text-sm shadow-pop">{dist == null ? 'Bấm hai điểm trên bản vẽ để đo' : mpu ? `${quantity(dist * mpu)} m` : `${quantity(dist)} đơn vị bản vẽ`}</div>}
          </Card>
          <Card className="flex max-h-[75vh] flex-col gap-2 p-3">
            <div className="flex items-center gap-2"><h3 className="font-semibold text-navy">Lớp</h3><span className="text-xs text-muted">{layers.length}</span>
              <Button size="sm" variant="ghost" className="ml-auto" aria-label="Hiện mọi lớp" onClick={() => all(true)}><Eye /></Button><Button size="sm" variant="ghost" aria-label="Ẩn mọi lớp" onClick={() => all(false)}><EyeOff /></Button></div>
            <Input placeholder="Tìm lớp" value={q} onChange={(e) => setQ(e.target.value)} />
            <div className="flex flex-col gap-1 overflow-y-auto">
              {shown.map((l) => <Checkbox key={l.name} checked={on[l.name] !== false} onChange={(b) => setOn({ ...on, [l.name]: b })}><span className="truncate">{l.name}</span></Checkbox>)}
            </div>
          </Card>
        </div>
      )}
    </>
  );
}
