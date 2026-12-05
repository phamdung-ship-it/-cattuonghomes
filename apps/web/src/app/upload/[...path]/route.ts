const API = process.env.API_URL || 'http://localhost:3040';

// Only the two upload routes: this is not a general proxy.
const ALLOWED = [/^files$/, /^intake\/[^/]+\/archive$/];

/**
 * Uploads stream straight to the API. Next's rewrite proxy moved a 24 MB body at under 1 MB/s and gave up
 * after 30 s (measured inside the cluster), so large scans failed with a bare 500.
 */
export async function POST(req: Request, { params }: { params: Promise<{ path: string[] }> }) {
  const path = (await params).path.join('/');
  if (!ALLOWED.some((r) => r.test(path))) return Response.json({ message: 'Không tìm thấy.' }, { status: 404 });
  const headers = new Headers();
  for (const h of ['cookie', 'content-type', 'content-length']) {
    const v = req.headers.get(h);
    if (v) headers.set(h, v);
  }
  const res = await fetch(`${API}/${path}`, { method: 'POST', headers, body: req.body, duplex: 'half' } as RequestInit);
  return new Response(res.body, { status: res.status, headers: { 'content-type': res.headers.get('content-type') ?? 'application/json' } });
}
