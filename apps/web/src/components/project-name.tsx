'use client';

import { api, type Page } from '@home/ui';
import { useEffect, useState } from 'react';

let names: Promise<Map<string, string>> | undefined;

/** A project as people say it, «99 · Nhà ở thu nhập thấp», where a list only has its code; no project is «Chung». */
export function ProjectName({ code }: { code: string | null | undefined }) {
  const [map, setMap] = useState<Map<string, string>>();
  useEffect(() => {
    names ??= api<Page<{ code: string; name: string; displayName?: string | null }>>('/api/projects?size=200')
      .then((p) => new Map(p.items.map((r) => [r.code, r.displayName || r.name])), () => new Map<string, string>());
    void names.then(setMap);
  }, []);
  if (!code) return <span className="text-muted">Chung</span>;
  const name = map?.get(code);
  return <span className="whitespace-nowrap" title={name}><b className="font-medium">{code}</b>{name && <span className="text-muted"> · {name}</span>}</span>;
}
