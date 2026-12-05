'use client';

import Link from 'next/link';
import { Fragment, type ReactNode } from 'react';

/**
 * The few markdown forms the assistant writes: paragraphs, headings, lists, tables, code, bold, inline code and links.
 * Built as React nodes, never as HTML, so nothing the model writes can run in the page; only app paths become links.
 */
export function Markdown({ text, staffName }: { text: string; staffName: (handle: string) => string | null }) {
  return <div className="space-y-2 text-sm leading-relaxed text-text">{blocks(text).map((b, i) => <Fragment key={i}>{render(b, staffName)}</Fragment>)}</div>;
}

type Block = { kind: 'p' | 'h' | 'code'; text: string } | { kind: 'ul' | 'ol'; items: string[] } | { kind: 'table'; rows: string[][] };

function blocks(text: string): Block[] {
  const out: Block[] = [];
  const lines = text.replace(/\r/g, '').split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (!line.trim()) continue;
    if (line.startsWith('```')) {
      const body: string[] = [];
      while (++i < lines.length && !lines[i]!.startsWith('```')) body.push(lines[i]!);
      out.push({ kind: 'code', text: body.join('\n') });
    } else if (/^#{1,4} /.test(line)) out.push({ kind: 'h', text: line.replace(/^#+ /, '') });
    else if (/^\s*\|/.test(line)) {
      const rows: string[][] = [];
      for (; i < lines.length && /^\s*\|/.test(lines[i]!); i++) {
        if (/^\s*\|[\s:|-]+\|\s*$/.test(lines[i]!)) continue;
        rows.push(lines[i]!.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim()));
      }
      i--;
      out.push({ kind: 'table', rows });
    } else if (/^\s*([-*•]|\d+[.)]) /.test(line)) {
      const ordered = /^\s*\d+[.)] /.test(line);
      const items: string[] = [];
      for (; i < lines.length && /^\s*([-*•]|\d+[.)]) /.test(lines[i]!); i++) items.push(lines[i]!.replace(/^\s*([-*•]|\d+[.)]) /, ''));
      i--;
      out.push({ kind: ordered ? 'ol' : 'ul', items });
    } else {
      const para: string[] = [line];
      while (i + 1 < lines.length && lines[i + 1]!.trim() && !/^(\s*([-*•|]|\d+[.)]) |#{1,4} |```)/.test(lines[i + 1]!)) para.push(lines[++i]!);
      out.push({ kind: 'p', text: para.join('\n') });
    }
  }
  return out;
}

function render(b: Block, staffName: (h: string) => string | null): ReactNode {
  const inl = (t: string) => inline(t, staffName);
  switch (b.kind) {
    case 'h': return <p className="font-semibold text-navy">{inl(b.text)}</p>;
    case 'code': return <pre className="overflow-x-auto rounded-lg bg-surface p-3 text-xs">{b.text}</pre>;
    case 'ul': return <ul className="list-disc space-y-1 pl-5">{b.items.map((t, i) => <li key={i}>{inl(t)}</li>)}</ul>;
    case 'ol': return <ol className="list-decimal space-y-1 pl-5">{b.items.map((t, i) => <li key={i}>{inl(t)}</li>)}</ol>;
    case 'table': {
      const cols = Math.max(...b.rows.map((r) => r.length));
      return (
        <div className="overflow-x-auto rounded-lg border border-border">
          <div className="grid min-w-max text-xs" style={{ gridTemplateColumns: `repeat(${cols}, minmax(6rem, auto))` }}>
            {b.rows.flatMap((r, ri) => Array.from({ length: cols }, (_, ci) => (
              <div key={`${ri}-${ci}`} className={ri === 0 ? 'bg-table-head px-2 py-1.5 font-semibold text-on-table-head' : 'border-t border-border px-2 py-1.5'}>{inl(r[ci] ?? '')}</div>
            )))}
          </div>
        </div>
      );
    }
    default: return <p className="whitespace-pre-line">{inl(b.text)}</p>;
  }
}

function inline(text: string, staffName: (h: string) => string | null): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /\*\*([^*]+)\*\*|`([^`]+)`|\[([^\]]+)\]\(([^)\s]+)\)|@([a-z-]+)/g;
  let last = 0;
  for (const m of text.matchAll(re)) {
    if (m.index! > last) out.push(text.slice(last, m.index));
    const k = out.length;
    if (m[1]) out.push(<strong key={k} className="font-semibold">{m[1]}</strong>);
    else if (m[2]) out.push(<code key={k} className="rounded bg-surface px-1 text-xs">{m[2]}</code>);
    else if (m[3]) out.push(m[4]!.startsWith('/') && !m[4]!.startsWith('//') ? <Link key={k} href={m[4]!} className="font-medium text-link underline-offset-2 hover:underline">{m[3]}</Link> : m[3]);
    else {
      const name = staffName(m[5]!);
      out.push(name ? <span key={k} className="rounded bg-blue-soft px-1 font-medium text-link">@{name}</span> : m[0]);
    }
    last = m.index! + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}
