'use client';

import { fold } from '../global-search';
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight, Columns3, Download, Inbox, ListFilter, Search, X } from 'lucide-react';
import { isValidElement, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { cn } from '../lib/cn';
import { downloadXlsx } from '../lib/download';
import { isExpired } from '../lib/expiry';
import { fitColumns } from '../lib/fit-columns';
import { EMPTY, formatAgo, formatDate, formatDateTime, formatMoney } from '../lib/format';
import { pageItems } from '../lib/pages';
import { Badge } from './badge';
import { Button } from './button';
import { CheckMark } from './checkbox';
import { Popover, PopoverContent, PopoverTrigger } from './popover';
import { OptionText, optionMatches, Select, type Option } from './select';
import { Skeleton } from './skeleton';
import { toast } from './toaster';

/**
 * The kind decides alignment, width, number style and formatting, so two tables showing the same
 * kind of column look the same without anyone choosing. Every row is one line (13px, cobalt header, rules
 * between rows only): codes, numbers, dates, statuses and actions keep their natural width, text gives way
 * and is cut with «…» (the whole text on hover), and when even that does not fit the rightmost columns
 * move behind «Cột» instead of the table scrolling sideways (02/12/2026: the Khối found wrapped, cut-off
 * finance lists «tiring to look at»).
 */
export type ColumnKind = 'text' | 'code' | 'money' | 'number' | 'date' | 'datetime' | 'status' | 'actions';

export interface Column<T> {
  id: string;
  header: string;
  kind?: ColumnKind;
  /** Raw value: formatted by kind and used as the hover title when a cell is cut short. */
  value?: (row: T) => string | number | Date | null | undefined;
  /** Custom content (a badge, a link, buttons). Takes precedence over value. */
  cell?: (row: T) => ReactNode;
  /** The header becomes a sort button; the server does the sorting. */
  sortable?: boolean;
  footer?: ReactNode;
  /** A field many rows leave blank (email, tax code, note): the column is left out while no loaded row has a value. Judged on value, else on what cell returns. */
  optional?: boolean;
  /**
   * A list loaded whole gets a filter button for this column, its options the values the rows hold. On by default for a
   * status column; false turns it off. A paged list filters on the server through `filters` instead.
   */
  filter?: boolean;
  /** Rarely needed: starts behind «Cột», where the reader can show it. */
  hidden?: boolean;
  /** Long text read in place, such as two clauses compared side by side: wraps instead of being cut to one line. */
  wrap?: boolean;
  /** Upper header shared by neighbouring columns («Hợp đồng», «Thông tin bên mua nhà»), as the Khối's sales lists group them. */
  group?: string;
  /**
   * On a date column: the day the record stops being valid (an authorisation, a contract, a credit limit). The list
   * gets a «Còn hiệu lực / Hết hiệu lực» choice and rows past the date a muted «Hết hiệu lực» mark. No date means valid.
   */
  expires?: boolean;
}

const KIND: Record<ColumnKind, { className: string; justify: string }> = {
  text: { className: 'text-left', justify: 'justify-start' },
  code: { className: 'text-left tabular-nums', justify: 'justify-start' },
  money: { className: 'text-right tabular-nums', justify: 'justify-end' },
  number: { className: 'text-right tabular-nums', justify: 'justify-end' },
  date: { className: 'text-left tabular-nums', justify: 'justify-start' },
  datetime: { className: 'text-left tabular-nums', justify: 'justify-start' },
  status: { className: 'text-left', justify: 'justify-start' },
  actions: { className: 'text-right', justify: 'justify-end' },
};

function formatValue(kind: ColumnKind, v: unknown): string {
  if (v === null || v === undefined || v === '') return EMPTY;
  if (kind === 'money') return formatMoney(v as number);
  if (kind === 'date') return formatDate(v as Date);
  // A moment in a list reads faster as «2 giờ trước»; the exact time is the cell's hover title.
  if (kind === 'datetime') return formatAgo(v as Date);
  // A caller that pre-formats ("12 KB") would otherwise get NaN.
  if (kind === 'number') return typeof v === 'number' ? new Intl.NumberFormat('vi-VN').format(v) : String(v);
  return String(v);
}

export interface TableFilter {
  id: string;
  label: string;
  options: Option[];
  value: string[];
  onChange: (value: string[]) => void;
}

export interface Sort {
  id: string;
  dir: 'asc' | 'desc';
}

export interface Paging {
  /** 0-based. */
  page: number;
  pageSize: number;
  total: number;
  onPageChange: (page: number) => void;
  onPageSizeChange?: (size: number) => void;
  /** Every row of the current search, filters and sort (useList's `all`), so «Xuất Excel» takes them all, not one page. */
  all?: () => Promise<unknown[]>;
}

export interface DataTableProps<T> {
  columns: Column<T>[];
  rows: T[] | undefined;
  rowKey: (row: T) => string;
  loading?: boolean;
  emptyText?: string;
  /** The first thing to do on an empty list (a button or links), shown under the empty text. */
  emptyAction?: ReactNode;
  onRowClick?: (row: T) => void;
  /** Debounced: onChange fires 300ms after typing stops. */
  search?: { value: string; onChange: (value: string) => void; placeholder?: string };
  filters?: TableFilter[];
  /** Right side of the toolbar, e.g. an export button. */
  actions?: ReactNode;
  sort?: Sort | null;
  onSortChange?: (sort: Sort | null) => void;
  /**
   * Server-side paging, or 'local' to page rows already loaded (a register that grows slowly, loaded whole with the
   * counts and rights around it). Leave out for a short list that fits one screen.
   */
  paging?: Paging | 'local';
  /** Tick boxes for acting on several rows; the caller keeps the set and shows the bulk buttons. */
  selection?: { selected: Set<string>; onChange: (selected: Set<string>) => void };
  /** File name of «Xuất Excel»; the page title when left out. */
  exportName?: string;
  /** Hides «Xuất Excel», for a screen with its own export; say why in a `// no export:` comment. */
  noExport?: boolean;
  /**
   * Every column on screen with a sideways scroll, none moved behind «Cột». The Khối's own sales app lays its registers
   * out this way and its people read them so (04/12/2026); other lists keep the fitted layout.
   */
  wide?: boolean;
}

/** Narrowest a text column is cut to before columns start moving behind «Cột». */
const TEXT_FLOOR = 96;
/** The row's main text (the first text column) is not cut below this. */
const MAIN_FLOOR = 180;
/** Widest a text column grows while other text still needs room. */
const TEXT_CAP = 360;
/** px-3 on both sides of a cell. */
const CELL_PAD = 24;
const TICK_COL = 36;
/** A code this narrow names the row (DXC-2611-0101, CT) and stays; a wider «code» column holds names and may go. */
const SHORT_CODE = 140;
/** A row button without its words (RowAction size-8 plus its gap). */
const ICON_BUTTON = 34;
/** What a wrapping column asks for: a readable measure of prose. */
const WRAP_WIDTH = 480;

export const PAGE_SIZES = [10, 20, 50, 100];

const LOCAL_SEARCH_FROM = 6;
/** A filter this long gets a box to type a name or code into. */
const FILTER_SEARCH_FROM = 8;

/** The words a cell shows, read off the elements it returns without rendering them (a Badge's label). */
function nodeText(node: ReactNode): string {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(nodeText).join('');
  if (isValidElement(node)) return nodeText((node.props as { children?: ReactNode }).children);
  return '';
}

/** A cell offering something to type or pick is work to do, not a blank to tuck away behind «Cột». */
function hasControl(node: ReactNode): boolean {
  if (Array.isArray(node)) return node.some(hasControl);
  if (!isValidElement(node)) return false;
  const props = node.props as { onChange?: unknown; onClick?: unknown; children?: ReactNode };
  return !!props.onChange || !!props.onClick || hasControl(props.children);
}

/** What a filter on this column matches a row by. */
function filterLabel<T>(c: Column<T>, row: T): string {
  const v = c.value?.(row);
  if (v instanceof Date) return formatDate(v);
  if (v !== null && v !== undefined && v !== '') return String(v);
  return c.cell ? nodeText(c.cell(row)).trim() : '';
}

/** What a loaded row says, for the list's own search: every column's value and the row's plain fields. */
function rowText<T>(row: T, columns: Column<T>[]): string {
  const parts: unknown[] = columns.map((c) => c.value?.(row));
  for (const v of Object.values(row as object)) if (typeof v === 'string' || typeof v === 'number') parts.push(v);
    else if (v && typeof v === 'object' && !Array.isArray(v)) for (const w of Object.values(v)) if (typeof w === 'string') parts.push(w);
  return parts.filter((p) => p !== null && p !== undefined).join(' ');
}

export function DataTable<T>(props: DataTableProps<T>) {
  const { rowKey, loading, onRowClick, actions, sort, onSortChange, selection } = props;
  const floating = !!actions && !!selection && selection.selected.size > 0;
  const [localPage, setLocalPage] = useState(0);
  const emptyDefault = props.emptyText ?? 'Chưa có dữ liệu';
  const [localSize, setLocalSize] = useState(20);
  const [seenTotal, setSeenTotal] = useState(props.rows?.length);
  const [localQ, setLocalQ] = useState('');
  const [picks, setPicks] = useState<Record<string, string[]>>({});
  const local = props.paging === 'local';
  // A list loaded whole gets a search box of its own once it is long enough to hunt through; a paged list searches on
  // the server through `search`. Nobody has to remember to add one (26/11/2026: 126 lists had none).
  const ownSearch = !props.search && (props.paging === undefined || local) && ((props.rows?.length ?? 0) > LOCAL_SEARCH_FROM || !!localQ);
  // Same rule for the columns' own filters: only where every row is on hand, and only when there is a choice to make.
  const anyPick = Object.values(picks).some((v) => v.length);
  const ownFilters: TableFilter[] = (props.paging === undefined || local) && ((props.rows?.length ?? 0) > LOCAL_SEARCH_FROM || anyPick)
    ? props.columns.flatMap((c) => {
      const auto = c.filter === undefined;
      if (!(c.filter ?? c.kind === 'status') || props.filters?.some((f) => f.label === c.header)) return [];
      // A value picked under another tab stays listed, so it can be seen and taken off.
      const seen = [...new Set([...(props.rows ?? []).map((r) => filterLabel(c, r)), ...(picks[c.id] ?? [])].filter(Boolean))].sort((a, b) => a.localeCompare(b, 'vi'));
      // A status column left to the default only gets a filter when it holds a few fixed words, not counts or dates.
      if (seen.length < 2 || seen.length > (auto ? 8 : 40) || (auto && seen.some((v) => /\d/.test(v)))) return [];
      return [{ id: `col:${c.id}`, label: c.header, options: seen.map((v) => ({ value: v, label: v })), value: picks[c.id] ?? [], onChange: (v: string[]) => { setPicks((p) => ({ ...p, [c.id]: v })); setLocalPage(0); } }];
    })
    : [];
  const ends = props.columns.find((c) => c.expires);
  const [validity, setValidity] = useState<'all' | 'valid' | 'expired'>('all');
  const lapsed = (r: T) => !!ends && isExpired(ends.value?.(r));
  const valid = ends && validity !== 'all' ? props.rows?.filter((r) => lapsed(r) === (validity === 'expired')) : props.rows;
  const picked = props.columns.filter((c) => picks[c.id]?.length);
  const narrowed = picked.length ? valid?.filter((r) => picked.every((c) => picks[c.id]!.includes(filterLabel(c, r)))) : valid;
  const term = fold(localQ);
  const source = ownSearch && term ? narrowed?.filter((r) => fold(rowText(r, props.columns)).includes(term)) : narrowed;
  const total = source?.length ?? 0;
  const search = props.search ?? (ownSearch ? { value: localQ, onChange: (v: string) => { setLocalQ(v); setLocalPage(0); } } : undefined);
  const filters = [...(props.filters ?? []), ...ownFilters];
  const emptyText = (ownSearch && term) || picked.length ? 'Không có dòng khớp' : emptyDefault;
  // Another filter or tab changes how many rows there are: start again from the first page.
  if (local && total !== seenTotal) {
    setSeenTotal(total);
    setLocalPage(0);
  }
  const rows = local ? source?.slice(localPage * localSize, (localPage + 1) * localSize) : source;
  // Shown from the smallest page size up, so a reader who picked 50 can still pick 20 again.
  const paging = props.paging !== 'local' ? props.paging : total > PAGE_SIZES[0]! ? { page: localPage, pageSize: localSize, total, onPageChange: setLocalPage, onPageSizeChange: (s: number) => { setLocalSize(s); setLocalPage(0); } } : undefined;
  const blank = (v: unknown) => v === null || v === undefined || v === '' || v === false || v === EMPTY;
  const present = props.columns.filter((c) => !c.optional || !props.rows?.length || props.rows.some((r) => !blank(c.value ? c.value(r) : c.cell?.(r))));
  const colsKey = props.columns.map((c) => c.id).join(',');
  const [chosen, setChosen] = useState<Record<string, boolean>>({});
  // Each list remembers, per browser, the columns its reader showed or hid.
  useEffect(() => {
    try { setChosen(JSON.parse(localStorage.getItem(`cols:${location.pathname}:${colsKey}`) ?? '{}')); } catch { setChosen({}); }
  }, [colsKey]);
  function choose(id: string, on: boolean) {
    const next = { ...chosen, [id]: on };
    setChosen(next);
    localStorage.setItem(`cols:${location.pathname}:${colsKey}`, JSON.stringify(next));
  }
  // A column every loaded row leaves «—» starts behind «Cột», like a `hidden` one; the reader can still show it.
  const empty = (c: Column<T>) => !!props.rows?.length && kindOf(c) !== 'actions' && !!c.header && props.rows.every((r) => { const cell = c.cell?.(r); return !hasControl(cell) && blank(c.value ? c.value(r) : nodeText(cell).trim()); });
  const wanted = present.filter((c) => chosen[c.id] ?? !(c.hidden || (!props.wide && empty(c))));
  const [fit, setFit] = useState<{ widths: Record<string, number>; hidden: string[]; fits?: boolean; compact?: boolean }>({ widths: {}, hidden: [] });
  const columns = wanted.filter((c) => !fit.hidden.includes(c.id));
  const kinds = columns.map((c) => c.kind ?? 'text');
  const box = useRef<HTMLDivElement>(null);
  const [boxWidth, setBoxWidth] = useState(0);
  const [, setFontsReady] = useState(false);
  // Natural widths outlive the render, so a column hidden for want of room can come back when the window widens.
  const seen = useRef(new Map<string, { natural: number; header: number; compact?: number }>());
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setBoxWidth(el.clientWidth));
    ro.observe(el);
    // Text measured in the fallback font comes out narrower; measure again once the web font is in.
    void document.fonts?.ready.then(() => setFontsReady(true));
    return () => ro.disconnect();
  }, []);
  const pageKeys = rows?.map(rowKey) ?? [];
  const allPicked = pageKeys.length > 0 && pageKeys.every((k) => selection?.selected.has(k));
  function pick(keys: string[], on: boolean) {
    if (!selection) return;
    const next = new Set(selection.selected);
    for (const k of keys) on ? next.add(k) : next.delete(k);
    selection.onChange(next);
  }
  const hasFooter = columns.some((c) => c.footer !== undefined);
  const showSkeleton = loading && !rows?.length;
  const isEmpty = !showSkeleton && !rows?.length;
  const filtered = !!search?.value || !!filters?.some((f) => f.value.length) || validity !== 'all';
  const [exporting, setExporting] = useState(false);
  const exportable = !props.noExport && !!props.rows?.length;
  // What the reader sees after search and filters, every page of it: a paged list asks the server for the whole result.
  async function exportRows() {
    setExporting(true);
    try {
      const all = typeof props.paging === 'object' ? ((await props.paging.all?.()) as T[] | undefined) ?? props.rows ?? [] : source ?? [];
      const cols = props.columns.filter((c) => c.header && kindOf(c) !== 'actions');
      const name = props.exportName ?? document.querySelector('main h1')?.textContent?.trim() ?? 'Danh sách';
      await downloadXlsx(name || 'Danh sách', cols.map((c) => c.header), all.map((r) => cols.map((c) => exportCell(c, r))));
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setExporting(false);
    }
  }

  // Measured before paint, so the reader never sees the table wrap or scroll first.
  useLayoutEffect(() => {
    const table = box.current?.querySelector('table');
    // An empty list still fits its headers; skeleton rows would only measure as empty.
    if (!table || !boxWidth || showSkeleton) return;
    if (props.wide) {
      if (fit.hidden.length || Object.keys(fit.widths).length || fit.compact) setFit({ widths: {}, hidden: [] });
      return;
    }
    const range = document.createRange();
    columns.forEach((c, i) => {
      const text = kinds[i] === 'text';
      // Fractional widths: offsetWidth rounds down, and a few lost pixels per column added up to a sideways scroll.
      const header = table.querySelector<HTMLElement>(`thead [data-col="${i}"]`)?.getBoundingClientRect().width ?? 0;
      let natural = 0;
      let compact = 0;
      for (const el of table.querySelectorAll<HTMLElement>(`tbody [data-col="${i}"], tfoot [data-col="${i}"]`)) {
        // A cut text's own boxes still span its full length, so the range reads what it would need.
        if (text) range.selectNodeContents(el);
        natural = Math.max(natural, text ? range.getBoundingClientRect().width : el.getBoundingClientRect().width);
        // Only a RowAction loses its words; any other button keeps its width.
        if (kinds[i] === 'actions') compact = Math.max(compact, [...el.querySelectorAll('button')].reduce((w, b) => w + (b.querySelector('[data-row-label]') ? ICON_BUTTON : b.offsetWidth + 2), 0));
      }
      // Measured with the words shown, so the words-on width stays known while they are hidden.
      const before = seen.current.get(c.id);
      const wide = kinds[i] === 'actions' && fit.compact && before ? before.natural : Math.ceil(natural);
      seen.current.set(c.id, { natural: c.wrap ? WRAP_WIDTH : wide, header: Math.ceil(header), compact });
    });
    const kind = (c: Column<T>) => c.kind ?? 'text';
    const main = [wanted.find((c) => kind(c) === 'text'), wanted.find((c) => kind(c) === 'code'), wanted.find((c) => kind(c) === 'status')];
    const lay = (iconsOnly: boolean) => fitColumns(
      wanted.flatMap((c) => {
        const m = seen.current.get(c.id);
        if (!m) return [];
        const natural = iconsOnly && kind(c) === 'actions' && m.compact ? m.compact : m.natural;
        return [{ id: c.id, text: kind(c) === 'text', natural, header: m.header, floor: c === main[0] ? MAIN_FLOOR : undefined, keep: chosen[c.id] === true || main.includes(c) || (kind(c) === 'code' && m.natural <= SHORT_CODE) || c.footer !== undefined || kind(c) === 'actions' }];
      }),
      boxWidth - (selection ? TICK_COL : 0), CELL_PAD, TEXT_FLOOR, TEXT_CAP,
    );
    // Row buttons drop their words (still on hover) before a column of data is hidden for them.
    const words = lay(false);
    const icons = words.hidden.length || !words.fits ? lay(true) : words;
    const next = icons.hidden.length < words.hidden.length || (!words.fits && icons !== words) ? { ...icons, compact: true } : words;
    if (JSON.stringify(next) !== JSON.stringify(fit)) setFit(next);
  });
  const offered = present.filter((c) => c.header && kindOf(c) !== 'actions');
  const tucked = offered.filter((c) => !columns.includes(c)).length;
  // Only where something is out of sight, or the reader already chose, so short lists keep a bare toolbar.
  const picker = tucked > 0 || Object.keys(chosen).length > 0;

  // asc → desc → off, the order every spreadsheet uses.
  function toggleSort(id: string) {
    if (!onSortChange) return;
    if (sort?.id !== id) onSortChange({ id, dir: 'asc' });
    else if (sort.dir === 'asc') onSortChange({ id, dir: 'desc' });
    else onSortChange(null);
  }

  function clearAll() {
    setValidity('all');
    search?.onChange('');
    filters?.forEach((f) => f.value.length && f.onChange([]));
  }

  return (
    <div data-table="" className="flex min-w-0 flex-col gap-3">
      {(search || filters?.length || actions || picker || ends || exportable) && (
        <div data-table-toolbar="" className="flex flex-wrap items-center gap-2 print:hidden">
          {search && <SearchBox {...search} />}
          {filters?.map((f) => <FilterButton key={f.id} filter={f} />)}
          {ends && (
            <Select
              className="h-8 w-36 text-sm"
              value={validity}
              options={[{ value: 'all', label: 'Tất cả' }, { value: 'valid', label: 'Còn hiệu lực' }, { value: 'expired', label: 'Hết hiệu lực' }]}
              onChange={(v) => { setValidity(v as typeof validity); setLocalPage(0); }}
            />
          )}
          {filtered && (
            <Button variant="ghost" size="sm" onClick={clearAll}>
              <X />
              Xoá lọc
            </Button>
          )}
          <div className="ml-auto flex items-center gap-2">
            {!floating && actions}
            {exportable && (
              <Button size="sm" loading={exporting} onClick={exportRows}>
                <Download />
                Xuất Excel
              </Button>
            )}
            {picker && <ColumnPicker columns={offered} shown={(c) => columns.includes(c)} tucked={tucked} onChange={choose} />}
          </div>
        </div>
      )}

      {/* Reloading keeps the old rows, dimmed, so the page holds its height instead of jumping. */}
      <div data-table-box="" aria-busy={!!loading} className={cn('overflow-hidden rounded-lg border border-border bg-card shadow-card transition-opacity print:overflow-visible print:shadow-none', loading && !showSkeleton && 'opacity-60')}>
        <CardList {...props} columns={columns} rows={rows} kinds={kinds} showSkeleton={showSkeleton} picked={(k) => selection?.selected.has(k) ?? false} pick={pick} />
        <div ref={box} className="hidden overflow-x-auto sm:block print:block print:overflow-visible">
          <table className={cn(props.wide ? 'w-max min-w-full' : 'w-full', 'border-collapse text-sm [&_td_.text-faint]:text-muted [&_td_.text-muted]:text-text-2', fit.compact && '[&_[data-row-label]]:hidden')}>
            <thead>
              {columns.some((c) => c.group) && (
                <tr className="bg-table-head text-table-head-foreground">
                  {selection && <th className="w-9" />}
                  {spans(columns).map((g, i) => (
                    <th key={i} colSpan={g.span} scope="colgroup" className={cn('h-8 whitespace-nowrap px-3 text-center text-xs font-bold', g.label && 'border-b border-x border-border')}>{g.label}</th>
                  ))}
                </tr>
              )}
              <tr className="bg-table-head text-table-head-foreground">
                {selection && (
                  <th className="h-10 w-9 px-2">
                    <button type="button" role="checkbox" aria-checked={allPicked} aria-label="Chọn cả trang" disabled={!pageKeys.length} onClick={() => pick(pageKeys, !allPicked)}>
                      <CheckMark checked={allPicked} />
                    </button>
                  </th>
                )}
                {columns.map((c, i) => {
                  const active = sort?.id === c.id ? sort.dir : undefined;
                  return (
                    <th
                      key={c.id}
                      scope="col"
                      aria-sort={active === 'asc' ? 'ascending' : active === 'desc' ? 'descending' : undefined}
                      className={cn('h-10 whitespace-nowrap border-b border-border px-3 py-1.5 text-xs font-bold uppercase tracking-wide', KIND[kinds[i]].className)}
                    >
                      {c.sortable && onSortChange ? (
                        <button
                          type="button"
                          data-col={i}
                          onClick={() => toggleSort(c.id)}
                          className={cn('-mx-1 inline-flex items-center gap-1 rounded-sm px-1 py-1 uppercase hover:bg-table-head-foreground/10', active && 'underline underline-offset-4')}
                        >
                          <span>{c.header}</span>
                          {active === 'asc' ? <ArrowUp className="size-3.5 shrink-0" /> : active === 'desc' ? <ArrowDown className="size-3.5 shrink-0" /> : <ArrowUpDown className="size-3.5 shrink-0 opacity-50" />}
                        </button>
                      ) : (
                        <span data-col={i} className="inline-block">{c.header}</span>
                      )}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {showSkeleton &&
                Array.from({ length: Math.min(paging?.pageSize ?? 6, 8) }, (_, r) => (
                  <tr key={r} className="h-10 border-b border-border last:border-0">
                    {selection && <td />}
                    {columns.map((c, i) => (
                      <td key={c.id} className="px-3">
                        <Skeleton className={cn('h-3', kinds[i] === 'money' || kinds[i] === 'number' ? 'ml-auto w-2/3' : 'w-3/4')} />
                      </td>
                    ))}
                  </tr>
                ))}
              {!showSkeleton &&
                rows?.map((row) => {
                  const key = rowKey(row);
                  const picked = selection?.selected.has(key) ?? false;
                  return (
                  <tr
                    key={key}
                    onClick={onRowClick ? () => onRowClick(row) : undefined}
                    className={cn('h-10 border-b border-border/60 transition-colors last:border-0 even:bg-surface/70 hover:bg-primary-soft', onRowClick && 'cursor-pointer', picked && 'bg-primary-soft/50 hover:bg-primary-soft/70')}
                  >
                    {selection && (
                      <td className={'px-2'} onClick={(e) => e.stopPropagation()}>
                        <button type="button" role="checkbox" aria-checked={picked} aria-label="Chọn dòng" onClick={() => pick([key], !picked)}>
                          <CheckMark checked={picked} />
                        </button>
                      </td>
                    )}
                    {columns.map((c, i) => {
                      const raw = c.value?.(row);
                      const text = c.value ? formatValue(kinds[i], raw) : undefined;
                      const shown = c.cell ? c.cell(row) : text ?? EMPTY;
                      const content = c.expires && lapsed(row) ? <span className="inline-flex items-center gap-1.5">{shown}<Badge tone="neutral">Hết hiệu lực</Badge></span> : shown;
                      const title = kinds[i] === 'datetime' && raw ? formatDateTime(raw as Date) : text ?? (kinds[i] === 'text' ? nodeText(content).trim() : undefined);
                      return (
                        // A row action must not also open the row, as the phone layout already ensures.
                        <td key={c.id} onClick={kinds[i] === 'actions' ? (e) => e.stopPropagation() : undefined} className={cn('whitespace-nowrap px-3 py-1.5 text-foreground', KIND[kinds[i]].className)} title={title && title !== EMPTY ? title : undefined}>
                          <Fitted kind={kinds[i]} col={i} width={fit.widths[c.id]} wrap={c.wrap}>{content}</Fitted>
                        </td>
                      );
                    })}
                  </tr>
                  );
                })}
            </tbody>
            {hasFooter && !isEmpty && (
              <tfoot>
                <tr className="h-10 border-t border-border-strong bg-surface font-semibold">
                  {selection && <td />}
                  {columns.map((c, i) => (
                    <td key={c.id} className={cn('whitespace-nowrap px-3 text-navy', KIND[kinds[i]].className)}>
                      {c.footer !== undefined && <Fitted kind={kinds[i]} col={i} width={fit.widths[c.id]}>{c.footer}</Fitted>}
                    </td>
                  ))}
                </tr>
              </tfoot>
            )}
          </table>
        </div>
        {/* Outside the scroll area so it stays centred on a narrow screen. */}
        {isEmpty && (
          <div className="flex flex-col items-center gap-2 px-3 py-12 text-center text-muted">
            <div className="grid size-11 place-items-center rounded-full bg-surface-2">
              <Inbox className="size-5 text-faint" />
            </div>
            {filtered ? 'Không có kết quả phù hợp với bộ lọc' : emptyText}
            {/* A default filter («Đang dùng») is not the user's doing; only a typed search hides the first step. */}
            {!search?.value && !(ownSearch && term) && props.emptyAction && <div className="mt-1 flex flex-wrap justify-center gap-2">{props.emptyAction}</div>}
          </div>
        )}
        {paging && (paging.total > 0 || paging.page > 0) && <Pager {...paging} loading={loading} />}
      </div>
      {floating && (
        // Ticked rows can sit far down a long list: the buttons for them follow the screen instead of staying on top.
        <div className="sticky bottom-3 z-20 mx-auto flex max-w-full flex-wrap items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 shadow-lg print:hidden">
          <span className="text-sm font-medium">Đã chọn {selection!.selected.size} dòng</span>
          {actions}
          <Button variant="ghost" size="sm" onClick={() => selection!.onChange(new Set())}><X />Bỏ chọn</Button>
        </div>
      )}
    </div>
  );
}

const kindOf = <T,>(c: Column<T>) => c.kind ?? 'text';

/** A cell for the spreadsheet: amounts as numbers (also when the screen formatted them «1.250.000»), dates as days. */
function exportCell<T>(c: Column<T>, row: T): string | number | null {
  const v = c.value ? c.value(row) : c.cell ? nodeText(c.cell(row)).trim() : null;
  if (v === null || v === undefined || v === '' || v === EMPTY) return null;
  const kind = kindOf(c);
  if (typeof v === 'object') return kind === 'datetime' ? formatDateTime(v) : formatDate(v);
  if (typeof v === 'number') return v;
  if (kind === 'date' && /^\d{4}-\d{2}-\d{2}/.test(v)) return formatDate(v);
  if (kind === 'datetime') return formatDateTime(v);
  if (kind === 'money' || kind === 'number') {
    if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(v) || /^-?\d+,\d+$/.test(v)) return Number(v.replace(/\./g, '').replace(',', '.'));
    if (/^-?\d+(\.\d+)?$/.test(v)) return Number(v);
  }
  return v;
}

/**
 * A cell's content at the width the fit gave it: text one line cut with «…», each stacked sub-line too, at any depth (a
 * screen's own <div> or flex column inside the cell was cut mid-word with no «…»); anything else at its own width.
 * `data-col` is what the fit measures.
 */
/** Neighbouring columns of one `group` share an upper header cell; ungrouped ones get a blank one. */
function spans<T>(columns: Column<T>[]) {
  const out: { label: string; span: number }[] = [];
  for (const c of columns) {
    const label = c.group ?? '';
    const last = out[out.length - 1];
    if (last && last.label === label && label) last.span++;
    else out.push({ label, span: 1 });
  }
  return out;
}

function Fitted({ kind, col, width, wrap, children }: { kind: ColumnKind; col: number; width?: number; wrap?: boolean; children: ReactNode }) {
  if (kind === 'text' && wrap) return <div data-col={col} className="whitespace-normal break-words" style={{ width: width ?? WRAP_WIDTH }}>{children}</div>;
  if (kind === 'text') return <div data-col={col} className="truncate [&_*]:truncate" style={width ? { width } : { maxWidth: TEXT_CAP }}>{children}</div>;
  return <div data-col={col} className={cn('w-max', (kind === 'money' || kind === 'number' || kind === 'actions') && 'ml-auto')}>{children}</div>;
}

function ColumnPicker<T>({ columns, shown, tucked, onChange }: { columns: Column<T>[]; shown: (c: Column<T>) => boolean; tucked: number; onChange: (id: string, on: boolean) => void }) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button size="sm" aria-label="Chọn cột hiển thị">
          <Columns3 />
          Cột
          {tucked > 0 && <span className="rounded-sm bg-surface-2 px-1.5 text-xs tabular-nums text-muted">{tucked} ẩn</span>}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-60">
        <div className="max-h-80 overflow-y-auto">
          {columns.map((c) => {
            const on = shown(c);
            return (
              <button key={c.id} type="button" onClick={() => onChange(c.id, !on)} className="flex h-8 w-full items-center gap-2 rounded-sm px-2 text-left text-base hover:bg-surface-2">
                <CheckMark checked={on} />
                <span className="truncate">{c.header}</span>
              </button>
            );
          })}
        </div>
      </PopoverContent>
    </Popover>
  );
}

