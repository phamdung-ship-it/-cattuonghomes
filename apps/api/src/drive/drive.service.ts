import { createHmac, timingSafeEqual } from 'node:crypto';
import { Inject, Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import type { Request } from 'express';
import { DOSSIER_OWNER } from '../dossier/dossier.controller';
import { INBOX, TRASH } from '../dossier/tree';
import { readBytes } from '../files/storage';
import { Prisma, type DriveSetting } from '../generated/prisma/client';
import { unseal } from '../intake/ai-key';
import { PrismaService } from '../prisma.service';
import { DriveClient, DriveError, type Credentials, type Http } from './google';

const EVERY_MS = 5 * 60_000;
const BATCH = 50;
const MAX_WAIT_MS = 6 * 60 * 60_000;

/** The address the browser reaches the API on: the web app proxies /api to it (next.config rewrites). */
export function publicBase(req?: Request): string {
  const web = (process.env.WEB_URL ?? '').replace(/\/$/, '');
  if (web) return web;
  const host = req?.get('x-forwarded-host') ?? req?.get('host') ?? 'localhost:3000';
  return `${req?.get('x-forwarded-proto') ?? req?.protocol ?? 'http'}://${host}`;
}
export const redirectUri = (req?: Request) => `${publicBase(req)}/api/drive/oauth/callback`;

const stateKey = () => createHmac('sha256', process.env.AUTH_PRIVATE_KEY ?? '').update('drive-oauth-state').digest();
/** Binds Google's answer to the admin who pressed «Kết nối với Google», for ten minutes. */
export function signState(userId: string, now = Date.now()): string {
  const body = `${userId}.${now + 10 * 60_000}`;
  return `${body}.${createHmac('sha256', stateKey()).update(body).digest('base64url')}`;
}
export function readState(state: string, now = Date.now()): string | null {
  const [user, exp, mac] = state.split('.');
  if (!user || !exp || !mac || Number(exp) < now) return null;
  const want = createHmac('sha256', stateKey()).update(`${user}.${exp}`).digest();
  const got = Buffer.from(mac, 'base64url');
  return got.length === want.length && timingSafeEqual(got, want) ? user : null;
}

/** Eligible = filed dossier papers: the latest version, not deleted, outside the inbox and the trash. */
const ELIGIBLE = Prisma.sql`FROM stored_file f JOIN dossier_folder d ON d.id::text = f.owner_id LEFT JOIN drive_sync s ON s.document_id = f.document_id
  WHERE f.owner_type = ${DOSSIER_OWNER} AND f.latest AND f.deleted_at IS NULL AND NOT (d.parent_id IS NULL AND d.code IN (${INBOX}, ${TRASH}))`;
const DONE = Prisma.sql`(s.drive_file_id IS NOT NULL AND s.file_id = f.id AND s.folder_id = f.owner_id)`;

interface Pending { id: string; document_id: string; owner_id: string; name: string; mime: string; storage_key: string; drive_file_id: string | null; drive_parent_id: string | null; attempts: number | null }

@Injectable()
export class DriveService implements OnModuleInit, OnModuleDestroy {
  /** Every call to Google goes through here, so tests replace it and nothing leaves the machine. */
  http: Http = (url, init) => fetch(url, init);
  private readonly log = new Logger('DriveSync');
  private timer?: NodeJS.Timeout;
  private running?: Promise<void>;
  private client?: { sig: string; drive: DriveClient };

  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  onModuleInit() {
    // Tests call run() themselves; a timer there would fire into a database being wiped.
    if (process.env.NODE_ENV === 'test') return;
    this.timer = setInterval(() => void this.run(), EVERY_MS);
    this.timer.unref();
  }

  onModuleDestroy() {
    clearInterval(this.timer);
  }

  settings() {
    return this.prisma.driveSetting.findUnique({ where: { id: 1 } });
  }

  credentials(row: DriveSetting | null): Credentials | null {
    try {
      if (row?.kind === 'SERVICE_ACCOUNT' && row.serviceAccountKey) return { kind: 'SERVICE_ACCOUNT', account: JSON.parse(unseal(row.serviceAccountKey)) };
      if (row?.kind === 'OAUTH' && row.clientId && row.clientSecret && row.refreshToken) {
        return { kind: 'OAUTH', clientId: row.clientId, clientSecret: unseal(row.clientSecret), refreshToken: unseal(row.refreshToken) };
      }
    } catch {
      this.log.warn('Saved Google Drive credentials cannot be opened (auth key changed?); enter them again.');
    }
    return null;
  }

  /** One client per saved setting, so its access token is reused until shortly before it expires. */
  clientFor(row: DriveSetting | null): DriveClient | null {
    const creds = this.credentials(row);
    if (!creds || !row) return null;
    const sig = row.updatedAt.toISOString();
    if (this.client?.sig !== sig) this.client = { sig, drive: new DriveClient(creds, (u, i) => this.http(u, i)) };
    return this.client.drive;
  }

  async counts() {
    const [c] = await this.prisma.$queryRaw<{ total: number; synced: number; failed: number }[]>`
      SELECT count(*)::int AS total, count(*) FILTER (WHERE ${DONE})::int AS synced, count(*) FILTER (WHERE NOT ${DONE} AND s.error IS NOT NULL)::int AS failed ${ELIGIBLE}`;
    return { synced: c!.synced, failed: c!.failed, waiting: c!.total - c!.synced - c!.failed };
  }

  /** «Đồng bộ lại»: failed papers are tried now instead of at their next turn. */
  async retryNow() {
    await this.prisma.driveSync.updateMany({ where: { nextTryAt: { not: null } }, data: { nextTryAt: null } });
    void this.run();
  }

  run(): Promise<void> {
    this.running ??= this.push().catch((e: Error) => this.log.warn(`drive sync: ${e.message}`)).finally(() => (this.running = undefined));
    return this.running;
  }

  private async push() {
    const row = await this.settings();
    const drive = row?.enabled && row.rootFolderId ? this.clientFor(row) : null;
    if (!drive) return;
    let fatal: string | null = null;
    await this.prisma.$transaction(async (tx) => {
      // Two API instances would upload the same paper twice; the lock lets one push at a time.
      const [lock] = await tx.$queryRaw<{ ok: boolean }[]>`SELECT pg_try_advisory_xact_lock(hashtext('drive-sync')) AS ok`;
      if (!lock?.ok) return;
      const folders = new Map<string, string>();
      for (let round = 0; round < 1000 && !fatal; round++) {
        const batch = await this.prisma.$queryRaw<Pending[]>`
          SELECT f.id, f.document_id, f.owner_id, f.name, f.mime, f.storage_key, s.drive_file_id, s.drive_parent_id, s.attempts ${ELIGIBLE}
          AND NOT ${DONE} AND (s.next_try_at IS NULL OR s.next_try_at <= now()) ORDER BY f.created_at LIMIT ${BATCH}`;
        if (!batch.length) break;
        for (const f of batch) {
          fatal = await this.pushOne(drive, row!.rootFolderId!, f, folders);
          if (fatal) break;
        }
      }
    }, { timeout: 60 * 60_000, maxWait: 10_000 });
    await this.prisma.driveSetting.update({ where: { id: 1 }, data: { lastRunAt: new Date(), lastError: fatal } });
  }

  /** Returns the message that stops the whole run (the connection is broken), or null. */
  private async pushOne(drive: DriveClient, root: string, f: Pending, folders: Map<string, string>): Promise<string | null> {
    const key = { documentId: f.document_id, fileId: f.id, folderId: f.owner_id };
    try {
      let parent = root;
      for (const name of await this.pathOf(f.owner_id)) {
        const k = `${parent}/${name}`;
        if (!folders.has(k)) folders.set(k, await drive.folder(name, parent));
        parent = folders.get(k)!;
      }
      const data = await readBytes(f.storage_key).catch(() => { throw new DriveError('Không đọc được tệp trong kho lưu trữ.', 0); });
      const id = await drive.put({ name: f.name, mime: f.mime, data }, parent, f.drive_file_id ? { id: f.drive_file_id, parentId: f.drive_parent_id } : undefined);
      const done = { ...key, driveFileId: id, driveParentId: parent, syncedAt: new Date(), error: null, attempts: 0, nextTryAt: null };
      await this.prisma.driveSync.upsert({ where: { documentId: f.document_id }, create: done, update: done });
      return null;
    } catch (e) {
      const err = e instanceof DriveError ? e : new DriveError('Lỗi không xác định khi gửi tệp lên Google Drive.', 0);
      if (!(e instanceof DriveError)) this.log.warn(`drive sync ${f.document_id}: ${(e as Error).message}`);
      if (err.auth) return err.message;
      const attempts = (f.attempts ?? 0) + 1;
      const failed = { ...key, error: err.message, attempts, nextTryAt: new Date(Date.now() + Math.min(5 * 60_000 * 2 ** (attempts - 1), MAX_WAIT_MS)) };
      await this.prisma.driveSync.upsert({ where: { documentId: f.document_id }, create: failed, update: failed });
      return null;
    }
  }

  /** «<project name>/<folder>/<sub-folder>…», each folder named as the tree shows it («01.1.03 Hợp đồng dự án…»). */
  private async pathOf(folderId: string): Promise<string[]> {
    const names: string[] = [];
    let projectCode = '';
    for (let id: string | null = folderId; id;) {
      const d: { parentId: string | null; code: string | null; name: string; projectCode: string } = await this.prisma.dossierFolder.findUniqueOrThrow({ where: { id }, select: { parentId: true, code: true, name: true, projectCode: true } });
      names.unshift(d.code ? `${d.code} ${d.name}` : d.name);
      projectCode = d.projectCode;
      id = d.parentId;
    }
    const project = await this.prisma.project.findUniqueOrThrow({ where: { code: projectCode }, select: { name: true } });
    return [project.name, ...names];
  }
}
