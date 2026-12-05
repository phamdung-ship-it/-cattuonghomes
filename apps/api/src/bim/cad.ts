/**
 * The HTTP client of the CAD sidecar (services/cad/server.py): IFC takeoff, DXF takeoff and DWG → DXF.
 * CAD_URL says where it listens; CAD_TOKEN, when set on both sides, is the shared secret.
 */
import { createWriteStream } from 'node:fs';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

export type CadKind = 'ifc' | 'dxf' | 'dwg2dxf';
export interface CadJob {
  id: string; kind: CadKind; status: 'QUEUED' | 'RUNNING' | 'DONE' | 'FAILED' | 'CANCELLED'; queue_position: number | null;
  progress: { stage?: string; done?: number | null; total?: number | null; elapsed_s?: number } | null;
  peak_rss_mb: number | null; sec_total: number | null; error: { code: string; message: string } | null; summary: Record<string, unknown> | null;
}

export class CadUnavailable extends Error {
  constructor() { super('Máy chủ đọc mô hình chưa chạy — báo quản trị.'); }
}

export const cadConfigured = () => !!process.env.CAD_URL;
const base = () => { const u = process.env.CAD_URL; if (!u) throw new CadUnavailable(); return u.replace(/\/$/, ''); };
const headers = (): Record<string, string> => (process.env.CAD_TOKEN ? { 'X-Cad-Token': process.env.CAD_TOKEN } : {});

async function call(path: string, init: RequestInit & { duplex?: 'half' } = {}) {
  let res: Response;
  try {
    res = await fetch(`${base()}${path}`, { ...init, headers: { ...headers(), ...(init.headers as Record<string, string> | undefined) } });
  } catch (e) {
    if (e instanceof CadUnavailable) throw e;
    throw new CadUnavailable();
  }
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
    throw new Error(body?.error?.message ?? `Máy chủ đọc mô hình trả lỗi ${res.status}.`);
  }
  return res;
}

export async function cadHealth(): Promise<{ ok: boolean; versions: Record<string, string | null> } | null> {
  if (!cadConfigured()) return null;
  try { return (await (await call('/health', { signal: AbortSignal.timeout(3000) })).json()) as never; } catch { return null; }
}

/** Streams the file to the sidecar; nothing is buffered here, so a 128 MB IFC costs the API no memory. */
export async function submit(kind: CadKind, body: Readable, size: number, options?: unknown): Promise<string> {
  const q = new URLSearchParams({ kind });
  if (options !== undefined) q.set('options', JSON.stringify(options));
  const res = await call(`/jobs?${q}`, { method: 'POST', body: Readable.toWeb(body) as never, duplex: 'half', headers: { 'Content-Type': 'application/octet-stream', 'Content-Length': String(size) } });
  return ((await res.json()) as { id: string }).id;
}

export const job = async (id: string) => (await (await call(`/jobs/${id}`)).json()) as CadJob;
export const json = async <T>(id: string, part: 'result' | 'layout' | 'info') => (await (await call(`/jobs/${id}/${part}`)).json()) as T;
export const text = async (id: string, part: 'result') => (await call(`/jobs/${id}/${part}`)).text();

export async function download(id: string, part: 'result' | 'layout', to: string) {
  const res = await call(`/jobs/${id}/${part}`);
  await pipeline(Readable.fromWeb(res.body as never), createWriteStream(to));
}

export async function drop(id: string) {
  await call(`/jobs/${id}`, { method: 'DELETE' }).catch(() => undefined);
}

/** Polls until the job ends; `onProgress` sees every status in between. */
export async function wait(id: string, onProgress: (j: CadJob) => Promise<unknown> | void, cancelled: () => Promise<boolean>, everyMs = 2000): Promise<CadJob> {
  for (;;) {
    const j = await job(id);
    if (j.status === 'DONE' || j.status === 'FAILED' || j.status === 'CANCELLED') return j;
    await onProgress(j);
    if (await cancelled()) {
      await call(`/jobs/${id}`, { method: 'DELETE' }).catch(() => undefined);
      return { ...j, status: 'CANCELLED' };
    }
    await new Promise((r) => setTimeout(r, everyMs));
  }
}
