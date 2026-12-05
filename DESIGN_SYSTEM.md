# Design system — Cat Tuong apps

Every `<app>-web` in this repository is built from `@home/ui` (shadcn/ui on Tailwind v4) and
nothing else. Brand colours are Cat Tuong's, taken from HTQT, so old and new apps read as one
system while apps move over.

See it live: sign in to any app and open `/design`.

## 0. Hard rules

`npm run check:design` (also the first step of `npm test`) enforces rules 1 and 2.

1. **No colour values outside `packages/ui/src/theme.css`.** No hex, `rgb()`, `oklch()` or
   `text-[#…]` in a screen. Use the token names in section 1. Missing a token? Add it to
   `theme.css` and this file in the same commit.
2. **Every table is a `DataTable`.** A hand-built `<table>` is refused. HTQT's tables drifted
   because each screen chose its own widths, padding, alignment and number format; here the column
   `kind` decides all of that.
3. **Only the type scale, spacing scale and radii below.** No `text-[15px]`, `p-[7px]`,
   `rounded-[20px]`.
4. **Vietnamese on screen, English in code.** Empty values show `—`. Dates are `dd/MM/yyyy`
   (Vietnam time). Money is whole VND, `1.250.000 đ`. Use `formatMoney` / `formatDate`, never
   `toLocaleString` in a screen.
5. **One status = one tone** (section 1.3), the same in badges, stat cards and anywhere else.
6. **Narrow text is one line and cut with `…`**: buttons, badges, table cells, card titles. The
   full value goes in the `title` attribute (DataTable does this for you).
7. **Results of an action are a toast at the top** (`toast.success(…)`). Delete, reject or return
   asks in a `Dialog`; reject and return always require a reason.
8. **Icons are `lucide-react`**, 16px in buttons and menus, 18px in stat cards.
9. **Type as little as possible.** Pick from a list instead of typing a code; fill what the system
   can work out (username from the name, a generated temporary password with a copy button, today's
   date). Every password box is a `PasswordInput` with the eye.
10. **Nothing the business may change is fixed in code.** Seats, departments, rights per seat,
   approval thresholds are rows with add / edit / delete on screen. A row that history points at
   is not deleted; the server refuses and the person sets «Ngưng dùng» instead.

## 1. Colour

### 1.1 Brand

The look is HTQT's Quản lý dự án module: the customer's ERP V2 «Executive Premium» set
(HTQT branch `feature/pm-dhp`: `globals.css` `[data-theme-pm]`, `modules/pm/v2/r2.css`). Font:
Segoe UI, then Inter. Values for both tones live in `theme.css`; light / dark are listed here.

| Token (Tailwind) | Light / dark | Use |
|---|---|---|
| `navy` | `#1d2a40` / `#f4f6fb` | Headings, dialog titles, table totals |
| `primary` | `#b9827c` / `#dfa99e` | Rose gold: links, current page, checked boxes, pager |
| `bg-primary-grad` | rose gradient | The primary button only |
| `primary-foreground` | `#22273a` | Text on rose (dark in both tones) |
| `primary-soft` | `#f8e8e2` / `#2c3048` | Active filter, row hover |
| `link` | `#8a524c` / `#f5d8cb` | Champagne text |
| `table-head` / `table-head-foreground` | surface / champagne | Table header row |
| `gold` / `gold-soft` | `#b7791f` / `#edbb76` | Amber highlight. Never a status |
| `rail-*` | white `#ffffff` (light), navy `#0d1d35` (dark) | Sidebar, top bar and the home hero (`hero-end`): `rail`, `rail-text`, `rail-muted`, `rail-heading`, `rail-accent`, `rail-hover`, `rail-active`, `rail-line`, `rail-strong` |
| `bg-kpi` | card gradient | Stat cards |
| `logo-tile` | `#ffffff` | Behind the logo, which has a white background |

### 1.2 Surfaces and text

