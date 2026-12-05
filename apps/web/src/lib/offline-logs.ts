import { api } from '@home/ui';

/** NK-03: site logs written with no signal wait on the phone and go out once it is back, with the time they were written. */
const KEY = 'site-log-queue';
type Queued = { body: Record<string, unknown>; recordedAt: string };

const read = (): Queued[] => JSON.parse(localStorage.getItem(KEY) ?? '[]') as Queued[];
const write = (q: Queued[]) => localStorage.setItem(KEY, JSON.stringify(q));
export const queuedLogs = () => (typeof window === 'undefined' ? 0 : read().length);

/** The new log's id, or 'queued' when there is no connection; a refusal from the server is thrown as usual. */
export async function sendLog(body: Record<string, unknown>): Promise<{ id: string } | 'queued'> {
  const queue = () => { write([...read(), { body, recordedAt: new Date().toISOString() }]); return 'queued' as const; };
  if (!navigator.onLine) return queue();
  try {
    return await api<{ id: string }>('/api/site-logs', { method: 'POST', body });
  } catch (e) {
    // fetch fails with a TypeError when the network is gone; anything else is the server's answer.
    if (e instanceof TypeError) return queue();
    throw e;
  }
}

/** Sends what waits, oldest first; a log the server refuses is dropped and reported, so one bad log cannot block the rest. */
export async function flushLogs(): Promise<{ sent: number; failed: string[] }> {
  let sent = 0;
  const failed: string[] = [];
  for (const q of read()) {
    try {
      await api('/api/site-logs', { method: 'POST', body: { ...q.body, recordedAt: q.recordedAt } });
      sent++;
    } catch (e) {
      if (e instanceof TypeError) break;
      failed.push((e as Error).message);
    }
    write(read().slice(1));
  }
  return { sent, failed };
}
