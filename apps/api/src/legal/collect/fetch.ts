import { X509Certificate } from 'node:crypto';
import { request } from 'node:https';
import { connect, rootCertificates } from 'node:tls';

/** A plain agent string: the scanner never tells an outside server whose system is asking. */
export const AGENT = 'Mozilla/5.0 (compatible; legal-watch/1.0)';
const MAX_BYTES = 25 * 1024 * 1024;
/** Two calls to the same host are at least this far apart, so the state portals never feel the scan. */
const SPACING_MS = 1500;
const intermediates = new Map<string, string>();
const lastCall = new Map<string, number>();

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function wait(host: string) {
  const left = (lastCall.get(host) ?? 0) + SPACING_MS - Date.now();
  if (left > 0) await sleep(left);
  lastCall.set(host, Date.now());
}

function get(url: string, ca: string[] | undefined, max: number, hops = 0): Promise<Buffer> {
  return new Promise((ok, fail) => {
    const req = request(url, { headers: { 'User-Agent': AGENT, 'Accept-Language': 'vi,en;q=0.5' }, timeout: 60_000, ...(ca ? { ca } : {}) }, (res) => {
      if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && hops < 5) {
        res.resume();
        const next = new URL(res.headers.location, url).toString();
        if (!next.startsWith('https://')) return fail(new Error(`Chuyển hướng không an toàn: ${next}`));
        return get(next, ca, max, hops + 1).then(ok, fail);
      }
      if (res.statusCode !== 200) {
        res.resume();
        return fail(new Error(`HTTP ${res.statusCode} ${url}`));
      }
      const parts: Buffer[] = [];
      let size = 0;
      res.on('data', (b: Buffer) => {
        size += b.length;
        if (size > max) req.destroy(new Error(`Tệp quá ${Math.round(max / 1048576)} MB: ${url}`));
        else parts.push(b);
      });
      res.on('end', () => ok(Buffer.concat(parts)));
      res.on('error', fail);
    });
    req.on('timeout', () => req.destroy(new Error(`Quá thời gian chờ: ${url}`)));
    req.on('error', fail);
    req.end();
  });
}

/**
 * Some state hosts (moc.gov.vn, the Công báo file CDN) send only their leaf certificate. Browsers fetch the missing
 * intermediate from the leaf's «CA Issuers» address; Node refuses. We do what browsers do: the intermediate is added to the
 * trusted roots for this host only, and the chain is still checked up to a real root and against the host name.
 */
async function intermediate(host: string): Promise<string> {
  const known = intermediates.get(host);
  if (known) return known;
  const aia = await new Promise<string>((ok, fail) => {
    // Reads the leaf only to learn the issuer address; nothing is sent over this connection.
    const s = connect({ host, port: 443, servername: host, rejectUnauthorized: false }, () => {
      const uri = s.getPeerCertificate().infoAccess?.['CA Issuers - URI']?.[0];
      s.end();
      if (uri) ok(uri);
      else fail(new Error(`Chứng chỉ ${host} không có địa chỉ CA Issuers`));
    });
    s.setTimeout(20_000, () => s.destroy(new Error(`Quá thời gian chờ TLS ${host}`)));
    s.on('error', fail);
  });
  const r = await fetch(aia, { headers: { 'User-Agent': AGENT }, signal: AbortSignal.timeout(20_000) });
  if (!r.ok) throw new Error(`HTTP ${r.status} ${aia}`);
  const pem = new X509Certificate(Buffer.from(await r.arrayBuffer())).toString();
  intermediates.set(host, pem);
  return pem;
}

export async function fetchBytes(url: string, max = MAX_BYTES): Promise<Buffer> {
  if (!url.startsWith('https://')) throw new Error(`Chỉ tải qua https: ${url}`);
  const host = new URL(url).hostname;
  await wait(host);
  try {
    return await get(url, intermediates.has(host) ? [...rootCertificates, intermediates.get(host)!] : undefined, max);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'UNABLE_TO_VERIFY_LEAF_SIGNATURE') throw e;
    return get(url, [...rootCertificates, await intermediate(host)], max);
  }
}

export const fetchPage = async (url: string) => (await fetchBytes(url, 5 * 1024 * 1024)).toString('utf8');

const ENTITIES: Record<string, string> = {
  nbsp: ' ', amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', ndash: '–', mdash: '—', ldquo: '“', rdquo: '”', lsquo: '‘', rsquo: '’', hellip: '…', laquo: '«', raquo: '»',
};
// The portals write Latin-1 accented vowels as named entities (&agrave;); the letters only Vietnamese has come as UTF-8 or numbers.
for (const v of 'aeiouyAEIOUY') for (const [n, mark] of Object.entries({ grave: '̀', acute: '́', circ: '̂', tilde: '̃', uml: '̈' })) ENTITIES[v + n] = (v + mark).normalize('NFC');

export function decode(s: string): string {
  return s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&([a-z]+);/gi, (m, t) => ENTITIES[t] ?? m);
}

export function htmlText(html: string): string {
  return decode(html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').normalize('NFC').trim();
}

/** dd/mm/yyyy → yyyy-mm-dd, kept as text so no time zone shifts the day. */
export function isoDay(s: string | null | undefined): string | null {
  const m = /(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(s ?? '');
  return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : null;
}

/** A source's failure as a short line for Pháp chế, without the technical detail. */
export function failureLabel(message: string): string {
  if (/\b(401|403)\b/.test(message)) return 'Nguồn từ chối truy cập';
  if (/\b429\b/.test(message)) return 'Nguồn giới hạn truy cập';
  if (/\b5\d\d\b/.test(message)) return 'Nguồn đang lỗi';
  if (/thời gian chờ|timeout|ETIMEDOUT|ECONNREFUSED|ECONNRESET|ENOTFOUND|EAI_AGAIN|socket hang up/i.test(message)) return 'Không kết nối được';
  return 'Không đọc được danh sách';
}
