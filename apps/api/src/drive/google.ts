import { createSign } from 'node:crypto';

/**
 * Full Drive scope: `drive.file` only reaches files the app created or the person opened with it, so a folder the
 * customer picked and shared with us stays out of reach, for the service account and the Gmail owner alike.
 */
export const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive';
export const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const API = 'https://www.googleapis.com/drive/v3/files';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';
const FOLDER = 'application/vnd.google-apps.folder';

export type Http = (url: string, init?: RequestInit) => Promise<Response>;
export interface ServiceAccount { client_email: string; private_key: string }
export type Credentials =
  | { kind: 'SERVICE_ACCOUNT'; account: ServiceAccount }
  | { kind: 'OAUTH'; clientId: string; clientSecret: string; refreshToken: string };

/** A Google failure worded for the person; `auth` means no file can go through until the connection is fixed. */
export class DriveError extends Error {
  constructor(message: string, readonly status: number, readonly auth = false) {
    super(message);
  }
}

const b64url = (v: Buffer | string) => Buffer.from(v).toString('base64url');

export function serviceAccountJwt(sa: ServiceAccount, now = Date.now()): string {
  const iat = Math.floor(now / 1000);
  const head = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = b64url(JSON.stringify({ iss: sa.client_email, scope: DRIVE_SCOPE, aud: TOKEN_URL, iat, exp: iat + 3600 }));
  const sig = createSign('RSA-SHA256').update(`${head}.${claims}`).sign(sa.private_key);
  return `${head}.${claims}.${b64url(sig)}`;
}

/** The folder ID from a pasted Drive link (folders/…, open?id=…) or from the bare ID. */
export function folderIdOf(input: string): string | null {
  const s = input.trim();
  const m = s.match(/\/folders\/([\w-]{10,})/) ?? s.match(/[?&]id=([\w-]{10,})/);
  if (m) return m[1]!;
  return /^[\w-]{10,}$/.test(s) ? s : null;
}

export function parseServiceAccount(json: string): ServiceAccount | null {
  try {
    const v = JSON.parse(json) as Partial<ServiceAccount>;
    return typeof v.client_email === 'string' && typeof v.private_key === 'string' && v.private_key.includes('PRIVATE KEY') ? { client_email: v.client_email, private_key: v.private_key } : null;
  } catch {
    return null;
  }
}

export function consentUrl(clientId: string, redirectUri: string, state: string): string {
  // prompt=consent makes Google hand out a refresh token again when the owner connects a second time.
  const q = new URLSearchParams({ client_id: clientId, redirect_uri: redirectUri, response_type: 'code', scope: DRIVE_SCOPE, access_type: 'offline', prompt: 'consent', state });
  return `https://accounts.google.com/o/oauth2/v2/auth?${q}`;
}

function googleError(status: number, data: unknown, token: boolean): DriveError {
  const d = data as { error?: string | { errors?: { reason?: string }[] } };
  const reason = typeof d?.error === 'string' ? d.error : d?.error?.errors?.[0]?.reason ?? '';
  if (reason === 'invalid_client' || reason === 'unauthorized_client') return new DriveError('Client ID hoặc Client Secret không đúng.', status, true);
  if (token || status === 401) return new DriveError('Google từ chối quyền truy cập (khoá sai, đã thu hồi hoặc hết hạn). Hãy kết nối lại.', status, true);
  if (reason === 'storageQuotaExceeded') return new DriveError('Tài khoản dịch vụ không có dung lượng riêng: thư mục phải nằm trong Bộ nhớ dùng chung (Shared Drive).', status, true);
  if (status === 404) return new DriveError('Không tìm thấy thư mục trên Google Drive, hoặc thư mục chưa được chia sẻ cho tài khoản kết nối.', status);
  if (status === 403 && /rateLimit|userRateLimit/i.test(reason)) return new DriveError('Google đang giới hạn lượt gọi, sẽ thử lại sau.', status);
  if (status === 403) return new DriveError('Tài khoản kết nối không có quyền ghi vào thư mục này.', status, true);
  if (status === 429 || status >= 500) return new DriveError('Google đang bận, sẽ thử lại sau.', status);
  return new DriveError(`Google báo lỗi (mã ${status}).`, status);
}

export async function callGoogle<T>(http: Http, url: string, init: RequestInit, token = false): Promise<T> {
  let res: Response;
  try {
    res = await http(url, { ...init, signal: AbortSignal.timeout(120_000) });
  } catch {
    throw new DriveError('Không kết nối được Google, thử lại sau.', 0);
  }
  const data: unknown = await res.json().catch(() => ({}));
  if (!res.ok) throw googleError(res.status, data, token);
  return data as T;
}

