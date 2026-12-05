'use client';

/**
 * The WebGL canvas of D11, ported from the Khối's app (bim3d/KhungXem3D.tsx): three + @thatopen/fragments only, no
 * @thatopen/components. Loaded lazily, so three stays out of every other page. The Fragments worker is served from
 * public/vendor (FragmentsModels.getWorker would fetch it from unpkg); its version must match the package's.
 * Colours are read from the theme tokens.
 */
import { FragmentsModels, RenderedFaces, type FragmentsModel } from '@thatopen/fragments';
import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { groupsFromTree, nameStoreys, NO_STOREY, type Group, type TreeNode } from './tree';

export interface Loaded { storeys: Group[]; classes: Group[]; items: number; ms: number; bytes: number }
export interface Picked { localId: number; guid: string | null; name: string | null }
interface Props {
  dataUrl: string; viewId: string; hide: number[]; fitCommand: number;
  onProgress: (stage: 'download' | 'build', loaded: number, total: number | null) => void; onReady: (r: Loaded) => void; onPick: (p: Picked | null) => void; onError: (m: string) => void;
}

// 3.5+ reaches for three's WebGPU nodes, which the Next bundler refuses; keep 3.4.x with this file.
const WORKER = '/vendor/fragments-worker-3.4.8.mjs';

const token = (el: Element, name: string) => { const c = new THREE.Color(); try { c.setStyle(getComputedStyle(el).getPropertyValue(name).trim()); } catch { /* token missing: keep black */ } return c; };

async function readAll(res: Response, report: (n: number) => void) {
  const reader = res.body!.getReader();
  const parts: Uint8Array[] = [];
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    n += value.byteLength;
    report(n);
  }
  const out = new Uint8Array(n);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.byteLength; }
  return out;
}

