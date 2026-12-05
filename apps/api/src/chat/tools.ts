import type { AccessClaims } from '@home/auth';
import { DIGITAL_STAFF, type DigitalStaff } from '../catalog/digital-staff';
import { maskPersonal } from '../assistant/usage';
import { retrieve } from '../assistant/knowledge';
import { findSources } from '../legal/sources';
import type { PrismaService } from '../prisma.service';
import { rank, routeFor, ROUTES, screenOf, SCREENS, SECTIONS, type Screen } from './guide';

export type Card =
  | { type: 'link'; href: string; label: string }
  | { type: 'draft'; kind: 'spend'; path: string; body: Record<string, unknown>; title: string; fields: { label: string; value: string }[]; open: string };

export interface ToolCtx {
  prisma: PrismaService;
  auth: AccessClaims;
  /** The caller's own access token: data is read through the API as them, so every right is checked as usual. */
  token: string;
  project: string | null;
  today: string;
  /** L0 staff only suggest (Phụ lục I §2.2): no draft is offered when one of them speaks. */
  mayDraft: boolean;
}

/** What a tool hands back: text for the model, and maybe a card for the person. */
export interface ToolResult { output: string; card?: Card; status: string }

/** A JSON answer longer than this is cut: the model needs the shape and the first rows, not a whole register. */
const MAX_OUTPUT = 14_000;
const selfBase = () => process.env.CHAT_SELF_URL || `http://127.0.0.1:${process.env.PORT || 3040}`;

const KIND_LABEL: Record<string, string> = { EXPENSE: 'Chi phí', ADVANCE: 'Tạm ứng', SETTLEMENT: 'Hoàn ứng', CONTRACT_PAYMENT: 'Thanh toán hợp đồng' };

const fn = (name: string, description: string, properties: Record<string, unknown>, required: string[]) => ({
  type: 'function' as const, name, description, strict: true,
  parameters: { type: 'object', additionalProperties: false, properties, required },
});
const str = (description: string) => ({ type: 'string', description });

export function toolDefs(mayDraft: boolean) {
  return [
    fn('app_guide', 'How to do something in this ERP: which screen, which steps, where a missing piece is entered. Searches the user guide and the menu. Use it for any "how / where" question before answering.', { query: str('Vietnamese keywords of the task') }, ['query']),
    fn('regulations', "Searches the Khối's regulations, processes, handbook and the project documents indexed for questions.", { query: str('Vietnamese keywords') }, ['query']),
    fn('law_library', "Searches the legal library article by article: laws, decrees, circulars, and the Khối's own rules (quy chế tài chính, nội quy, quy chế bán hàng, quy trình). Cite the document and article label for each claim.", { query: str('Vietnamese legal question or keywords') }, ['query']),
    fn('find_records', 'Finds records by name or code across every kind the user may open (projects, contracts, lots, documents, people…). Returns titles and links.', { query: str('name, code or number') }, ['query']),
    fn('find_data_sources', 'Lists API read endpoints relevant to a topic, with what they return. Call it before read_data when you do not know the path.', { query: str('English or Vietnamese keywords, e.g. "spend requests list", "my tasks"') }, ['query']),
    fn('read_data', 'Reads data through the API as the user (their rights apply). path is an API path from find_data_sources with real ids filled in; query is a URL query string or "".', { path: str('e.g. /finance/spends'), query: str('e.g. chip=approval&size=20, or empty') }, ['path', 'query']),
    fn('open_screen', 'Gives the user a button that opens a screen of the app. Use a path from app_guide or find_records.', { href: str('app path, e.g. /de-nghi-chi'), label: str('Vietnamese button text') }, ['href', 'label']),
    ...(mayDraft ? [fn('draft_spend', 'Prepares a spend request DRAFT for the user to review and save themselves (nothing is saved by you). Ask for missing essentials first: kind, payee, purpose, amount, and the legal entity when there is no project.', {
      kind: { type: 'string', enum: Object.keys(KIND_LABEL) },
      payee: str('who is paid'), purpose: str('what for, Vietnamese'), amount: str('đồng, digits only'),
      dueOn: str('YYYY-MM-DD or empty'), projectCode: str('project code or empty'), entityCode: str('legal entity code (e.g. CT, DHP, TN) when there is no project, else empty'), invoiceNo: str('invoice number or empty'),
    }, ['kind', 'payee', 'purpose', 'amount', 'dueOn', 'projectCode', 'entityCode', 'invoiceNo'])] : []),
  ];
}

const cut = (v: unknown) => {
  const s = typeof v === 'string' ? v : JSON.stringify(v);
  return maskPersonal(s.length > MAX_OUTPUT ? `${s.slice(0, MAX_OUTPUT)}…(cắt bớt)` : s);
};

async function get(ctx: ToolCtx, path: string) {
  const res = await fetch(`${selfBase()}${path}`, { headers: { authorization: `Bearer ${ctx.token}` }, signal: AbortSignal.timeout(20_000) });
  const text = await res.text();
  if (!res.ok) return `HTTP ${res.status}: ${text.slice(0, 300)}`;
  try { return JSON.parse(text) as unknown; } catch { return text; }
}

/** A screen the user's menu shows them, so the chat never points to one they cannot open. */
export const mayOpen = (ctx: Pick<ToolCtx, 'auth'>, s: Screen) => !s.perm.length || ctx.auth.admin || s.perm.some((p) => ctx.auth.perms.includes(p));
const allowed = (ctx: ToolCtx, need: string) => !need || ctx.auth.admin || need.split(',').map((n) => n.trim()).some((n) => ctx.auth.perms.includes(n));