/**
 * Below sm each row becomes a card, as Procore and Fieldwire do on a phone: a wide table there hides
 * its right-hand columns, and those are usually the status the user came for.
 */
function CardList<T>({ columns, rows, rowKey, onRowClick, selection, kinds, showSkeleton, picked, pick }: DataTableProps<T> & {
  kinds: ColumnKind[]; showSkeleton?: boolean; picked: (key: string) => boolean; pick: (keys: string[], on: boolean) => void;
}) {
  const at = (kind: ColumnKind) => columns.flatMap((c, i) => (kinds[i] === kind ? [i] : []));
  const titleAt = kinds.findIndex((k) => k === 'text');
  const codes = titleAt < 0 ? [] : at('code').filter((i) => i < titleAt);
  const badges = at('status');
  const actions = at('actions');
  const rest = columns.flatMap((_, i) => (i === titleAt || codes.includes(i) || badges.includes(i) || actions.includes(i) ? [] : [i]));
  const show = (row: T, i: number) => {
    const c = columns[i]!;
    return c.cell ? c.cell(row) : c.value ? formatValue(kinds[i]!, c.value(row)) : EMPTY;
  };
  if (showSkeleton) {
    return <div className="flex flex-col gap-3 p-3 sm:hidden print:hidden">{[0, 1, 2].map((r) => <Skeleton key={r} className="h-16" />)}</div>;
  }
  return (
    <ul className="divide-y divide-border sm:hidden print:hidden">
      {rows?.map((row) => {
        const key = rowKey(row);
        return (
          <li key={key} onClick={onRowClick ? () => onRowClick(row) : undefined} className={cn('flex flex-col gap-2 px-3 py-3', onRowClick && 'cursor-pointer active:bg-primary-soft', picked(key) && 'bg-primary-soft/50')}>
            <div className="flex items-start gap-2">
              {selection && (
                <button type="button" role="checkbox" aria-checked={picked(key)} aria-label="Chọn dòng" className="mt-0.5" onClick={(e) => { e.stopPropagation(); pick([key], !picked(key)); }}>
                  <CheckMark checked={picked(key)} />
                </button>
              )}
              <div className="min-w-0 flex-1 text-base font-medium text-navy">
                {codes.map((i) => <span key={i} className="mr-1.5 text-sm tabular-nums text-faint">{show(row, i)}</span>)}
                {titleAt >= 0 ? show(row, titleAt) : null}
              </div>
              {badges.length > 0 && <div className="flex shrink-0 flex-wrap justify-end gap-1">{badges.map((i) => <span key={i}>{show(row, i)}</span>)}</div>}
            </div>
            {rest.length > 0 && (
              <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
                {rest.map((i) => (
                  <div key={i} className="contents">
                    <dt className="text-muted">{columns[i]!.header}</dt>
                    <dd className={cn('min-w-0 break-words text-foreground', kinds[i] !== 'text' && 'tabular-nums')}>{show(row, i)}</dd>
                  </div>
                ))}
              </dl>
            )}
            {actions.length > 0 && <div className="flex justify-end" onClick={(e) => e.stopPropagation()}>{actions.map((i) => <span key={i}>{show(row, i)}</span>)}</div>}
          </li>
        );
      })}
      {!!rows?.length && columns.some((c) => c.footer !== undefined) && (
        <li className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 bg-surface px-3 py-3 text-sm font-semibold text-navy">
          {columns.map((c) => c.footer !== undefined && (
            <div key={c.id} className="contents"><span className="text-muted">{c.header}</span><span className="tabular-nums">{c.footer}</span></div>
          ))}
        </li>
      )}
    </ul>
  );
}

