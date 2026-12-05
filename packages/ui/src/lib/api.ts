'use client';

export class ApiError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

// A screen fires its calls together, so a lapsed token gets several 401s at once. One renewal serves them all: each
// renewal revokes the refresh token, so a second one arriving after it fails and sends the person to sign-in.
let renewing: Promise<boolean> | null = null;
const renew = () => (renewing ??= fetch('/auth/refresh', { method: 'POST' }).then((r) => r.ok).finally(() => { renewing = null; }));

/**
 * fetch for this app's API. The access token lasts 15 minutes, so a 401 first renews the session
 * with the 30-day refresh cookie and retries once; only if that fails does it go to sign-in.
 */
export async function api<T>(path: string, init: { method?: string; body?: unknown; signal?: AbortSignal } = {}): Promise<T> {
  const send = () =>
    fetch(path, {
      method: init.method ?? 'GET',
      signal: init.signal,
      // A FormData body (file upload) sets its own multipart content type.
      headers: init.body === undefined || init.body instanceof FormData ? undefined : { 'Content-Type': 'application/json' },
      body: init.body === undefined ? undefined : init.body instanceof FormData ? init.body : JSON.stringify(init.body),
    });
  let res = await send();
  if (res.status === 401) {
    if (!(await renew())) {
      window.location.href = `/dang-nhap?next=${encodeURIComponent(window.location.pathname)}`;
      throw new ApiError(401, 'Phiên đăng nhập đã hết hạn.');
    }
    res = await send();
  }
  if (res.status === 413) throw new ApiError(413, init.body instanceof FormData ? 'Tệp vượt dung lượng cho phép (25 MB mỗi tệp; tệp lớn hơn hãy nén .zip).' : 'Nội dung quá dài để lưu một lần (tối đa khoảng 10 MB chữ).');
  // A call aborted while its body streams must reject, not resolve as {}: the screen would render {} as its data.
  const data = await res.json().catch((e) => { if (init.signal?.aborted) throw e; return {}; });
  if (!res.ok) {
    const message = Array.isArray(data.message) ? data.message[0] : data.message;
    throw new ApiError(res.status, typeof message === 'string' ? message : 'Có lỗi, vui lòng thử lại.');
  }
  return data as T;
}

/**
 * A file upload that reports bytes sent: fetch cannot, and a 20 MB scan on a slow line would otherwise sit
 * behind a frozen label. Same session renewal as api().
 */
export async function apiUpload<T>(path: string, body: FormData, onProgress: (sent: number, total: number) => void): Promise<T> {
  const send = () =>
    new Promise<{ status: number; data: Record<string, unknown> }>((ok, fail) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', path);
      xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded, e.total);
      xhr.onload = () => {
        let data = {};
        try { data = JSON.parse(xhr.responseText); } catch { /* an empty or HTML error page */ }
        ok({ status: xhr.status, data });
      };
      xhr.onerror = () => fail(new ApiError(0, 'Mất kết nối khi tải tệp lên.'));
      xhr.send(body);
    });
  let res = await send();
  if (res.status === 401) {
    if (!(await renew())) {
      window.location.href = `/dang-nhap?next=${encodeURIComponent(window.location.pathname)}`;
      throw new ApiError(401, 'Phiên đăng nhập đã hết hạn.');
    }
    res = await send();
  }
  if (res.status === 413) throw new ApiError(413, 'Tệp vượt dung lượng cho phép (25 MB mỗi tệp; tệp lớn hơn hãy nén .zip).');
  if (res.status < 200 || res.status >= 300) {
    const m = res.data.message;
    const message = Array.isArray(m) ? m[0] : m;
    throw new ApiError(res.status, typeof message === 'string' ? message : 'Có lỗi, vui lòng thử lại.');
  }
  return res.data as T;
}
