'use client';

import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';

const KEY = 'home.recent';
const KEEP = 8;
export interface Recent { href: string; label: string; module: string }

const read = (): Recent[] => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '[]') as Recent[];
  } catch {
    return [];
  }
};

/** Remembers the menu screens this browser opened, newest first, so the home page can offer them again. */
export function RecentTracker({ items }: { items: Recent[] }) {
  const path = usePathname();
  useEffect(() => {
    // The longest matching menu entry, so /de-nghi-chi/123 counts as «Đề nghị chi».
    const hit = items.filter((i) => path === i.href || path.startsWith(`${i.href}/`)).sort((a, b) => b.href.length - a.href.length)[0];
    if (!hit) return;
    localStorage.setItem(KEY, JSON.stringify([hit, ...read().filter((r) => r.href !== hit.href)].slice(0, KEEP)));
  }, [path, items]);
  return null;
}

export function useRecent() {
  const [recent, setRecent] = useState<Recent[]>([]);
  useEffect(() => setRecent(read()), []);
  return recent;
}