export default function Canvas3D(p: Props) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const ctx = useRef<{ fragments: FragmentsModels; model: FragmentsModel | null; redraw: () => void; fit: (b: THREE.Box3) => void } | null>(null);
  const cb = useRef(p);
  useEffect(() => { cb.current = p; });
  const { dataUrl, viewId } = p;

  useEffect(() => {
    const host = box.current;
    const el = canvas.current;
    if (!host || !el) return;
    let renderer: THREE.WebGLRenderer;
    try { renderer = new THREE.WebGLRenderer({ canvas: el, antialias: true }); } catch {
      cb.current.onError('Trình duyệt chưa bật được đồ họa 3D (WebGL). Mở bằng Chrome hoặc Edge bản mới và bật tăng tốc phần cứng.');
      return;
    }
    let alive = true;
    let dirty = true;
    let raf = 0;
    let timer = 0;
    const abort = new AbortController();
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    const scene = new THREE.Scene();
    scene.background = token(host, '--color-surface-2');
    const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 10000);
    camera.position.set(30, 25, 30);
    scene.add(new THREE.HemisphereLight(new THREE.Color('white'), new THREE.Color('gray'), 1.6));
    const sun = new THREE.DirectionalLight(new THREE.Color('white'), 1.4);
    sun.position.set(1, 2, 1.5);
    scene.add(sun);
    const controls = new OrbitControls(camera, el);
    controls.enableDamping = true;
    controls.dampingFactor = 0.12;
    controls.screenSpacePanning = true;
    const redraw = () => { dirty = true; };
    const state = { fragments: null as unknown as FragmentsModels, model: null as FragmentsModel | null, redraw, fit: (_: THREE.Box3) => undefined as void };
    controls.addEventListener('change', () => { redraw(); clearTimeout(timer); timer = window.setTimeout(() => void state.fragments?.update(true).then(redraw), 150); });
    const loop = () => { if (!alive) return; controls.update(); if (dirty) { dirty = false; renderer.render(scene, camera); } raf = requestAnimationFrame(loop); };
    raf = requestAnimationFrame(loop);
    const resize = () => { const w = Math.max(1, host.clientWidth); const h = Math.max(1, host.clientHeight); renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); redraw(); };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(host);
    state.fit = (b: THREE.Box3) => {
      if (b.isEmpty()) return;
      const s = b.getBoundingSphere(new THREE.Sphere());
      const fov = (camera.fov * Math.PI) / 180;
      const angle = Math.min(fov, 2 * Math.atan(Math.tan(fov / 2) * camera.aspect));
      const d = (Math.max(s.radius, 0.5) / Math.sin(angle / 2)) * 1.05;
      camera.position.copy(s.center).addScaledVector(new THREE.Vector3(1, 0.75, 1).normalize(), d);
      camera.near = Math.max(0.01, d / 1000);
      camera.far = d * 100;
      camera.updateProjectionMatrix();
      controls.target.copy(s.center);
      controls.update();
      void state.fragments?.update(true).then(redraw);
    };
    ctx.current = state;
    const pickColour = token(host, '--color-primary');
    let down: { x: number; y: number } | null = null;
    const onDown = (e: PointerEvent) => { down = e.button === 0 ? { x: e.clientX, y: e.clientY } : null; };
    const onUp = async (e: PointerEvent) => {
      const m = state.model;
      if (!m || !down || e.button !== 0 || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5) return;
      down = null;
      try {
        const hit = await m.raycast({ camera, mouse: new THREE.Vector2(e.clientX, e.clientY), dom: el });
        await m.resetHighlight();
        if (!hit) { await state.fragments.update(true); redraw(); cb.current.onPick(null); return; }
        await m.highlight([hit.localId], { color: pickColour, renderedFaces: RenderedFaces.TWO, opacity: 1, transparent: false });
        await state.fragments.update(true);
        redraw();
        const [guids, data] = await Promise.all([m.getGuidsByLocalIds([hit.localId]), m.getItemsData([hit.localId], { attributesDefault: true, relationsDefault: { attributes: false, relations: false } })]);
        const name = (data[0] as Record<string, { value?: unknown }> | undefined)?.Name?.value;
        cb.current.onPick({ localId: hit.localId, guid: guids[0] ?? null, name: typeof name === 'string' ? name : null });
      } catch { /* a click while tiles are still loading */ }
    };
    el.addEventListener('pointerdown', onDown);
    el.addEventListener('pointerup', onUp);

    void (async () => {
      try {
        const t0 = performance.now();
        state.fragments = new FragmentsModels(WORKER);
        const res = await fetch(dataUrl, { credentials: 'same-origin', signal: abort.signal });
        if (!res.ok || !res.body) { cb.current.onError(res.status === 404 ? 'Bản xem 3D chưa dựng xong — quay lại sau ít phút.' : 'Không tải được dữ liệu mô hình 3D.'); return; }
        const total = Number(res.headers.get('content-length')) || null;
        const bytes = await readAll(res, (n) => cb.current.onProgress('download', n, total));
        if (!alive) return;
        cb.current.onProgress('build', bytes.byteLength, total);
        const model = await state.fragments.load(bytes, { modelId: viewId, camera });
        if (!alive) return;
        state.model = model;
        scene.add(model.object);
        model.onViewUpdated.add(redraw);
        await state.fragments.update(true);
        state.fit(model.box);
        const [tree, geo] = await Promise.all([model.getSpatialStructure(), model.getItemsIdsWithGeometry()]);
        const g = groupsFromTree(tree as TreeNode, new Set(geo));
        const ids = g.storeys.filter((s) => s.key !== NO_STOREY).map((s) => Number(s.key));
        const info = new Map<number, { name: string | null; elevation: number | null }>();
        if (ids.length) (await model.getItemsData(ids, { attributesDefault: true, relationsDefault: { attributes: false, relations: false } })).forEach((d, i) => {
          const x = d as Record<string, { value?: unknown } | undefined>;
          info.set(ids[i]!, { name: typeof x.Name?.value === 'string' ? x.Name.value : null, elevation: typeof x.Elevation?.value === 'number' ? x.Elevation.value : null });
        });
        if (alive) cb.current.onReady({ storeys: nameStoreys(g.storeys, info), classes: g.classes, items: geo.length, ms: Math.round(performance.now() - t0), bytes: bytes.byteLength });
      } catch (e) {
        if (alive && !(e instanceof DOMException && e.name === 'AbortError')) cb.current.onError('Không đọc được dữ liệu mô hình 3D. Tải lại trang; nếu vẫn lỗi, dựng lại bản xem.');
      }
    })();
    return () => {
      alive = false;
      ctx.current = null;
      cancelAnimationFrame(raf);
      clearTimeout(timer);
      abort.abort();
      ro.disconnect();
      el.removeEventListener('pointerdown', onDown);
      el.removeEventListener('pointerup', onUp);
      controls.dispose();
      void state.fragments?.dispose().catch(() => undefined);
      renderer.dispose();
    };
  }, [dataUrl, viewId]);

  const { hide, fitCommand } = p;
  useEffect(() => {
    const c = ctx.current;
    const m = c?.model;
    if (!c || !m) return;
    void (async () => { await m.resetVisible(); if (hide.length) await m.setVisible(hide, false); await c.fragments.update(true); c.redraw(); })();
  }, [hide]);
  useEffect(() => {
    const c = ctx.current;
    const m = c?.model;
    if (!c || !m || !fitCommand) return;
    void (async () => { const shown = await m.getItemsByVisibility(true); c.fit(shown.length ? await m.getMergedBox(shown) : m.box); })();
  }, [fitCommand]);

  return (
    <div ref={box} className="h-full min-h-96 w-full overflow-hidden rounded-md">
      <canvas ref={canvas} tabIndex={0} className="block h-full w-full" aria-label="Mô hình 3D: kéo chuột trái để xoay, chuột phải để dịch, cuộn để phóng to, bấm một cấu kiện để xem thông tin" />
    </div>
  );
}
