import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

export type Http = (url: string, init?: RequestInit) => Promise<Response>;

const OAUTH = 'https://oauth.zaloapp.com/v4/oa';
const API = 'https://openapi.zalo.me';

export class ZaloError extends Error {}

/** PKCE without server memory: the verifier is derived from the signed state, so any API process can finish the login. */
export const verifierOf = (state: string) => createHmac('sha256', process.env.AUTH_PRIVATE_KEY ?? '').update(`zalo-pkce:${state}`).digest('base64url');
const challengeOf = (verifier: string) => createHash('sha256').update(verifier).digest('base64url');

export const permissionUrl = (appId: string, redirectUri: string, state: string) =>
  `${OAUTH}/permission?${new URLSearchParams({ app_id: appId, redirect_uri: redirectUri, code_challenge: challengeOf(verifierOf(state)), state })}`;

export interface Tokens { accessToken: string; refreshToken: string; expiresAt: Date }

/** Code (after «Cho phép») or refresh token → a fresh pair; Zalo answers errors with HTTP 200 and an error field. */
export async function tokenCall(http: Http, appId: string, appSecret: string, params: Record<string, string>, now = Date.now()): Promise<Tokens> {
  const r = await http(`${OAUTH}/access_token`, {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', secret_key: appSecret },
    body: new URLSearchParams({ app_id: appId, ...params }), signal: AbortSignal.timeout(20_000),
  });
  const j = (await r.json().catch(() => ({}))) as { access_token?: string; refresh_token?: string; expires_in?: string | number; error_description?: string; error_name?: string; error?: unknown };
  if (!j.access_token || !j.refresh_token) throw new ZaloError(`Zalo không cấp quyền: ${j.error_description || j.error_name || j.error || r.status}`);
  return { accessToken: j.access_token, refreshToken: j.refresh_token, expiresAt: new Date(now + (Number(j.expires_in) || 3600) * 1000) };
}

async function apiGet<T>(http: Http, token: string, path: string, data?: object): Promise<T> {
  const r = await http(`${API}${path}${data ? `?data=${encodeURIComponent(JSON.stringify(data))}` : ''}`, { headers: { access_token: token }, signal: AbortSignal.timeout(20_000) });
  const j = (await r.json().catch(() => ({}))) as { error?: number; message?: string; data?: T };
  if (j.error) throw new ZaloError(`Zalo báo lỗi ${j.error}: ${j.message ?? ''}`.trim());
  return j.data as T;
}

export const oaInfo = (http: Http, token: string) => apiGet<{ oa_id: string; name: string }>(http, token, '/v2.0/oa/getoa');

/** Name and, once the person pressed «Chia sẻ thông tin» with the OA, phone. */
export async function profile(http: Http, token: string, uid: string) {
  const p = await apiGet<{ display_name?: string; shared_info?: { name?: string; phone?: string | number; address?: string } }>(http, token, '/v3.0/oa/user/detail', { user_id: uid });
  return { name: String(p?.shared_info?.name || p?.display_name || '').trim(), phone: p?.shared_info?.phone ? String(p.shared_info.phone) : '', address: p?.shared_info?.address ?? '' };
}

/** X-ZEvent-Signature: mac = sha256(appId + body + timestamp + OA Secret Key). */
export function signatureOk(raw: string, header: string | undefined, appId: string, oaSecret: string, timestamp: string) {
  if (!header || !oaSecret) return false;
  const want = Buffer.from(`mac=${createHash('sha256').update(appId + raw + timestamp + oaSecret).digest('hex')}`);
  const got = Buffer.from(header);
  return got.length === want.length && timingSafeEqual(got, want);
}

const KIND: Record<string, string> = {
  image: 'ảnh', gif: 'ảnh động', sticker: 'nhãn dán', audio: 'ghi âm', video: 'video', file: 'tệp', location: 'vị trí', link: 'liên kết', business_card: 'danh thiếp',
};

/** What a webhook event means for the contact log: who, and the line to write; null when it is nothing to log. */
export function readEvent(b: { event_name?: string; sender?: { id?: string }; recipient?: { id?: string }; follower?: { id?: string }; oa_id?: string; message?: { text?: string } }) {
  const ev = String(b.event_name ?? '');
  if (ev === 'follow' || ev === 'unfollow') {
    const uid = String(b.follower?.id ?? '');
    return uid ? { uid, oaId: String(b.oa_id ?? ''), text: ev === 'follow' ? 'Quan tâm OA' : 'Bỏ quan tâm OA' } : null;
  }
  if (!ev.startsWith('user_send_')) return null;
  const uid = String(b.sender?.id ?? '');
  const kind = ev.slice('user_send_'.length);
  const text = kind === 'text' ? String(b.message?.text ?? '').trim() : `[Gửi ${KIND[kind] ?? kind}]${b.message?.text ? ` ${b.message.text}` : ''}`;
  return uid && text ? { uid, oaId: String(b.recipient?.id ?? ''), text } : null;
}

/** eSMS account balance: proves the API key and secret key are right without sending anything. */
export async function esmsBalance(http: Http, apiKey: string, secretKey: string) {
  const r = await http('https://rest.esms.vn/MainService.svc/json/GetBalance_json/', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ApiKey: apiKey, SecretKey: secretKey }), signal: AbortSignal.timeout(20_000),
  });
  const j = (await r.json().catch(() => ({}))) as { CodeResponse?: string | number; Balance?: number; ErrorMessage?: string };
  if (String(j.CodeResponse) !== '100') throw new ZaloError(`eSMS từ chối (mã ${j.CodeResponse ?? r.status})${j.ErrorMessage ? `: ${j.ErrorMessage}` : ''}`);
  return Number(j.Balance ?? 0);
}