| Token | Light / dark | Use |
|---|---|---|
| `background` | `#edf1f6` / `#07142c` | Page |
| `card` | `#ffffff` / `#13243c` | Cards, tables, dialogs, inputs |
| `surface` | `#f2f4f8` / `#1b2e49` | Table header, table footer |
| `surface-2` | `#e8ecf2` / `#24344e` | Neutral badge, striped rows, hover of secondary controls |
| `border` | `#d6dde7` / `#34445c` | Card and row lines |
| `border-strong` | `#c3cdda` / `#46597a` | Inputs, secondary buttons, table total line |
| `foreground` | `#1d2a40` / `#f4f6fb` | Body text |
| `text-2` | `#3a4a62` / `#cbd5e3` | Descriptions, labels |
| `muted` | `#58657b` / `#aab7ca` | Small print, pager |
| `faint` | `#8b96a8` / `#6f819c` | Placeholders, empty values |
| `on-danger` | `#ffffff` / `#2a1418` | Text on `danger` |
| `overlay` | navy / black | Behind modals and sheets |

### 1.2a Light and dark

Both tones use the same token names; `:root[data-theme='dark']` in `theme.css` redefines them.
The root layout runs `themeBootScript` before first paint: the saved choice (`home.theme` in
localStorage), otherwise dark, as Quản lý dự án opens on HTQT. `ThemeToggle` sits in the top bar
and on the sign-in page. A new token needs a value in both blocks.

### 1.3 Status tones

| Tone | Text / soft | Means |
|---|---|---|
| `neutral` | `muted` / `surface-2` | Draft, cancelled, inactive |
| `info` | `info` / `info-soft` | In progress, informational |
| `success` | `success` / `success-soft` | Approved, paid, done |
| `warning` | `warning` / `warning-soft` | Waiting for someone, due soon |
| `danger` | `danger` / `danger-soft` | Rejected, overdue, error |
| `violet` | `violet` / `violet-soft` | Drafted or suggested by AI |

Badges carry a dot in the tone colour, so status still reads in a grey printout.

## 2. Type

System font stack (SF Pro, Segoe UI, Roboto). Weights 400 / 500 / 600 / 700 only.

| Class | Size / line | Use |
|---|---|---|
| `text-2xl font-bold text-navy` | 24 / 32 | Page title (`PageHeader`); stat value is `text-xl` |
| `text-xl` | 20 / 28 | Sign-in title, stat value |
| `text-lg font-semibold text-navy` | 16 / 24 | Card, section and dialog titles |
| `text-base` | 14 / 20 | Body, table cells, inputs, buttons |
| `text-sm` | 13 / 18 | Labels, descriptions, errors, small buttons |
| `text-xs` | 12 / 16 | Table header, badges, hints |

Numbers, codes and money use `tabular-nums` so digits line up in columns (DataTable sets it for
`code`, `money`, `number`, `date`).

## 3. Spacing, radius, shadow

- Spacing is Tailwind's 4px scale. Page padding `p-4` (mobile) / `p-6` (desktop). Gap between
  blocks `gap-4`, between sections `gap-6`. Card padding `p-4`, dialog `px-5 py-4`.
- Radius: `rounded-sm` 6px (skeleton, small marks), `rounded-md` 8px (buttons, inputs),
  `rounded-lg` 12px (cards, tables, dialogs), `rounded-full` (badges).
- Shadow: `shadow-card` on cards and tables, `shadow-pop` on dialogs and toasts. Nothing else.
- Heights: input and medium button 36px, small button 32px, large button 40px, table header 36px,
  table row 40px, top bar 56px.

## 4. Components (`@home/ui`)

