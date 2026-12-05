/**
 * Background jobs of the BIM/CAD chain, one of each kind at a time: IFC reads (sidecar), 3D views (a forked Node
 * process) and 2D views (sidecar dwg2dxf). Jobs are rows, so the user can leave the page; a job found running when
 * the API starts died with the old process and is marked failed.
 */
import { fork } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { createInterface } from 'node:readline';
import { Inject, Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client';
import { openFile, saveFile } from '../files/storage';
import { PrismaService } from '../prisma.service';
import * as cad from './cad';
import { batches, plan } from './ndjson';
import { evaluate, summarise, type QElement } from './quality';
import { converterVersion, fragFormat } from './versions';

const EVERY_MS = 3000;
const STAGE_PCT: Record<string, [number, number, string]> = { OPEN: [0, 5, 'Mở tệp'], READ: [5, 30, 'Đọc cấu kiện'], GEOMETRY: [30, 85, 'Tính hình học'], WRITE: [85, 92, 'Ghi kết quả'] };
const n = (v: unknown) => (v == null ? null : Number(v));
const work = () => join(tmpdir(), 'home-bim');

export const readSettings = () => ({
  threads: Number(process.env.BIM_READ_THREADS || 4),
  ramMb: Number(process.env.CAD_MAX_RSS_MB || 3072),
  timeLimitS: Number(process.env.CAD_TIME_LIMIT_S || 1800),
  viewHeapMb: Number(process.env.BIM_VIEW_HEAP_MB || 3072),
});

async function toTemp(storageKey: string, ext: string) {
  await mkdir(work(), { recursive: true });
  const path = join(work(), `${randomUUID()}${ext}`);
  await pipeline(await openFile(storageKey), createWriteStream(path));
  return path;
}

@Injectable()
export class BimWorker implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('Bim');
  private timer?: NodeJS.Timeout;
  private sweep?: NodeJS.Timeout;
  private readonly busy = new Set<string>();

  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async onModuleInit() {
    if (process.env.NODE_ENV === 'test') return;
    await this.failOrphans();
    this.timer = setInterval(() => this.kick(), EVERY_MS);
    this.timer.unref();
    this.sweep = setInterval(() => void this.failOrphans(), 5 * 60_000);
    this.sweep.unref();
  }

  onModuleDestroy() {
    clearInterval(this.timer);
    clearInterval(this.sweep);
  }

  /** Closes jobs left RUNNING by a process that died. During a deploy the old and new pods overlap, so a job is only
   *  an orphan once it has outlived the time limit; failing every RUNNING row at start-up killed the old pod's work. */
  async failOrphans(now = new Date()) {
    const before = new Date(now.getTime() - (readSettings().timeLimitS + 120) * 1000);
    const where = { status: 'RUNNING', OR: [{ startedAt: { lt: before } }, { startedAt: null }] };
    const died = { status: 'FAILED', finishedAt: now, errorCode: 'RESTARTED', errorMessage: 'Máy chủ khởi động lại khi đang chạy — chạy lại.' };
    await this.prisma.bimRead.updateMany({ where, data: died }).catch(() => undefined);
    await this.prisma.bimWebView.updateMany({ where, data: died }).catch(() => undefined);
    await this.prisma.drawingView.updateMany({ where, data: died }).catch(() => undefined);
  }

  kick() {
    void this.once('read', () => this.nextRead());
    void this.once('view3d', () => this.nextWebView());
    void this.once('view2d', () => this.nextDrawingView());
  }

  private async once(kind: string, step: () => Promise<boolean>) {
    if (this.busy.has(kind)) return;
    this.busy.add(kind);
    try { while (await step()); } catch (e) { this.log.error(e); } finally { this.busy.delete(kind); }
  }

  /** Runs the oldest queued read to its end; false when there is none. */
  async nextRead(): Promise<boolean> {
    const read = await this.prisma.bimRead.findFirst({ where: { status: 'QUEUED' }, orderBy: { createdAt: 'asc' }, include: { model: true } });
    if (!read) return false;
    const claimed = await this.prisma.bimRead.updateMany({ where: { id: read.id, status: 'QUEUED' }, data: { status: 'RUNNING', startedAt: new Date(), stage: 'Chờ máy đọc', percent: 0 } });
    if (!claimed.count) return true;
    await this.runRead(read.id).catch(async (e: Error) => {
      this.log.warn(`read ${read.code}: ${e.message}`);
      await this.prisma.bimRead.update({ where: { id: read.id }, data: { status: 'FAILED', finishedAt: new Date(), errorCode: (e as { code?: string }).code ?? 'FAILED', errorMessage: e.message.slice(0, 500) } });
    });
    return true;
  }

  async runRead(readId: string) {
    const read = await this.prisma.bimRead.findUniqueOrThrow({ where: { id: readId }, include: { model: true } });
    const file = read.model.fileId ? await this.prisma.storedFile.findUnique({ where: { id: read.model.fileId } }) : null;
    if (!file || file.deletedAt) throw Object.assign(new Error('Tệp IFC của mô hình không còn — tải lại tệp vào hồ sơ.'), { code: 'NO_FILE' });
    const s = readSettings();
    const jobId = await cad.submit('ifc', await openFile(file.storageKey), file.size, { threads: s.threads, time_limit_s: s.timeLimitS, openings: true, layout: true });
    await this.prisma.bimRead.update({ where: { id: readId }, data: { jobRef: jobId, threads: s.threads, ramLimitMb: s.ramMb, timeLimitS: s.timeLimitS } });
    const end = await cad.wait(jobId, async (j) => {
      const st = STAGE_PCT[j.progress?.stage ?? ''];
      const frac = j.progress?.total ? Math.min(1, (j.progress.done ?? 0) / j.progress.total) : 0;
      await this.prisma.bimRead.update({ where: { id: readId }, data: {
        stage: j.status === 'QUEUED' ? `Đang chờ (thứ ${j.queue_position ?? 1})` : st?.[2] ?? 'Đang đọc', percent: st ? Math.round((st[0] + (st[1] - st[0]) * frac) * 10) / 10 : 0,
        progressDone: j.progress?.done ?? null, progressTotal: j.progress?.total ?? null, peakRamMb: j.peak_rss_mb ?? null,
      } });
    }, async () => (await this.prisma.bimRead.findUnique({ where: { id: readId }, select: { status: true } }))?.status === 'CANCELLED');
    if (end.status === 'CANCELLED') return;
    if (end.status !== 'DONE') {
      await cad.drop(jobId);
      throw Object.assign(new Error(end.error?.message ?? 'Đọc mô hình không thành công.'), { code: end.error?.code ?? 'FAILED' });
    }
    await mkdir(work(), { recursive: true });
    const out = join(work(), `${jobId}.ndjson`);
    const layoutPath = join(work(), `${jobId}.layout.json`);
    try {
      await this.prisma.bimRead.update({ where: { id: readId }, data: { stage: 'Nạp vào cơ sở dữ liệu', percent: 93, peakRamMb: end.peak_rss_mb ?? null } });
      await cad.download(jobId, 'result', out);
      const layout = await cad.download(jobId, 'layout', layoutPath).then(async () => JSON.parse(await readFile(layoutPath, 'utf8')) as Layout, () => null);
      await this.load(readId, out, layout, end);
    } finally {
      await cad.drop(jobId);
      await rm(out, { force: true });
      await rm(layoutPath, { force: true });
    }
  }

  /** Loads a finished read in one transaction: storeys, types, elements, summary and quality, or nothing. */
  async load(readId: string, ndjsonPath: string, layout: Layout | null, end?: Pick<cad.CadJob, 'peak_rss_mb' | 'sec_total'>) {
    const t0 = Date.now();
    const read = await this.prisma.bimRead.findUniqueOrThrow({ where: { id: readId }, include: { model: true } });
    const p = await plan(ndjsonPath);
    const m = p.meta;
    const els: QElement[] = [];
    await this.prisma.$transaction(async (tx) => {
      await tx.bimStorey.createMany({ data: p.storeys.map((s) => ({ readId, ...s })) });
      await tx.bimElementType.createMany({ data: p.types.map((t) => ({ readId, ...t })) });
      for await (const rows of batches(ndjsonPath, readId, p)) {
        await tx.bimElement.createMany({ data: rows.map((r) => {
          const l = layout?.elements?.[r.globalId];
          return { ...r, materials: r.materials as Prisma.InputJsonValue, psets: r.psets as Prisma.InputJsonValue, qto: (r.qto ?? undefined) as Prisma.InputJsonValue | undefined, axis: l?.axis ?? [], openings: (l?.ops ?? undefined) as Prisma.InputJsonValue | undefined };
        }) });
        for (const r of rows) els.push({ ...r, materials: r.materials });
      }
      const summary = summarise(els);
      const typeOf = new Map(p.types.map((t) => [t.no, t]));
      const storeyOf = new Map(p.storeys.map((s) => [s.no, s.name]));
      await tx.bimQtySummary.createMany({ data: summary.map((r) => ({ readId, ...r, ifcClass: typeOf.get(r.typeNo)?.ifcClass ?? '', family: typeOf.get(r.typeNo)?.family ?? '', typeName: typeOf.get(r.typeNo)?.typeName ?? '', storey: r.storeyNo == null ? '' : storeyOf.get(r.storeyNo) ?? '' })) });
      const counts = { nWithQto: els.filter((e) => e.qtySource === 'MODEL').length, nClosed: els.filter((e) => e.closed).length, nAggregate: els.filter((e) => e.nParts > 0).length, nGeomInvalid: els.filter((e) => !e.geomValid).length };
      const rules = (await tx.bimQualityRule.findMany()).map((r) => ({ ...r, threshold: n(r.threshold) }));
      const qRead = { ifcSchema: m.schema, mvd: m.mvd ?? '', lengthUnit: m.length_unit ?? '', nElements: p.total, nClosed: counts.nClosed };
      const items = evaluate({ read: qRead, disciplines: read.model.disciplines, rules, elements: els, types: p.types, storeys: p.storeys });
      await tx.bimQualityItem.createMany({ data: items.map((q) => ({ readId, ...q, examples: q.examples as Prisma.InputJsonValue })) });
      const grids = layout?.grids ?? [];
      await tx.bimRead.update({ where: { id: readId }, data: {
        status: 'DONE', stage: 'Xong', percent: 100, finishedAt: new Date(), toolVersion: (m.tool ?? '').slice(0, 100), ifcSchema: m.schema, mvd: m.mvd ?? '', exporter: (m.exporter ?? '').slice(0, 200),
        lengthUnit: m.length_unit ?? '', unitScaleToM: m.unit_scale_to_m ?? null, nElements: p.total, nGeom: m.n_geom ?? 0, nGeomFail: m.n_geom_fail ?? 0, ...counts,
        nStoreys: p.storeys.length, nTypes: p.types.length, secOpen: m.sec_open ?? null, secRead: m.sec_read ?? null, secGeom: m.sec_geom ?? null,
        secWrite: Math.round((Date.now() - t0) / 100) / 10, peakRamMb: end?.peak_rss_mb ?? read.peakRamMb, grids: grids as Prisma.InputJsonValue, layoutStats: (layout?.counts ?? undefined) as Prisma.InputJsonValue | undefined,
      } });
      await tx.bimModel.update({ where: { id: read.modelId }, data: { currentReadId: readId, ifcSchema: m.schema, exporter: (m.exporter ?? '').slice(0, 200), lengthUnit: m.length_unit ?? '' } });
    }, { timeout: 15 * 60_000, maxWait: 30_000 });
    await this.prisma.bimRead.update({ where: { id: readId }, data: { secQuality: Math.round((Date.now() - t0) / 100) / 10 } });
  }

  /** Queues the 3D view of a stored IFC, or returns the one already made from the same bytes. */
  async requestWebView(fileId: string) {
    const file = await this.prisma.storedFile.findUniqueOrThrow({ where: { id: fileId } });
    const formatVersion = fragFormat();
    const old = await this.prisma.bimWebView.findUnique({ where: { sourceSha256_formatVersion: { sourceSha256: file.sha256, formatVersion } } });
    if (old && old.status !== 'FAILED') return old;
    const view = old
      ? await this.prisma.bimWebView.update({ where: { id: old.id }, data: { status: 'QUEUED', attempt: old.attempt + 1, fileId, percent: 0, message: '', errorCode: null, errorMessage: null, requestedAt: new Date() } })
      : await this.prisma.bimWebView.create({ data: { code: `X3D-${new Date().getFullYear()}-${String((await this.prisma.bimWebView.count()) + 1).padStart(7, '0')}`, sourceSha256: file.sha256, formatVersion, fileId, fileName: file.name, sourceSize: file.size } });
    this.kick();
    return view;
  }

  async nextWebView(): Promise<boolean> {
    const v = await this.prisma.bimWebView.findFirst({ where: { status: 'QUEUED' }, orderBy: { requestedAt: 'asc' } });
    if (!v) return false;
    const claimed = await this.prisma.bimWebView.updateMany({ where: { id: v.id, status: 'QUEUED' }, data: { status: 'RUNNING', startedAt: new Date(), message: 'Mở tệp IFC' } });
    if (!claimed.count) return true;
    await this.convert(v.id).catch(async (e: Error) => {
      this.log.warn(`3D view ${v.code}: ${e.message}`);
      await this.prisma.bimWebView.update({ where: { id: v.id }, data: { status: 'FAILED', finishedAt: new Date(), errorCode: (e as { code?: string }).code ?? 'FAILED', errorMessage: e.message.slice(0, 500) } });
    });
    return true;
  }

  async convert(viewId: string) {
    const v = await this.prisma.bimWebView.findUniqueOrThrow({ where: { id: viewId } });
    const file = v.fileId ? await this.prisma.storedFile.findUnique({ where: { id: v.fileId } }) : null;
    if (!file) throw Object.assign(new Error('Tệp IFC không còn — tải lại tệp vào hồ sơ.'), { code: 'NO_FILE' });
    const ifcPath = await toTemp(file.storageKey, '.ifc');
    const outPath = `${ifcPath}.frag`;
    const reqPath = `${ifcPath}.json`;
    try {
      await writeFile(reqPath, JSON.stringify({ ifcPath, outPath }));
      const done = await this.runConverter(reqPath, async (pct, message) => { await this.prisma.bimWebView.update({ where: { id: viewId }, data: { percent: pct, message } }); });
      if (!done.ok) throw Object.assign(new Error(done.message ?? 'Không dựng được bản xem 3D.'), { code: done.code ?? 'FAILED' });
      const bytes = await readFile(outPath);
      const storageKey = randomUUID();
      await saveFile(storageKey, bytes);
      await this.prisma.bimWebView.update({ where: { id: viewId }, data: {
        status: 'DONE', percent: 100, message: 'Xong', finishedAt: new Date(), storageKey, outputSha256: createHash('sha256').update(bytes).digest('hex'), outputSize: bytes.length,
        items: done.items ?? null, categories: done.categories ?? null, seconds: done.seconds ?? null, peakRamMb: done.peakRssMb ?? null, converter: done.converter ?? converterVersion(),
      } });
    } finally {
      for (const f of [ifcPath, outPath, reqPath]) await rm(f, { force: true });
    }
  }

  private runConverter(reqPath: string, onProgress: (pct: number, message: string) => Promise<void>) {
    const dev = import.meta.url.endsWith('.ts');
    const entry = new URL(dev ? './ifc-to-frag.ts' : './ifc-to-frag.js', import.meta.url);
    const child = fork(entry, [reqPath], {
      execArgv: [`--max-old-space-size=${readSettings().viewHeapMb}`, ...(dev ? ['--import', 'tsx'] : [])],
      stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
      env: { PATH: process.env.PATH ?? '', NODE_ENV: process.env.NODE_ENV ?? '' },
    });
    const limit = setTimeout(() => child.kill('SIGKILL'), readSettings().timeLimitS * 1000);
    let done: ConverterDone | null = null;
    let stderr = '';
    child.stderr!.on('data', (d: Buffer) => { stderr = (stderr + d.toString()).slice(-2000); });
    const lines = createInterface({ input: child.stdout! });
    let last = 0;
    lines.on('line', (l) => {
      try {
        const o = JSON.parse(l) as { progress?: { percent: number; message: string }; done?: ConverterDone };
        if (o.done) done = o.done;
        else if (o.progress && Date.now() - last > 1500) { last = Date.now(); void onProgress(o.progress.percent, o.progress.message); }
      } catch { /* a stray line from a library */ }
    });
    return new Promise<ConverterDone>((ok) => child.on('exit', (code, signal) => {
      clearTimeout(limit);
      ok(done ?? { ok: false, code: signal === 'SIGKILL' ? 'TIMEOUT' : 'CRASHED', message: signal === 'SIGKILL' ? 'Dựng bản xem 3D quá thời gian cho phép.' : `Tiến trình dựng 3D dừng (mã ${code}). ${stderr.split('\n').filter(Boolean).pop() ?? ''}`.trim() });
    }));
  }

  /** Queues the 2D view of a stored DWG or DXF, or returns the one already made from the same bytes. */
  async requestDrawingView(fileId: string) {
    const file = await this.prisma.storedFile.findUniqueOrThrow({ where: { id: fileId } });
    const format = file.name.toLowerCase().endsWith('.dwg') ? 'dwg' : 'dxf';
    const old = await this.prisma.drawingView.findUnique({ where: { sourceSha256: file.sha256 } });
    if (old && old.status !== 'FAILED') return old;
    const view = old
      ? await this.prisma.drawingView.update({ where: { id: old.id }, data: { status: 'QUEUED', fileId, message: '', errorCode: null, errorMessage: null, requestedAt: new Date() } })
      : await this.prisma.drawingView.create({ data: { code: `X2D-${new Date().getFullYear()}-${String((await this.prisma.drawingView.count()) + 1).padStart(7, '0')}`, sourceSha256: file.sha256, sourceFormat: format, fileId, fileName: file.name } });
    this.kick();
    return view;
  }

  async nextDrawingView(): Promise<boolean> {
    const v = await this.prisma.drawingView.findFirst({ where: { status: 'QUEUED' }, orderBy: { requestedAt: 'asc' } });
    if (!v) return false;
    const claimed = await this.prisma.drawingView.updateMany({ where: { id: v.id, status: 'QUEUED' }, data: { status: 'RUNNING', startedAt: new Date(), message: 'Đang chuyển bản vẽ' } });
    if (!claimed.count) return true;
    const t0 = Date.now();
    try {
      const file = v.fileId ? await this.prisma.storedFile.findUnique({ where: { id: v.fileId } }) : null;
      if (!file) throw Object.assign(new Error('Tệp bản vẽ không còn.'), { code: 'NO_FILE' });
      const jobId = await cad.submit('dwg2dxf', await openFile(file.storageKey), file.size, { format: v.sourceFormat });
      try {
        const end = await cad.wait(jobId, () => undefined, async () => false, 1500);
        if (end.status !== 'DONE') throw Object.assign(new Error(end.error?.message ?? 'Không chuyển được bản vẽ.'), { code: end.error?.code ?? 'FAILED' });
        const info = await cad.json<DrawingInfo>(jobId, 'info');
        await mkdir(work(), { recursive: true });
        const tmp = join(work(), `${jobId}.dxf`);
        await cad.download(jobId, 'result', tmp);
        const storageKey = randomUUID();
        await saveFile(storageKey, await readFile(tmp));
        const size = (await stat(tmp)).size;
        await rm(tmp, { force: true });
        await this.prisma.drawingView.update({ where: { id: v.id }, data: {
          status: 'DONE', message: 'Xong', finishedAt: new Date(), storageKey, outputSize: size, dxfVersion: info.dxf_version ?? '', units: (info.units ?? undefined) as Prisma.InputJsonValue | undefined,
          extents: (info.extents ?? undefined) as Prisma.InputJsonValue | undefined, layers: (info.layers ?? []) as Prisma.InputJsonValue, nLayers: info.n_layers ?? info.layers?.length ?? null,
          nEntities: info.n_entities ?? null, warnings: (info.warnings ?? []) as Prisma.InputJsonValue, seconds: Math.round((Date.now() - t0) / 100) / 10, converter: info.converter_version ?? '',
        } });
      } finally {
        await cad.drop(jobId);
      }
    } catch (e) {
      await this.prisma.drawingView.update({ where: { id: v.id }, data: { status: 'FAILED', finishedAt: new Date(), errorCode: (e as { code?: string }).code ?? 'FAILED', errorMessage: (e as Error).message.slice(0, 500) } });
    }
    return true;
  }
}

export interface Layout {
  grids?: { tag: string; x0: number; y0: number; x1: number; y1: number }[];
  elements?: Record<string, { axis?: number[]; ops?: unknown[] }>;
  counts?: Record<string, number>;
}
interface ConverterDone { ok: boolean; code?: string; message?: string; items?: number; categories?: number; peakRssMb?: number; seconds?: number; converter?: string }
interface DrawingInfo { dxf_version?: string; units?: unknown; extents?: unknown; layers?: unknown[]; n_layers?: number; n_entities?: number; warnings?: unknown[]; converter_version?: string }
