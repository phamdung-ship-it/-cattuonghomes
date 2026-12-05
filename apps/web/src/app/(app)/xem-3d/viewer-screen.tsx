'use client';

import { api, Badge, Button, Card, Checkbox, PageHeader, Skeleton, useData } from '@home/ui';
import { Maximize, Eye, RotateCcw } from 'lucide-react';
import dynamic from 'next/dynamic';
import { useMemo, useState } from 'react';
import { classLabel, usePoll } from '@/lib/bim';
import { quantity } from '@/lib/design-track';
import type { Loaded, Picked } from './canvas-3d';
import { ElementFacts } from '../thiet-ke/mo-hinh/[id]/read-screen';
import { hidden, type Group } from './tree';

const Canvas3D = dynamic(() => import('./canvas-3d'), { ssr: false, loading: () => <Skeleton className="h-full min-h-96" /> });

interface View { id: string; code: string; fileId: string | null; status: string; percent: number; message: string; fileName: string; items: number | null; seconds: number | null; converter: string; error: string | null; dataPath: string | null }
interface Pick { globalId: string; read: { id: string; code: string } | null; element: Parameters<typeof ElementFacts>[0]['e'] | null }

/** D11 «Xem mô hình 3D»: filters by storey and element class, the canvas, and the picked element's properties and quantities. */
export function ViewerScreen({ id }: { id: string }) {
  const { data: v, reload } = useData<View>(id ? `/api/web-views/${id}` : null);
  usePoll(!!v && (v.status === 'QUEUED' || v.status === 'RUNNING'), reload, 2000);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [progress, setProgress] = useState<string>('');
  const [error, setError] = useState<string | null>(null);
  const [offS, setOffS] = useState<Set<string>>(new Set());
  const [offC, setOffC] = useState<Set<string>>(new Set());
  const [fit, setFit] = useState(0);
  const [picked, setPicked] = useState<Picked | null>(null);
  const [info, setInfo] = useState<Pick | null>(null);
  const hide = useMemo(() => (loaded ? hidden(loaded.storeys, loaded.classes, offS, offC) : []), [loaded, offS, offC]);
  const retry = async () => { if (!v) return; setError(null); await api('/api/web-views', { method: 'POST', body: { fileId: v.fileId } }).catch(() => undefined); reload(); };
  const onPick = (p: Picked | null) => {
    setPicked(p);
    setInfo(null);
    if (p?.guid) void api<Pick>(`/api/web-views/${id}/elements/${encodeURIComponent(p.guid)}`).then(setInfo).catch(() => undefined);
  };
  const toggle = (set: Set<string>, put: (s: Set<string>) => void, key: string) => { const n = new Set(set); if (n.has(key)) n.delete(key); else n.add(key); put(n); };
  if (!id) return <Card className="p-6 text-sm text-muted">Chưa chọn bản xem 3D. Mở từ nút «Xem 3D» của tệp IFC trong hồ sơ thiết kế.</Card>;
  if (!v) return <Skeleton className="h-96" />;
  const list = (title: string, groups: Group[], off: Set<string>, put: (s: Set<string>) => void) => (
    <div>
      <h4 className="mb-1 text-xs font-semibold uppercase text-muted">{title}</h4>
      <div className="flex max-h-72 flex-col gap-1 overflow-y-auto">
        {groups.map((g) => <Checkbox key={g.key} checked={!off.has(g.key)} onChange={() => toggle(off, put, g.key)}><span className="min-w-0 flex-1 truncate">{g.label}</span><span className="text-xs text-muted">{g.ids.length}</span></Checkbox>)}
      </div>
    </div>
  );
  return (
    <>
      <PageHeader title={`Xem 3D · ${v.fileName}`} description={[v.code, v.items != null ? `${v.items} cấu kiện` : null, v.seconds != null ? `dựng ${quantity(v.seconds)} giây` : null, v.converter].filter(Boolean).join(' · ')}
        actions={loaded && <div className="flex gap-2"><Button onClick={() => setFit((x) => x + 1)}><Maximize />Vừa khung</Button><Button onClick={() => { setOffS(new Set()); setOffC(new Set()); }}><Eye />Hiện tất cả</Button></div>} />
      {v.status !== 'DONE' ? (
        <Card className="p-6 text-sm">
          {v.status === 'FAILED' ? <div className="flex items-center gap-3 text-danger">{v.error}<Button size="sm" onClick={retry}><RotateCcw />Thử lại</Button></div>
            : <><b className="text-navy">Đang dựng bản xem 3D</b> · {v.message || 'Đang chờ'} · {Math.round(v.percent)}%<div className="mt-2 h-2 rounded-full bg-surface-2"><div className="h-2 rounded-full bg-primary" style={{ width: `${Math.max(2, v.percent)}%` }} /></div></>}
        </Card>
      ) : (
        <div className="grid gap-4 min-[1100px]:grid-cols-[16rem_1fr_20rem] max-[760px]:grid-cols-1">
          <Card className="flex flex-col gap-4 p-3">
            {!loaded ? <p className="text-sm text-muted">{progress || 'Đang tải…'}</p> : <>{list('Tầng', loaded.storeys, offS, setOffS)}{list('Loại cấu kiện', loaded.classes, offC, setOffC)}</>}
          </Card>
          <Card className="h-[70vh] p-1">
            {error ? <div className="flex h-full items-center justify-center p-6 text-sm text-danger">{error}</div> : (
              <Canvas3D dataUrl={v.dataPath!} viewId={v.id} hide={hide} fitCommand={fit} onReady={setLoaded} onPick={onPick} onError={setError}
                onProgress={(stage, n, total) => setProgress(stage === 'download' ? `Đang tải ${Math.round(n / 1048576)}${total ? `/${Math.round(total / 1048576)}` : ''} MB` : 'Đang dựng hình')} />
            )}
          </Card>
          <Card className="p-3 max-[1099px]:col-span-full">
            <h3 className="mb-2 font-semibold text-navy">Thông tin cấu kiện</h3>
            {!picked ? <p className="text-sm text-muted">Bấm một cấu kiện trên mô hình để xem thông tin và khối lượng đã bóc.</p> : (
              <div className="flex flex-col gap-2 text-sm">
                <div className="flex flex-wrap items-center gap-2"><b>{info?.element?.name ?? picked.name ?? '—'}</b>{info?.element && <Badge tone="info">{classLabel(info.element.ifcClass)}</Badge>}</div>
                <div className="break-all text-xs text-muted">GlobalId {picked.guid ?? '—'}</div>
                {info?.element ? <><div className="text-xs text-muted">Theo lần bóc {info.read?.code}</div><ElementFacts e={info.element} /></> : info ? <p className="text-muted">Mô hình này chưa được bóc khối lượng — chỉ có thuộc tính hình 3D.</p> : <Skeleton className="h-24" />}
              </div>
            )}
          </Card>
        </div>
      )}
    </>
  );
}