| Component | Notes |
|---|---|
| `AppShell` | HTQT's frame. A full-width navy top bar: on the left the module switcher (grid, opens `MegaMenu`) and the logo with the app name (leads home); in the middle the quick search (`GlobalSearch`, also ⌘K / Ctrl K) finding features from `modules` and data from `searchPath`; on the right `actions`, `ThemeToggle` and the avatar menu (my account, sign out). Below it the navy sidebar (272px, collapsible to 64px from its bottom button, a drawer on mobile) with the open module's name and only that module's `items`. Every page starts with the breadcrumb «App › Module › Screen», each part a link. Pass icons as elements: `icon: <Wallet />` |
| `PageHeader` | Title, optional description, actions on the right. Every screen starts with one |
| `Button` | `variant`: `primary` (one per area), `secondary` (default), `danger`, `ghost`. `size`: `sm`, `md`, `lg`, `icon`. `loading` shows a spinner and blocks double submits |
| `Field` + `Input` | Label above, error below in `danger`. Mark invalid inputs with `aria-invalid` |
| `Badge` | `tone` from 1.3. Status text only |
| `StatCard` | Label, value, optional hint and icon in a tone square. No value → `—`. `change` adds «▲ 12% so với tháng trước», green when the move is good (`upIsGood: false` for costs, overdue, complaints; `points` for figures that are already percentages); `trend` adds a sparkline of the recent periods |
| `TrendChart`, `BarsChart`, `DonutChart` | Charts beside the table that holds the detail, never instead of it. Change over time → `TrendChart`; comparison or breakdown → `BarsChart` (`horizontal` for long names, `stacked` for parts of a whole, the previous period in `var(--border-strong)`); share of one whole, ≤ 5 slices → `DonutChart`. Series colours come in fixed order from `--chart-1..5` (checked for colour-blind readers in both tones); status colours only for states. One value axis per chart: money and % go on separate charts. `reference` draws a limit (red) or a target (`tone: 'neutral'`) |
| `Card`, `CardHeader`, `CardContent` | White, 1px border, `shadow-card`. Header has a bottom line and optional actions |
| `Checkbox` | Tick box with its label; the whole label toggles it. `CheckMark` is the box alone, for list rows that are buttons themselves |
| `TabLinks` | Tabs that are pages (each tab has a URL), under the `PageHeader` |
| `Select` | The only dropdown (no native `<select>`). A search box appears from 8 options |
| `DatePicker`, `DateTimePicker` | The only date boxes (no `type="date"`; `check:design` refuses it). Values stay `yyyy-mm-dd` / `yyyy-mm-ddThh:mm`; shown dd/mm/yyyy, weeks start on Monday, «Hôm nay» one click; `clearable` for optional dates |
| `MultiSelect` | Several from a short list (seats of an account): ticks in the dropdown, chips in the box |
| `PasswordInput` | Every password box: an eye shows or hides it. `TempPasswordInput` adds «tạo khác» and copy, prefilled by `generatePassword()` |
| `withRowActions` / `RowActions` | The edit / delete icons at the end of every editable row. A row that cannot be deleted keeps the bin greyed out with the reason on hover |
| `CopyButton` | Copies a text and says so in a toast, e.g. «Sao chép thông tin đăng nhập» |
| `Dialog` + `DialogContent` | **Modal**, centred. Confirmations and short forms (≤ 5 fields). `size`: `sm` 384, `md` 512 (default), `lg` 768 |
| `Sheet` + `SheetContent` | **Panel from the right**, full height. A record's details or a long form while the list stays behind it. Same `size` values; full width on mobile |
| `toast`, `Toaster` | Top centre, 3s. `AppShell` already mounts the `Toaster` |
| `Skeleton` | Loading placeholder in the shape of the real content, never a page spinner |
| `DataTable` | See section 5 |

## 5. Tables

The reference list screen is **Tài khoản** (`apps/web/src/app/(app)/tai-khoan`): `useList` keeps
search, filters, sort and page; the API pages with `pageArgs` (at most 100 rows) and returns
`{ items, total }`; the table has the search box, filter buttons and the action on top, the pager
at the bottom, and each row ends with edit / delete icons (`withRowActions`). Every list screen copies it. A picker that needs a whole short list calls a separate
`…/options` endpoint instead of turning paging off.

A register loaded whole together with its counts and rights (letters, assets, staff, receipts) passes
`paging="local"`: the table pages the loaded rows itself, 20 at a time, and shows the pager only past
ten rows. A list short by nature (one record's lines, one report's sections) has no paging and says
why in a `short list:` comment. `scripts/check-design.sh` rejects a list with neither.