export async function runTool(ctx: ToolCtx, name: string, args: Record<string, string>): Promise<ToolResult> {
  switch (name) {
    case 'app_guide': {
      const sections = rank(SECTIONS, args.query ?? '', (s) => `${s.chapter} ${s.title}`, (s) => s.text, 3).map((s) => ({ section: `${s.chapter} › ${s.title}`, text: s.text.slice(0, 2500) }));
      const screens = rank(SCREENS.filter((s) => mayOpen(ctx, s)), args.query ?? '', (s) => s.label, (s) => `${s.module} ${s.section}`, 6).map(({ href, label, module, section }) => ({ href, label, module, section }));
      return { output: cut({ sections, screens }), status: 'Đang xem hướng dẫn' };
    }
    case 'regulations': {
      const { valid, expired } = await retrieve(ctx.prisma, args.query ?? '', ctx.today, ctx.project, 5, true);
      return { output: cut({ passages: valid.map((p) => ({ title: p.title, href: p.href, text: p.text })), expired: expired.map((p) => p.title) }), status: 'Đang tra quy chế' };
    }
    case 'law_library': {
      const found = await findSources(ctx.prisma, args.query ?? '', { all: ctx.auth.perms.includes('legal.records') || ctx.auth.admin, limit: 6 });
      return { output: cut(found.map((s) => ({ label: s.label, title: s.title, heading: s.heading, text: s.excerpt.slice(0, 1500) }))), status: 'Đang tra văn bản pháp luật' };
    }
    case 'find_records':
      return { output: cut(await get(ctx, `/search/all?q=${encodeURIComponent(args.query ?? '')}${ctx.project ? `&project=${ctx.project}` : ''}`)), status: 'Đang tìm bản ghi' };
    case 'find_data_sources': {
      const rows = rank(ROUTES.filter((r) => allowed(ctx, r.need)), args.query ?? '', (r) => `${r.path} ${r.name}`, (r) => r.doc, 8);
      return { output: cut(rows.map(({ path, doc }) => ({ path, doc }))), status: 'Đang tìm nguồn dữ liệu' };
    }
    case 'read_data': {
      const path = args.path ?? '';
      const route = routeFor(path);
      if (!route || !path.startsWith('/') || path.includes('..')) return { output: 'Không có đường dẫn này; dùng find_data_sources.', status: 'Đang đọc dữ liệu' };
      if (!allowed(ctx, route.need)) return { output: 'Người dùng không có quyền xem dữ liệu này.', status: 'Đang đọc dữ liệu' };
      const q = (args.query ?? '').replace(/^\?/, '');
      return { output: cut(await get(ctx, `${path}${q ? `?${q}` : ''}`)), status: 'Đang đọc dữ liệu' };
    }
    case 'open_screen': {
      const href = args.href ?? '';
      if (!/^\/[\w\-/?=&%.]*$/.test(href)) return { output: 'Đường dẫn không hợp lệ.', status: 'Đang mở màn' };
      const target = screenOf(href.split('?')[0]!);
      if (target && !mayOpen(ctx, target)) return { output: 'Người dùng không có quyền mở màn này; nói họ cần quyền gì hoặc hỏi ai.', status: 'Đang mở màn' };
      return { output: 'Đã đưa nút mở màn cho người dùng.', card: { type: 'link', href, label: (args.label ?? '').slice(0, 60) || 'Mở' }, status: 'Đang mở màn' };
    }
    case 'draft_spend': {
      if (!ctx.mayDraft) return { output: 'Không được soạn nháp.', status: 'Đang soạn nháp' };
      const amount = (args.amount ?? '').replace(/\D/g, '');
      const body: Record<string, unknown> = {
        kind: args.kind, payee: args.payee, purpose: args.purpose, ...(amount && { amount }),
        ...(/^\d{4}-\d{2}-\d{2}$/.test(args.dueOn ?? '') && { dueOn: args.dueOn }),
        ...((args.projectCode || ctx.project) && { projectCode: args.projectCode || ctx.project }),
        ...(args.entityCode && { entityCode: args.entityCode }),
        ...(args.invoiceNo && { invoiceNo: args.invoiceNo }),
      };
      const fields = [
        { label: 'Loại', value: KIND_LABEL[args.kind ?? ''] ?? args.kind ?? '' },
        { label: 'Người nhận', value: args.payee ?? '' },
        { label: 'Nội dung', value: args.purpose ?? '' },
        { label: 'Số tiền', value: amount ? `${Number(amount).toLocaleString('vi-VN')} đ` : '' },
        ...(body.dueOn ? [{ label: 'Hạn chi', value: String(body.dueOn).split('-').reverse().join('/') }] : []),
        ...(body.projectCode ? [{ label: 'Dự án', value: String(body.projectCode) }] : []),
        ...(body.entityCode ? [{ label: 'Pháp nhân', value: String(body.entityCode) }] : []),
        ...(body.invoiceNo ? [{ label: 'Số hoá đơn', value: String(body.invoiceNo) }] : []),
      ];
      return { output: 'Đã đưa bản nháp cho người dùng xem và tự lưu.', card: { type: 'draft', kind: 'spend', path: '/finance/spends', body, title: 'Đề nghị chi (nháp)', fields, open: '/de-nghi-chi' }, status: 'Đang soạn nháp' };
    }
    default:
      return { output: `Không có công cụ ${name}.`, status: 'Đang xử lý' };
  }
}

/** @handles in the message, in the order typed; unknown ones are left as text. */
export function mentioned(text: string): DigitalStaff[] {
  const out: DigitalStaff[] = [];
  for (const m of text.matchAll(/@([a-z-]+)/g)) {
    const s = DIGITAL_STAFF.find((x) => x.handle === m[1]);
    if (s && !out.includes(s)) out.push(s);
  }
  return out;
}
