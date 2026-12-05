import type { Permission } from '../../access/permissions';

/**
 * The HCNS registers the Khối's own app keeps as plain forms (server/meta.js `def(...)` there), described once: the API
 * validates and lists from this, and sends it to the one screen that draws every kind (`/hcns/<slug>`).
 */
export type FieldType = 'text' | 'long' | 'int' | 'num' | 'money' | 'date' | 'month' | 'time' | 'datetime' | 'bool' | 'sel' | 'user' | 'dept' | 'legal' | 'ref' | 'lines' | 'sum' | 'seat' | 'grade';

export interface Field {
  k: string;
  l: string;
  t: FieldType;
  req?: boolean;
  /** sel: value, label. */
  o?: [string, string][];
  /** ref: the kind picked. */
  ref?: string;
  /** lines: the columns of each row. */
  grid?: Field[];
  /** sum: `<lines field>.<column>`, worked out on save. */
  of?: string;
  /** Shown as a list column. */
  list?: boolean;
  /** sel: offered as a list filter. */
  filter?: boolean;
  def?: string | number | boolean;
}

export interface Step {
  key: string;
  label: string;
  from: string[];
  to: string;
}

export interface Kind {
  key: string;
  slug: string;
  title: string;
  /** What one record is called: «Thêm <one>». */
  one: string;
  /** A catalogue keys rows by a field people type; a document gets `<prefix>-<year>-<n>`. */
  code: { field: string } | { prefix: string };
  /** Null: every signed-in person reads. */
  read: Permission[] | null;
  write: Permission[];
  /** Anyone files one; they see and edit their own drafts, the office (write) sees all. */
  anyone?: boolean;
  /** Sent to the approval engine; shown on «Chờ tôi duyệt». */
  rule?: string;
  /** Approval amount, in đồng. */
  amount?: (data: Record<string, unknown>) => number;
  /** The office's steps after approval. */
  steps?: Step[];
  /** Fields whose text the search finds. */
  search: string[];
  /** The record's one-line name in pickers and on the approval. */
  name: string;
  fields: Field[];
}

const ON: [string, string][] = [['on', 'Đang dùng'], ['off', 'Ngừng']];
const state = (o = ON): Field => ({ k: 'state', l: 'Trạng thái', t: 'sel', o, def: o[0]![0], list: true, filter: true });
const note = (l = 'Ghi chú'): Field => ({ k: 'note', l, t: 'long' });
const HR: Permission[] = ['ops.staff'];
const OFFICE: Permission[] = ['ops.assets'];
const HR_READ: Permission[] = ['ops.staff', 'ops.payroll', 'ops.payroll.view'];
const OFFICE_READ: Permission[] = ['ops.assets', 'ops.assets.view', 'ops.staff'];

export const DECISION_KINDS: [string, string][] = [
  ['HD05', 'HD05 · QĐ điều chuyển nhân sự'], ['HD06', 'HD06 · QĐ bổ nhiệm nhân sự'], ['HD07', 'HD07 · QĐ miễn nhiệm nhân sự'],
  ['HD08', 'HD08 · QĐ điều chỉnh lương'], ['HD10', 'HD10 · QĐ chấm dứt HĐLĐ'], ['HD11', 'HD11 · QĐ chấm dứt HĐ thử việc'],
];

