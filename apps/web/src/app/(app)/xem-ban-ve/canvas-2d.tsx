'use client';

/**
 * The 2D canvas of D12, ported from the Khối's app (xemdwg/KhungXemBanVe.tsx): dxf-viewer parses in a web worker; pan and
 * zoom are the library's; a distance is measured by clicking two points (an SVG overlay, no event capture).
 */
import { DxfViewer } from 'dxf-viewer';
import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';

export interface Point { x: number; y: number }
interface Props {
  dataUrl: string; layersOn: Readonly<Record<string, boolean>>; fitCommand: number; measuring: boolean;
  onProgress: (phase: string, n: number) => void; onLayers: (l: { name: string; color: number }[]) => void; onReady: () => void; onError: (m: string) => void; onMeasure: (p: Point[]) => void;
}
const FONTS = ['/fonts/LiberationSans-Regular.ttf'];

/** Shows and hides many layers with one redraw; the library redraws after every ShowLayer. */
function applyLayers(v: DxfViewer, on: Readonly<Record<string, boolean>>) {
  const now = new Map([...v.GetLayers()].map((l) => [l.name, l.visible]));
  const change = Object.entries(on).filter(([n, b]) => now.has(n) && now.get(n) !== b);
  if (!change.length) return;
  Object.defineProperty(v, 'Render', { value: () => undefined, configurable: true, writable: true });
  try { for (const [n, b] of change) v.ShowLayer(n, b); } finally { Reflect.deleteProperty(v, 'Render'); }
  v.Render();
}

export default function Canvas2D(p: Props) {
  const host = useRef<HTMLDivElement>(null);
  const viewer = useRef<DxfViewer | null>(null);
  const cb = useRef(p);
  useEffect(() => { cb.current = p; });
  const [ready, setReady] = useState(false);
  const [pts, setPts] = useState<Point[]>([]);
  const [, tick] = useState(0);
  const ptsRef = useRef<Point[]>([]);
  const { dataUrl } = p;

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let alive = true;
    const v = new DxfViewer(el, { autoResize: true, clearColor: new THREE.Color('white'), colorCorrection: true, antialias: true, sceneOptions: { suppressPaperSpace: true } });
    if (!v.HasRenderer()) { cb.current.onError('Trình duyệt chưa bật được đồ họa (WebGL). Mở bằng Chrome hoặc Edge bản mới.'); return; }
    viewer.current = v;
    let down: { x: number; y: number } | null = null;
    v.Subscribe('pointerdown', (e: Event) => { const d = (e as CustomEvent<{ domEvent: PointerEvent; canvasCoord: Point }>).detail; down = d.domEvent.button === 0 ? d.canvasCoord : null; });
    v.Subscribe('pointerup', (e: Event) => {
      const d = (e as CustomEvent<{ domEvent: PointerEvent; canvasCoord: Point; position: Point }>).detail;
      const start = down;
      down = null;
      if (!cb.current.measuring || !start || Math.hypot(d.canvasCoord.x - start.x, d.canvasCoord.y - start.y) > 4) return;
      const next = ptsRef.current.length >= 2 ? [d.position] : [...ptsRef.current, d.position];
      ptsRef.current = next;
      setPts(next);
      cb.current.onMeasure(next);
    });
    v.Subscribe('viewChanged', () => tick((n) => n + 1));
    const abs = (u: string) => new URL(u, window.location.href).href;
    void (async () => {
      try {
        await v.Load({ url: abs(dataUrl), fonts: FONTS.map(abs), workerFactory: () => new Worker(new URL('./dxf-worker.ts', import.meta.url), { type: 'module' }), progressCbk: (phase: string, n: number) => alive && cb.current.onProgress(phase, n) });
        if (!alive) return;
        cb.current.onLayers([...v.GetLayers()].map((l) => ({ name: l.name, color: l.color })));
        applyLayers(v, cb.current.layersOn);
        setReady(true);
        cb.current.onReady();
      } catch {
        if (alive) cb.current.onError('Không đọc được bản vẽ. Tải lại trang; nếu vẫn lỗi, chuyển lại bản vẽ.');
      }
    })();
    return () => {
      alive = false;
      viewer.current = null;
      try { v.Destroy(); } catch { /* lost WebGL context */ }
      v.GetCanvas()?.remove();
    };
  }, [dataUrl]);

  const { layersOn, fitCommand, measuring } = p;
  useEffect(() => { if (viewer.current && ready) applyLayers(viewer.current, layersOn); }, [layersOn, ready]);
  useEffect(() => {
    const v = viewer.current;
    if (!v || !ready || !fitCommand) return;
    const b = v.GetBounds();
    const o = v.GetOrigin();
    if (b && o) v.FitView(b.minX - o.x, b.maxX - o.x, b.minY - o.y, b.maxY - o.y);
  }, [fitCommand, ready]);
  useEffect(() => { ptsRef.current = []; setPts([]); }, [measuring]);

  const v = viewer.current;
  const at = (q: Point) => (v ? v.SceneToCanvasCoord(q.x, q.y) : { x: 0, y: 0 });
  const a = pts[0] ? at(pts[0]) : null;
  const b = pts[1] ? at(pts[1]) : null;
  return (
    <div className={`relative h-full w-full ${measuring ? 'cursor-crosshair' : ''}`}>
      <div ref={host} className="absolute inset-0" />
      {measuring && a && (
        <svg className="pointer-events-none absolute inset-0 h-full w-full text-primary" aria-hidden="true">
          {b && <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="currentColor" strokeWidth={2} />}
          <circle cx={a.x} cy={a.y} r={4} fill="currentColor" />
          {b && <circle cx={b.x} cy={b.y} r={4} fill="currentColor" />}
        </svg>
      )}
    </div>
  );
}
