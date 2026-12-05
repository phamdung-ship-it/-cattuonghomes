'use client';

import { useCallback, useEffect, useState } from 'react';
import { api } from './api';
import { toast } from '../components/toaster';

/**
 * One GET whose URL follows the screen's month, week or project. The last answer stays on screen
 * while the next one loads, so switching does not blank the page and make it jump; an answer that
 * arrives after the user has moved on is dropped. `url` null waits (e.g. no project picked yet).
 */
export function useData<T>(url: string | null) {
  const [data, setData] = useState<T>();
  const [loading, setLoading] = useState(true);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    if (!url) return;
    const abort = new AbortController();
    setLoading(true);
    api<T>(url, { signal: abort.signal })
      .then(setData)
      .catch((e: Error) => abort.signal.aborted || toast.error(e.message))
      .finally(() => abort.signal.aborted || setLoading(false));
    return () => abort.abort();
  }, [url, version]);
  return { data, setData, loading, reload: useCallback(() => setVersion((v) => v + 1), []) };
}