/** The refresh token the Gmail owner's «Cho phép» gives; empty when Google sent none. */
export async function exchangeCode(http: Http, clientId: string, clientSecret: string, code: string, redirectUri: string): Promise<string> {
  const body = new URLSearchParams({ grant_type: 'authorization_code', code, client_id: clientId, client_secret: clientSecret, redirect_uri: redirectUri });
  const data = await callGoogle<{ refresh_token?: string }>(http, TOKEN_URL, { method: 'POST', body }, true);
  return data.refresh_token ?? '';
}

const quote = (s: string) => `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;

export class DriveClient {
  private token?: { value: string; until: number };

  constructor(private readonly creds: Credentials, private readonly http: Http) {}

  private async accessToken(): Promise<string> {
    if (this.token && Date.now() < this.token.until) return this.token.value;
    const c = this.creds;
    const form: Record<string, string> = c.kind === 'SERVICE_ACCOUNT'
      ? { grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: serviceAccountJwt(c.account) }
      : { grant_type: 'refresh_token', refresh_token: c.refreshToken, client_id: c.clientId, client_secret: c.clientSecret };
    const data = await callGoogle<{ access_token: string; expires_in?: number }>(this.http, TOKEN_URL, { method: 'POST', body: new URLSearchParams(form) }, true);
    this.token = { value: data.access_token, until: Date.now() + ((data.expires_in ?? 3600) - 120) * 1000 };
    return data.access_token;
  }

  private async call<T>(url: string, init: RequestInit = {}): Promise<T> {
    const headers = new Headers(init.headers);
    headers.set('authorization', `Bearer ${await this.accessToken()}`);
    return callGoogle<T>(this.http, url, { ...init, headers });
  }

  /** The root folder's name and whether one child can be listed: «Kiểm tra kết nối». */
  async check(folderId: string): Promise<string> {
    const f = await this.call<{ name: string; mimeType: string }>(`${API}/${encodeURIComponent(folderId)}?fields=name,mimeType&supportsAllDrives=true`);
    await this.call(`${API}?${new URLSearchParams({ q: `${quote(folderId)} in parents and trashed=false`, pageSize: '1', fields: 'files(id)', supportsAllDrives: 'true', includeItemsFromAllDrives: 'true', corpora: 'allDrives' })}`);
    return f.name;
  }

  async folder(name: string, parentId: string): Promise<string> {
    const q = `name=${quote(name)} and ${quote(parentId)} in parents and mimeType='${FOLDER}' and trashed=false`;
    const found = await this.call<{ files: { id: string }[] }>(`${API}?${new URLSearchParams({ q, pageSize: '1', fields: 'files(id)', supportsAllDrives: 'true', includeItemsFromAllDrives: 'true', corpora: 'allDrives' })}`);
    if (found.files?.[0]) return found.files[0].id;
    const made = await this.call<{ id: string }>(`${API}?supportsAllDrives=true&fields=id`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name, mimeType: FOLDER, parents: [parentId] }),
    });
    return made.id;
  }

  /** Creates the file, or replaces the content, name and folder of the copy made before; a copy someone deleted is made again. */
  async put(file: { name: string; mime: string; data: Buffer }, parentId: string, before?: { id: string; parentId: string | null }): Promise<string> {
    const boundary = `erp${Date.now().toString(36)}`;
    const multipart = (meta: object) => Buffer.concat([
      Buffer.from(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${boundary}\r\nContent-Type: ${file.mime}\r\n\r\n`),
      file.data, Buffer.from(`\r\n--${boundary}--`),
    ]);
    const headers = { 'content-type': `multipart/related; boundary=${boundary}` };
    if (before) {
      const q = new URLSearchParams({ uploadType: 'multipart', supportsAllDrives: 'true', fields: 'id' });
      if (before.parentId !== parentId) {
        q.set('addParents', parentId);
        if (before.parentId) q.set('removeParents', before.parentId);
      }
      try {
        return (await this.call<{ id: string }>(`${UPLOAD}/${encodeURIComponent(before.id)}?${q}`, { method: 'PATCH', headers, body: multipart({ name: file.name }) })).id;
      } catch (e) {
        if (!(e instanceof DriveError && e.status === 404)) throw e;
      }
    }
    return (await this.call<{ id: string }>(`${UPLOAD}?uploadType=multipart&supportsAllDrives=true&fields=id`, { method: 'POST', headers, body: multipart({ name: file.name, parents: [parentId] }) })).id;
  }
}
