'use client';

import { Badge, Card, DataTable, type Tone } from '@home/ui';
import { ExternalLink } from 'lucide-react';
import Link from 'next/link';
import { vnDate } from '@/lib/schedule';

export interface BulletinItem {
  lawChangeId: string | null; lawId: string | null; number: string; title: string; issuedOn: string | null; effectiveOn: string | null;
  headline: string; summary: string; points: string[]; impact: string; advice: string; departments: string; compare?: Comparison | null;
}
export interface Comparison {
  relation: string; confidence: string; oldLaws: { id: string; number: string; hasText: boolean }[]; warnings: string[];
  rows: { newArticle: string; change: string; oldRef: string; oldText: string; newText: string; impact: string; oldLawId: string | null }[];
}
const CHANGE: Record<string, string> = { AMENDED: 'Sửa đổi', ADDED: 'Bổ sung', REPEALED: 'Bãi bỏ', REPLACED: 'Thay thế', NEW: 'Quy định mới' };
const RELATION: Record<string, string> = { REPLACES_ALL: 'Thay thế toàn bộ', AMENDS_PART: 'Sửa đổi một phần', REPEALS: 'Bãi bỏ', GUIDES: 'Hướng dẫn', NEW: 'Ban hành mới', UNKNOWN: 'Chưa xác định' };
const CONFIDENCE: Record<string, [string, Tone]> = { HIGH: ['Tin cậy cao', 'success'], MEDIUM: ['Tin cậy trung bình', 'warning'], LOW: ['Tin cậy thấp', 'danger'] };

/** The old–new table of an amending text: the old wording is the library's, with a link to the article. */
export function CompareTable({ c }: { c: Comparison }) {
  return (
    <div className="mt-3 flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Badge tone="info">{RELATION[c.relation] ?? c.relation}</Badge>
        <Badge tone={CONFIDENCE[c.confidence]?.[1] ?? 'neutral'}>{CONFIDENCE[c.confidence]?.[0] ?? c.confidence}</Badge>
        {c.oldLaws.length > 0 && <span className="text-muted">Văn bản cũ: {c.oldLaws.map((o, i) => <span key={o.id}>{i ? ', ' : ''}<Link className="text-link" href={`/tra-cuu-phap-luat/${o.id}`}>{o.number}</Link>{o.hasText ? '' : ' (chưa có toàn văn)'}</span>)}</span>}
      </div>
      {/* short list: the changed articles of one text */}
      <DataTable
        rows={c.rows.map((r, i) => ({ ...r, i }))}
        rowKey={(r) => String(r.i)}
        emptyText="Không có dòng so sánh"
        columns={[
          { id: 'n', header: 'Điều (mới)', value: (r) => r.newArticle },
          { id: 'c', header: 'Thay đổi', cell: (r) => <>{CHANGE[r.change] ?? r.change}{r.oldRef && <div className="text-xs text-muted">{r.oldRef}</div>}</> },
          { id: 'o', header: 'Quy định cũ', wrap: true, cell: (r) => (r.oldText ? <><div className="line-clamp-6 whitespace-pre-line">{r.oldText}</div>{r.oldLawId && <Link className="text-xs text-link" href={`/tra-cuu-phap-luat/${r.oldLawId}`}>Mở điều cũ</Link>}</> : <span className="text-xs text-warning">{r.change === 'NEW' ? '—' : 'Chưa đối chiếu được'}</span>) },
          { id: 'w', header: 'Quy định mới', wrap: true, cell: (r) => <span className="whitespace-pre-line">{r.newText}</span> },
          { id: 'i', header: 'Tác động', value: (r) => r.impact },
        ]}
      />
      {c.warnings.length > 0 && <ul className="list-disc rounded-md bg-warning-soft py-2 pl-6 pr-3 text-xs text-warning">{c.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>}
    </div>
  );
}

export interface BulletinDraft { draftId: string; title: string; kind: string; agency: string; field: string; commentDue: string | null; sourceUrl: string; headline: string; summary: string }

export const BULLETIN_TONE: Record<string, Tone> = { DRAFT: 'neutral', PENDING: 'warning', APPROVED: 'info', PUBLISHED: 'success', SUPERSEDED: 'neutral', CANCELLED: 'neutral' };

/** Pháp chế's own tabs of the newsletter; everyone else reads the issues only. */
/** An issue as the reader sees it: the intro, each text written up, then the drafts open for comment. */
export function BulletinBody({ intro, items, drafts, correction }: { intro: string; items: BulletinItem[]; drafts: BulletinDraft[]; correction?: string }) {
  return (
    <div className="flex flex-col gap-4">
      {correction && <p className="rounded-md bg-warning-soft px-3 py-2 text-sm text-warning">Đính chính: {correction}</p>}
      {intro && <p className="whitespace-pre-wrap text-base text-navy">{intro}</p>}
      {items.map((m, i) => (
        <Card key={i} className="p-4">
          <h3 className="text-lg font-semibold text-navy">{m.headline}</h3>
          <p className="mt-0.5 text-sm text-muted">
            {m.lawId ? <Link className="text-link" href={`/tra-cuu-phap-luat/${m.lawId}`}>{m.number || m.title}</Link> : m.number}
            {m.number && m.title !== m.headline ? ` · ${m.title}` : ''}{m.issuedOn ? ` · ban hành ${vnDate(m.issuedOn)}` : ''}{m.effectiveOn ? ` · hiệu lực ${vnDate(m.effectiveOn)}` : ''}
          </p>
          {m.summary && <p className="mt-2 whitespace-pre-wrap text-base">{m.summary}</p>}
          {m.points.length > 0 && (
            <div className="mt-2">
              <div className="text-xs font-semibold text-muted">Điểm mới</div>
              <ul className="mt-1 list-disc pl-5 text-base">{m.points.map((p, j) => <li key={j}>{p}</li>)}</ul>
            </div>
          )}
          <div className="mt-2 grid gap-2 text-sm sm:grid-cols-3">
            {m.impact && <p><b>Tác động:</b> {m.impact}</p>}
            {m.advice && <p><b>Kiến nghị:</b> {m.advice}</p>}
            {m.departments && <p><b>Bộ phận lưu ý:</b> {m.departments}</p>}
          </div>
          {m.compare && m.compare.rows.length > 0 && <CompareTable c={m.compare} />}
        </Card>
      ))}
      {drafts.length > 0 && (
        <div className="flex flex-col gap-2">
          <h3 className="text-lg font-semibold text-navy">Dự thảo đang lấy ý kiến</h3>
          {drafts.map((d) => (
            <Card key={d.draftId} className="p-3">
              <div className="font-semibold text-navy">{d.headline || d.title}</div>
              <div className="text-sm text-muted">{[d.kind, d.agency, d.commentDue && `góp ý đến ${vnDate(d.commentDue)}`, d.field].filter(Boolean).join(' · ')}</div>
              {d.summary && <p className="mt-1 whitespace-pre-wrap text-sm">{d.summary}</p>}
              {d.sourceUrl && <a className="mt-1 inline-flex items-center gap-1 text-sm text-link" href={d.sourceUrl} target="_blank" rel="noreferrer">Xem dự thảo<ExternalLink className="size-3.5" /></a>}
            </Card>
          ))}
        </div>
      )}
      {!items.length && !drafts.length && <Badge tone="neutral">Bản tin chưa có văn bản</Badge>}
    </div>
  );
}