function SearchBox({ value, onChange, placeholder = 'Tìm kiếm…' }: NonNullable<DataTableProps<unknown>['search']>) {
  const [text, setText] = useState(value);
  const latest = useRef(onChange);
  latest.current = onChange;

  useEffect(() => setText(value), [value]);
  useEffect(() => {
    if (text === value) return;
    const t = setTimeout(() => latest.current(text), 300);
    return () => clearTimeout(t);
  }, [text, value]);

  return (
    <div className="relative w-full sm:w-80">
      <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-faint" />
      <input
        type="search"
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={placeholder}
        className="h-9 w-full rounded-md border border-border-strong bg-card pl-9 pr-3 text-base placeholder:text-faint focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/20"
      />
    </div>
  );
}

function FilterButton({ filter }: { filter: TableFilter }) {
  const { label, options, value, onChange } = filter;
  const [query, setQuery] = useState('');
  const picked = options.filter((o) => value.includes(o.value));
  const shown = query.trim() ? options.filter((o) => optionMatches(o, query)) : options;
  const toggle = (v: string) => onChange(value.includes(v) ? value.filter((x) => x !== v) : [...value, v]);

  return (
    <Popover onOpenChange={(open) => !open && setQuery('')}>
      <PopoverTrigger asChild>
        <Button size="sm" className={cn('border-dashed', picked.length && 'border-solid border-primary/40 bg-primary-soft text-primary hover:bg-primary-soft')}>
          <ListFilter />
          {label}
          {picked.length > 0 && (
            <span className="rounded-sm bg-card px-1.5 text-xs tabular-nums text-primary">{picked.length === 1 ? picked[0].label : picked.length}</span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-64">
        {options.length >= FILTER_SEARCH_FROM && (
          <div className="mb-1 flex items-center gap-2 border-b border-border px-2">
            <Search className="size-4 text-muted" />
            <input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Tìm…" className="h-8 w-full bg-transparent text-base outline-none placeholder:text-faint" />
          </div>
        )}
        <div className="max-h-72 overflow-y-auto">
          {shown.length === 0 && <p className="px-2 py-4 text-center text-sm text-muted">Không tìm thấy</p>}
          {shown.map((o) => {
            const on = value.includes(o.value);
            return (
              <button key={o.value} type="button" onClick={() => toggle(o.value)} className="flex h-8 w-full items-center gap-2 rounded-sm px-2 text-left text-base hover:bg-surface-2">
                <CheckMark checked={on} />
                <OptionText option={o} className="truncate" />
              </button>
            );
          })}
        </div>
        {value.length > 0 && (
          <button type="button" onClick={() => onChange([])} className="mt-1 h-8 w-full rounded-sm border-t border-border text-sm text-muted hover:bg-surface-2">
            Bỏ chọn
          </button>
        )}
      </PopoverContent>
    </Popover>
  );
}

function Pager({ page, pageSize, total, onPageChange, onPageSizeChange, loading }: Paging & { loading?: boolean }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const from = total === 0 ? 0 : page * pageSize + 1;
  const to = Math.min(total, (page + 1) * pageSize);
  const n = new Intl.NumberFormat('vi-VN');

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-3 py-2.5 text-sm text-muted print:hidden">
      <div className="flex items-center gap-3">
        <span className="tabular-nums">
          {n.format(from)}–{n.format(to)} trong {n.format(total)}
        </span>
        {onPageSizeChange && (
          <div className="flex items-center gap-2">
            <span className="hidden sm:inline">Hiển thị</span>
            <Select
              className="h-8 w-20 text-sm"
              value={String(pageSize)}
              options={PAGE_SIZES.map((s) => ({ value: String(s), label: String(s) }))}
              onChange={(v) => onPageSizeChange(Number(v))}
            />
          </div>
        )}
      </div>
      <nav className="flex items-center gap-1" aria-label="Phân trang">
        <Button size="icon" variant="ghost" className="size-8" aria-label="Trang trước" disabled={loading || page === 0} onClick={() => onPageChange(page - 1)}>
          <ChevronLeft />
        </Button>
        {pageItems(page, pages).map((p, i) =>
          p === 'gap' ? (
            <span key={`gap-${i}`} className="w-8 text-center">…</span>
          ) : (
            <button
              key={p}
              type="button"
              disabled={loading}
              aria-current={p === page ? 'page' : undefined}
              onClick={() => onPageChange(p)}
              className={cn('h-8 min-w-8 rounded-md px-2 tabular-nums hover:bg-surface-2 hover:text-navy', p === page && 'bg-primary font-semibold text-primary-foreground hover:bg-primary hover:text-primary-foreground')}
            >
              {p + 1}
            </button>
          ),
        )}
        <Button size="icon" variant="ghost" className="size-8" aria-label="Trang sau" disabled={loading || page + 1 >= pages} onClick={() => onPageChange(page + 1)}>
          <ChevronRight />
        </Button>
      </nav>
    </div>
  );
}