```tsx
const columns: Column<Request>[] = [
  { id: 'code', header: 'Mã đề nghị', kind: 'code', value: (r) => r.code, footer: 'Tổng cộng' },
  { id: 'partner', header: 'Đối tác', value: (r) => r.partnerName },
  { id: 'date', header: 'Ngày', kind: 'date', value: (r) => r.requestedAt },
  { id: 'amount', header: 'Số tiền', kind: 'money', value: (r) => r.amount, footer: formatMoney(total) },
  { id: 'status', header: 'Trạng thái', kind: 'status', cell: (r) => <Badge tone={TONE[r.status]}>{LABEL[r.status]}</Badge> },
  { id: 'actions', header: '', kind: 'actions', cell: (r) => <RowActions row={r} /> },
];

<DataTable
  columns={columns} rows={data?.items} rowKey={(r) => r.id} loading={isLoading}
  onRowClick={openSheet}
  search={{ value: q, onChange: setQ, placeholder: 'Tìm mã đề nghị, đối tác…' }}
  filters={[{ id: 'status', label: 'Trạng thái', options: STATUS_OPTIONS, value: statuses, onChange: setStatuses }]}
  actions={<Button size="sm"><Download />Xuất Excel</Button>}
  sort={sort} onSortChange={setSort}
  paging={{ page, pageSize, total: data?.total ?? 0, onPageChange: setPage, onPageSizeChange: setPageSize }}
/>
```

| `kind` | Width | Align | Format |
|---|---|---|---|
| `text` (default) | shares the rest, at least 220 | left | as is |
| `code` | 130 | left | tabular |
| `money` | 170 | right | `1.250.000 đ` |
| `number` | 100 | right | `1.250` |
| `date` | 110 | left | `dd/MM/yyyy` |
| `status` | 140 | left | your `Badge` |
| `actions` | 96 | right | `ghost` icon buttons |

- Layout is fixed: every column keeps its width whatever the data, so columns never jump between
  pages or screens. Override `width` only when the default is clearly wrong (for example a 16-char
  code), never to make one table look different from another.
- Cells are one line, cut with `…`; the full value shows on hover.
- Narrow screens scroll the table sideways; the page itself never scrolls sideways.
- Loading shows 6 skeleton rows; no rows shows the `emptyText` with an icon.
- Everything is controlled and server-side: the table only reports what the person chose.
  `GET …?page=0&size=20&q=…&status=a,b&sort=amount:desc` → `{ items, total }`. Go back to page 0
  whenever search, a filter, the sort or the page size changes.
- **Toolbar** (shown when any of these is given): search box (debounced 300ms), one dashed button
  per filter (multi-select; turns blue and shows the choice or a count when active), «Xoá lọc» when
  anything is filtered, and `actions` pushed to the right.
- **Sort**: mark columns `sortable`; clicking the header cycles ascending → descending → off.
- **Pager**: «1–20 trong 236», page size 10 / 20 / 50 / 100, and numbered pages
  `1 2 3 4 5 … 24`, always seven slots so the pager does not change width.
- Empty after filtering says «Không có kết quả phù hợp với bộ lọc», not the `emptyText`.
- One `footer` row for totals, right-aligned under money columns.
- Clicking a row (`onRowClick`) opens the record; buttons inside a row do one thing each.

## 6. Screen checklist

- [ ] Starts with `PageHeader`; one `primary` button at most per area.
- [ ] Every list is a `DataTable` with the right `kind` per column.
- [ ] Statuses are `Badge`s with the tone from 1.3.
- [ ] Loading → skeleton; empty → `emptyText`; errors → toast.
- [ ] Details and long forms open in a `Sheet`; confirmations in a modal `Dialog`.
- [ ] No colour values, no arbitrary sizes; `npm run check:design` passes.
- [ ] Checked at 390px wide: nothing overflows the page.