export const KINDS: Kind[] = [
  {
    key: 'stationery_item', slug: 'van-phong-pham', title: 'Danh mục văn phòng phẩm', one: 'mặt hàng', code: { field: 'code' }, read: null, write: OFFICE, search: ['code', 'name', 'descr'], name: 'name',
    fields: [
      { k: 'code', l: 'Mã VPP', t: 'text', req: true, list: true }, { k: 'name', l: 'Tên VPP', t: 'text', req: true, list: true }, { k: 'descr', l: 'Mô tả', t: 'text' },
      { k: 'unit', l: 'Đơn vị tính', t: 'text', req: true, list: true },
      { k: 'grp', l: 'Nhóm', t: 'sel', o: [['ca_nhan', 'VPP cá nhân'], ['phong', 'VPP dùng chung 1 phòng'], ['chung', 'VPP dùng chung cả văn phòng'], ['khac', 'Khác']], def: 'khac', list: true, filter: true },
      { k: 'yearQty', l: 'Định mức / năm', t: 'num', list: true }, { k: 'rule', l: 'Quy đổi định mức', t: 'text', list: true }, { k: 'price', l: 'Đơn giá', t: 'money', list: true },
      { k: 'minQty', l: 'Tồn tối thiểu', t: 'num' }, { k: 'sort', l: 'Thứ tự', t: 'int' },
    ],
  },
  {
    key: 'stationery_unit', slug: 'bo-phan-dat-vpp', title: 'Bộ phận đặt VPP', one: 'bộ phận', code: { field: 'name' }, read: null, write: OFFICE, search: ['name'], name: 'name',
    fields: [
      { k: 'name', l: 'Tên bộ phận (cột trên file)', t: 'text', req: true, list: true }, { k: 'dept', l: 'Phòng ban', t: 'dept', list: true },
      { k: 'person', l: 'Người phụ trách đặt VPP', t: 'user', list: true }, { k: 'legal', l: 'Mua cho công ty', t: 'legal', list: true },
      { k: 'sort', l: 'Thứ tự cột', t: 'int', list: true }, state([['on', 'Đang đặt'], ['off', 'Ngừng']]),
    ],
  },
  {
    key: 'job_title', slug: 'chuc-danh', title: 'Danh mục chức danh', one: 'chức danh', code: { field: 'code' }, read: null, write: HR, search: ['code', 'name'], name: 'name',
    fields: [
      { k: 'code', l: 'Mã chức danh', t: 'text', req: true, list: true }, { k: 'name', l: 'Tên chức danh', t: 'text', req: true, list: true },
      { k: 'dept', l: 'Phòng ban', t: 'dept', list: true }, { k: 'jdCode', l: 'Mã JD', t: 'text', list: true }, state([['on', 'Hiệu lực'], ['off', 'Ngừng']]),
    ],
  },
  {
    key: 'allowance', slug: 'phu-cap', title: 'Danh mục phụ cấp', one: 'phụ cấp', code: { field: 'code' }, read: HR_READ, write: HR, search: ['code', 'name'], name: 'name',
    fields: [
      { k: 'code', l: 'Mã phụ cấp', t: 'text', req: true, list: true }, { k: 'name', l: 'Tên phụ cấp', t: 'text', req: true, list: true },
      { k: 'amount', l: 'Mức phụ cấp (đ/tháng)', t: 'money', req: true, list: true }, { k: 'taxable', l: 'Tính thuế TNCN', t: 'bool', def: true, list: true },
      { k: 'insured', l: 'Tính đóng bảo hiểm', t: 'bool', list: true }, state([['on', 'Đang áp dụng'], ['off', 'Ngừng']]), note(),
    ],
  },
  {
    key: 'attendance_code', slug: 'ky-hieu-cong', title: 'Danh mục lý do nghỉ phép / ký hiệu công', one: 'ký hiệu', code: { field: 'code' }, read: null, write: HR, search: ['code', 'name', 'grp'], name: 'name',
    fields: [
      { k: 'code', l: 'Mã', t: 'text', req: true, list: true }, { k: 'name', l: 'Tên', t: 'text', req: true, list: true }, { k: 'days', l: 'Số ngày công', t: 'num', list: true },
      { k: 'hours', l: 'Số giờ công', t: 'num', list: true }, { k: 'grp', l: 'Loại chấm công', t: 'text', list: true }, { k: 'unpaid', l: 'Nghỉ không lương', t: 'bool', list: true },
    ],
  },
  {
    key: 'shift', slug: 'phan-ca', title: 'Phân ca làm việc', one: 'ca', code: { field: 'code' }, read: null, write: HR, search: ['code', 'name'], name: 'name',
    fields: [
      { k: 'code', l: 'Mã', t: 'text', req: true, list: true }, { k: 'name', l: 'Tên ca', t: 'text', req: true, list: true },
      { k: 'kind', l: 'Loại', t: 'sel', o: [['gio', 'Có giờ'], ['linh_hoat', 'Linh hoạt']], def: 'gio', list: true },
      { k: 'fromT', l: 'Giờ vào', t: 'time', req: true, list: true }, { k: 'toT', l: 'Giờ ra', t: 'time', req: true, list: true }, { k: 'breakT', l: 'Nghỉ', t: 'text', list: true },
      { k: 'hours', l: 'Giờ công', t: 'num', list: true }, { k: 'applies', l: 'Áp dụng', t: 'text' }, state(),
      { k: 'members', l: 'Nhân sự làm ca này', t: 'lines', grid: [{ k: 'person', l: 'Nhân viên', t: 'user', req: true }, { k: 'from', l: 'Từ ngày', t: 'date' }] },
    ],
  },
  {
    key: 'stationery_order', slug: 'dat-vpp-thang', title: 'Đặt VPP tháng', one: 'đơn đặt VPP', code: { prefix: 'DVPP' }, read: null, write: OFFICE, anyone: true, rule: 'OPS_STATIONERY',
    search: ['month'], name: 'month',
    steps: [{ key: 'issue', label: 'Cấp phát', from: ['APPROVED'], to: 'ISSUED' }],
    fields: [
      { k: 'unit', l: 'Bộ phận', t: 'ref', ref: 'stationery_unit', req: true, list: true }, { k: 'month', l: 'Tháng sử dụng', t: 'month', req: true, list: true },
      { k: 'lines', l: 'Danh mục sản phẩm', t: 'lines', req: true, grid: [{ k: 'item', l: 'Mã sản phẩm', t: 'ref', ref: 'stationery_item', req: true }, { k: 'qty', l: 'Số lượng', t: 'num', req: true }, { k: 'note', l: 'Ghi chú', t: 'text' }] },
      { k: 'qty', l: 'Tổng số lượng', t: 'sum', of: 'lines.qty', list: true }, { k: 'handedOn', l: 'Ngày bàn giao', t: 'date', list: true },
    ],
  },
  {
    key: 'asset_request', slug: 'xin-cap-tai-san', title: 'Đơn xin cấp tài sản', one: 'đơn xin cấp tài sản', code: { prefix: 'DNTS' }, read: null, write: OFFICE, anyone: true, rule: 'OPS_ASSET_REQUEST',
    search: ['reason'], name: 'reason',
    steps: [{ key: 'issue', label: 'Đã cấp phát', from: ['APPROVED'], to: 'ISSUED' }],
    fields: [
      { k: 'dept', l: 'Phòng ban', t: 'dept', list: true }, { k: 'needOn', l: 'Ngày cần nhận', t: 'date', list: true }, { k: 'reason', l: 'Lý do / mục đích sử dụng', t: 'text', req: true, list: true },
      { k: 'items', l: 'Tài sản đề nghị cấp', t: 'lines', req: true, grid: [{ k: 'name', l: 'Tên tài sản', t: 'text', req: true }, { k: 'qty', l: 'SL', t: 'num', req: true }, { k: 'spec', l: 'Quy cách / yêu cầu', t: 'text' }] },
    ],
  },
  {
    key: 'event', slug: 'su-kien', title: 'Phiếu tạo sự kiện', one: 'sự kiện', code: { prefix: 'SK' }, read: OFFICE_READ, write: OFFICE, rule: 'OPS_EVENT', amount: (d) => Number(d.budget) || 0,
    search: ['name'], name: 'name',
    steps: [{ key: 'close', label: 'Đóng sự kiện', from: ['APPROVED'], to: 'CLOSED' }],
    fields: [
      { k: 'name', l: 'Tên sự kiện/chủ đề', t: 'text', req: true, list: true }, { k: 'at', l: 'Ngày/giờ tổ chức', t: 'datetime', req: true, list: true },
      { k: 'attended', l: 'Số lượng tham gia', t: 'int', list: true }, { k: 'budget', l: 'Ngân sách đề xuất', t: 'money', list: true },
      { k: 'tasks', l: 'Kế hoạch đầu việc', t: 'lines', grid: [{ k: 'task', l: 'Đầu việc', t: 'text', req: true }, { k: 'who', l: 'Người phụ trách', t: 'user' }, { k: 'due', l: 'Hạn hoàn thành', t: 'date' }, { k: 'result', l: 'Kết quả cần có', t: 'text' }, { k: 'done', l: 'Xong', t: 'bool' }] },
    ],
  },
  {
    key: 'event_cost', slug: 'chi-phi-su-kien', title: 'Chi phí & báo cáo sự kiện', one: 'phiếu chi phí', code: { prefix: 'CPSK' }, read: OFFICE_READ, write: OFFICE, search: [], name: 'event',
    fields: [
      { k: 'event', l: 'Mã / tên sự kiện', t: 'ref', ref: 'event', req: true, list: true },
      { k: 'lines', l: 'Hạng mục chi', t: 'lines', req: true, grid: [{ k: 'item', l: 'Hạng mục chi', t: 'text', req: true }, { k: 'plan', l: 'Dự toán', t: 'money' }, { k: 'actual', l: 'Thực chi', t: 'money' }, { k: 'doc', l: 'Chứng từ', t: 'text' }] },
      { k: 'planTotal', l: 'Tổng dự toán', t: 'sum', of: 'lines.plan', list: true }, { k: 'actualTotal', l: 'Tổng thực chi', t: 'sum', of: 'lines.actual', list: true },
      { k: 'review', l: 'Đánh giá / bài học rút ra', t: 'long' },
    ],
  },
  {
    key: 'decision', slug: 'quyet-dinh', title: 'Quyết định nhân sự', one: 'quyết định', code: { field: 'no' }, read: HR_READ, write: HR, rule: 'OPS_DECISION', search: ['no', 'reason'], name: 'no',
    steps: [{ key: 'cancel', label: 'Hủy', from: ['DRAFT', 'REJECTED'], to: 'CANCELLED' }],
    fields: [
      { k: 'person', l: 'Người lao động', t: 'user', req: true, list: true }, { k: 'kind', l: 'Loại quyết định', t: 'sel', o: DECISION_KINDS, req: true, list: true, filter: true },
      { k: 'no', l: 'Số QĐ', t: 'text', req: true, list: true }, { k: 'signOn', l: 'Ngày ký', t: 'date' }, { k: 'fromOn', l: 'Ngày hiệu lực', t: 'date', req: true, list: true },
      { k: 'seat', l: 'Vị trí (mới / miễn nhiệm)', t: 'seat' }, { k: 'grade', l: 'Bậc lương mới', t: 'grade' },
      { k: 'legal', l: 'Pháp nhân (mới)', t: 'legal' }, { k: 'dept', l: 'Phòng ban (mới)', t: 'dept' }, { k: 'title', l: 'Chức danh (mới)', t: 'ref', ref: 'job_title' },
      { k: 'newP1', l: 'Lương P1 mới', t: 'money' }, { k: 'newP2', l: 'Lương P2 mới', t: 'money' }, { k: 'newIns', l: 'Mức đóng BHXH mới', t: 'money' },
      { k: 'allowance', l: 'Phụ cấp kèm theo', t: 'ref', ref: 'allowance' }, { k: 'reason', l: 'Lý do / căn cứ', t: 'long' },
    ],
  },
  {
    key: 'headcount', slug: 'dinh-bien', title: 'Kế hoạch định biên', one: 'dòng định biên', code: { prefix: 'DB' }, read: HR_READ, write: HR, search: ['title', 'period'], name: 'title',
    fields: [
      { k: 'legal', l: 'Pháp nhân', t: 'legal', list: true }, { k: 'dept', l: 'Phòng ban', t: 'dept', req: true, list: true },
      { k: 'title', l: 'Chức danh (trống = cả bộ phận)', t: 'text', list: true }, { k: 'period', l: 'Kỳ kế hoạch', t: 'text', req: true, list: true },
      { k: 'qty', l: 'Định biên kế hoạch', t: 'int', req: true, list: true }, note(),
    ],
  },
  {
    key: 'culture', slug: 'van-hoa', title: 'Hoạt động văn hóa', one: 'hoạt động', code: { prefix: 'VH' }, read: null, write: HR, search: ['name', 'place'], name: 'name',
    fields: [
      { k: 'name', l: 'Tên hoạt động', t: 'text', req: true, list: true },
      { k: 'kind', l: 'Loại', t: 'sel', req: true, o: [['the_duc', 'Thể dục'], ['s5', '5S'], ['van_hoa', 'Văn hóa khác']], def: 'the_duc', list: true, filter: true },
      { k: 'fromOn', l: 'Áp dụng từ ngày', t: 'date', req: true, list: true }, { k: 'toOn', l: 'Đến ngày', t: 'date', req: true, list: true },
      { k: 'fromT', l: 'Điểm danh từ giờ', t: 'time', list: true }, { k: 'toT', l: 'Đến giờ', t: 'time', list: true }, { k: 'place', l: 'Địa điểm', t: 'text' },
      { k: 'dept', l: 'Bộ phận (trống = mọi bộ phận)', t: 'dept', list: true }, { k: 'required', l: 'Bắt buộc (tính vào báo cáo tuân thủ)', t: 'bool', def: true },
      state([['on', 'Đang áp dụng'], ['off', 'Tạm dừng']]), note('Nội dung / hướng dẫn'),
      { k: 'log', l: 'Điểm danh / ghi vi phạm', t: 'lines', grid: [{ k: 'person', l: 'Nhân viên', t: 'user', req: true }, { k: 'day', l: 'Ngày', t: 'date', req: true }, { k: 'result', l: 'Kết quả', t: 'sel', o: [['co_mat', 'Có mặt'], ['vang', 'Vắng'], ['vi_pham', 'Vi phạm']], req: true }, { k: 'note', l: 'Ghi chú', t: 'text' }] },
    ],
  },
  {
    key: 'print_template', slug: 'mau-in', title: 'Mẫu in trên app (sửa được)', one: 'mẫu in', code: { field: 'code' }, read: null, write: OFFICE, search: ['code', 'name'], name: 'name',
    fields: [
      { k: 'code', l: 'Mã mẫu', t: 'text', req: true, list: true }, { k: 'name', l: 'Tên mẫu', t: 'text', req: true, list: true },
      { k: 'doc', l: 'Dùng cho', t: 'sel', req: true, list: true, filter: true, o: [['dat-vpp-thang', 'Đặt VPP tháng'], ['xin-cap-tai-san', 'Đơn xin cấp tài sản'], ['su-kien', 'Phiếu tạo sự kiện'], ['chi-phi-su-kien', 'Chi phí & báo cáo sự kiện'], ['quyet-dinh', 'Quyết định nhân sự']] },
      { k: 'body', l: 'Nội dung mẫu (chèn {Tên trường})', t: 'long', req: true }, state(),
    ],
  },
];

export const kindBySlug = (slug: string) => KINDS.find((k) => k.slug === slug);
export const kindByKey = (key: string) => KINDS.find((k) => k.key === key);

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const STAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_LINES = 300;

/** One value checked against its field: the cleaned value, undefined for blank, or a message in Vietnamese. */
function clean(f: Field, v: unknown): { ok: unknown } | { error: string } {
  const blank = v === undefined || v === null || v === '';
  if (blank) return f.req && f.t !== 'bool' ? { error: `Thiếu «${f.l}».` } : { ok: f.t === 'bool' ? false : undefined };
  const bad = { error: `«${f.l}» không hợp lệ.` };
  switch (f.t) {
    case 'text': case 'long': {
      if (typeof v !== 'string') return bad;
      const s = f.t === 'text' ? v.trim() : v.replace(/\r\n/g, '\n').trim();
      if (s.length > (f.t === 'text' ? 300 : 5000)) return { error: `«${f.l}» quá dài.` };
      return s ? { ok: s } : f.req ? { error: `Thiếu «${f.l}».` } : { ok: undefined };
    }
    case 'int': case 'num': case 'money': {
      const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN;
      if (!Number.isFinite(n) || Math.abs(n) > 1e13 || (f.t !== 'num' && !Number.isInteger(n))) return bad;
      return { ok: n };
    }
    case 'bool': return typeof v === 'boolean' ? { ok: v } : bad;
    case 'date': return typeof v === 'string' && DAY.test(v) ? { ok: v } : bad;
    case 'month': return typeof v === 'string' && MONTH.test(v) ? { ok: v } : bad;
    case 'time': return typeof v === 'string' && TIME.test(v) ? { ok: v } : bad;
    case 'datetime': return typeof v === 'string' && STAMP.test(v) && !Number.isNaN(Date.parse(v)) ? { ok: v } : bad;
    case 'sel': return typeof v === 'string' && f.o!.some(([x]) => x === v) ? { ok: v } : bad;
    case 'user': case 'ref': return typeof v === 'string' && UUID.test(v) ? { ok: v } : bad;
    case 'dept': case 'legal': case 'seat': return typeof v === 'string' && v.length <= 50 ? { ok: v } : bad;
    case 'grade': return typeof v === 'string' && /^[^|]{1,20}\|\d{1,2}$/.test(v) ? { ok: v } : bad;
    case 'lines': {
      if (!Array.isArray(v) || v.length > MAX_LINES) return bad;
      const rows: Record<string, unknown>[] = [];
      for (const [i, raw] of v.entries()) {
        if (!raw || typeof raw !== 'object') return bad;
        const row: Record<string, unknown> = {};
        for (const c of f.grid!) {
          const r = clean(c, (raw as Record<string, unknown>)[c.k]);
          if ('error' in r) return { error: `${f.l}, dòng ${i + 1}: ${r.error}` };
          if (r.ok !== undefined) row[c.k] = r.ok;
        }
        rows.push(row);
      }
      if (f.req && !rows.length) return { error: `Thêm ít nhất một dòng «${f.l}».` };
      return { ok: rows };
    }
    case 'sum': return { ok: undefined };
  }
}

/** The record's data as stored: only the kind's fields, each checked, sums worked out. Throws the first problem as text. */
export function cleanData(kind: Kind, input: unknown): Record<string, unknown> {
  const src = input && typeof input === 'object' ? (input as Record<string, unknown>) : {};
  const out: Record<string, unknown> = {};
  for (const f of kind.fields) {
    const r = clean(f, src[f.k] ?? (f.def !== undefined && src[f.k] === undefined ? f.def : undefined));
    if ('error' in r) throw new Error(r.error);
    if (r.ok !== undefined) out[f.k] = r.ok;
  }
  for (const f of kind.fields.filter((x) => x.t === 'sum')) {
    const [lines, col] = f.of!.split('.') as [string, string];
    out[f.k] = ((out[lines] as Record<string, unknown>[] | undefined) ?? []).reduce((s, r) => s + (Number(r[col]) || 0), 0);
  }
  return out;
}
