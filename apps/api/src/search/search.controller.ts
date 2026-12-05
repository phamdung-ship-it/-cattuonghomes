import { Controller, Get, Inject, Query, Req, UseGuards } from '@nestjs/common';
import { can } from '@home/auth';
import { fold } from '@home/server-kit';
import type { Permission } from '../access/permissions';
import { AccessTokenGuard, type AuthedRequest } from '../auth/auth.guard';
import { PROJECT_LABEL, projectName } from '../catalog/codes';
import { PrismaService } from '../prisma.service';

export interface SearchHit {
  kind: string;
  title: string;
  detail: string;
  /** A list opened already filtered to this row, or the row's own page. */
  href: string;
}

const PER_KIND = 5;

/**
 * The data half of the ⌘K box: a few rows per catalogue, each opening its list filtered to it.
 * A kind the person may not open is skipped, so search never shows what the menu hides.
 */
@Controller('search')
export class SearchController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  @Get()
  @UseGuards(AccessTokenGuard)
  async search(@Query('q') raw: string | undefined, @Req() req: AuthedRequest): Promise<SearchHit[]> {
    const q = raw?.trim() ?? '';
    if (q.length < 2) return [];
    const may = (p: Permission) => can(req.auth, p);
    const text = { search: { contains: fold(q) } };
    const take = PER_KIND;
    const link = (path: string, value: string) => `${path}?q=${encodeURIComponent(value)}`;

    const [projects, works, lots, items, rules, accounts, positions, entities] = await Promise.all([
      this.prisma.project.findMany({ where: text, select: { code: true, name: true, displayName: true }, take, orderBy: [{ stage: 'asc' }, { code: 'asc' }] }),
      this.prisma.work.findMany({ where: text, select: { code: true, name: true, project: { select: PROJECT_LABEL } }, take, orderBy: [{ project: { stage: 'asc' } }, { code: 'asc' }] }),
      this.prisma.lot.findMany({ where: { OR: [{ code: { contains: q.toUpperCase() } }, { name: { contains: q, mode: 'insensitive' } }] }, select: { code: true, name: true, project: { select: PROJECT_LABEL } }, take, orderBy: [{ projectCode: 'asc' }, { sortOrder: 'asc' }] }),
      this.prisma.standardItem.findMany({ where: text, select: { code: true, name: true }, take, orderBy: { code: 'asc' } }),
      this.prisma.approvalRule.findMany({
        where: { OR: [{ code: { contains: q.toUpperCase() } }, { name: { contains: q, mode: 'insensitive' } }] },
        select: { code: true, name: true }, take, orderBy: { code: 'asc' },
      }),
      may('system.accounts') ? this.prisma.user.findMany({ where: text, select: { username: true, fullName: true }, take, orderBy: { fullName: 'asc' } }) : [],
      may('system.positions') ? this.prisma.position.findMany({ where: text, select: { code: true, title: true }, take, orderBy: { sortOrder: 'asc' } }) : [],
      may('system.entities') ? this.prisma.legalEntity.findMany({ where: text, select: { code: true, name: true }, take, orderBy: { code: 'asc' } }) : [],
    ]);

    return [
      ...projects.map((r) => ({ kind: 'Dự án', title: r.displayName ?? r.name, detail: r.displayName ? `${r.code} · ${r.name}` : r.code, href: `/tong-quan?project=${r.code}` })),
      ...works.map((r) => ({ kind: 'Công trình', title: r.name, detail: `${r.code} · ${projectName(r.project)}`, href: `/cong-trinh?project=${r.project.code}&q=${encodeURIComponent(r.code)}` })),
      ...lots.map((r) => ({ kind: 'Gói thầu', title: `${r.code} · ${r.name}`, detail: projectName(r.project), href: `/goi-thau?project=${r.project.code}` })),
      ...items.map((r) => ({ kind: 'Hạng mục chuẩn', title: r.name, detail: r.code, href: link('/hang-muc', r.code) })),
      ...rules.map((r) => ({ kind: 'Ma trận phê duyệt', title: r.name, detail: r.code, href: `/ma-tran-duyet/${r.code}` })),
      ...accounts.map((r) => ({ kind: 'Tài khoản', title: r.fullName, detail: r.username, href: link('/tai-khoan', r.username) })),
      ...positions.map((r) => ({ kind: 'Vị trí', title: r.title, detail: r.code, href: link('/vi-tri', r.code) })),
      ...entities.map((r) => ({ kind: 'Pháp nhân', title: r.name, detail: r.code, href: link('/phap-nhan', r.code) })),
    ];
  }

  /**
   * SCR-CM-12 «Kết quả tìm kiếm»: every kind the person may open, with its count and first rows; `kind` and `page`
   * page through one kind («Xem thêm»), `project` keeps project records to one project.
   */
  @Get('all')
  @UseGuards(AccessTokenGuard)
  async all(@Query() q: Record<string, string | undefined>, @Req() req: AuthedRequest) {
    const text = q.q?.trim() ?? '';
    if (text.length < 2) return { q: text, total: 0, groups: [] };
    const where = { search: { contains: fold(text) } };
    const inProject = q.project ? { projectCode: q.project } : {};
    const size = q.kind ? 20 : 5;
    const skip = q.kind ? Math.max(0, Number(q.page) || 0) * size : 0;
    const pick = (k: string) => !q.kind || q.kind === k;
    const kinds: { kind: string; ok: boolean; run: () => Promise<[number, { title: string; detail: string; href: string }[]]> }[] = [
      { kind: 'Dự án', ok: true, run: async () => Promise.all([this.prisma.project.count({ where }), this.prisma.project.findMany({ where, select: { code: true, name: true, displayName: true }, skip, take: size, orderBy: { code: 'asc' } })]).then(([n, r]) => [n, r.map((x) => ({ title: x.displayName ?? x.name, detail: x.code, href: `/tong-quan?project=${x.code}` }))]) },
      { kind: 'Văn bản dự án', ok: can(req.auth, 'pm.dossier.view', 'pm.legal', 'pm.legal.view'), run: async () => { const w = { ...where, ...inProject }; return Promise.all([this.prisma.projectDocument.count({ where: w }), this.prisma.projectDocument.findMany({ where: w, select: { id: true, code: true, number: true, summary: true, projectCode: true }, skip, take: size, orderBy: { code: 'asc' } })]).then(([n, r]) => [n, r.map((x) => ({ title: x.summary, detail: `${x.number || 'Không số'} · ${x.projectCode}`, href: `/van-ban/${x.id}?project=${x.projectCode}` }))]); } },
      { kind: 'Hợp đồng', ok: can(req.auth, 'pm.contracts.view', 'fin.view'), run: async () => { const w = { ...where, ...inProject }; return Promise.all([this.prisma.contract.count({ where: w }), this.prisma.contract.findMany({ where: w, select: { id: true, number: true, name: true, contractor: true, projectCode: true }, skip, take: size, orderBy: { number: 'asc' } })]).then(([n, r]) => [n, r.map((x) => ({ title: x.name, detail: `${x.number ?? ''} · ${x.contractor} · ${x.projectCode}`, href: `/so-hop-dong/${x.id}` }))]); } },
      { kind: 'Công văn', ok: can(req.auth, 'ops.letters', 'ops.letters.view', 'pm.dossier.view'), run: async () => { const w = { ...where, ...(q.project ? { projectCode: q.project } : {}) }; return Promise.all([this.prisma.letter.count({ where: w }), this.prisma.letter.findMany({ where: w, select: { number: true, subject: true, direction: true }, skip, take: size, orderBy: { createdAt: 'desc' } })]).then(([n, r]) => [n, r.map((x) => ({ title: x.subject, detail: `${x.direction === 'IN' ? 'Đến' : 'Đi'} · ${x.number || 'chưa có số'}`, href: `/cong-van?q=${encodeURIComponent(x.number || x.subject)}` }))]); } },
      { kind: 'Mẫu biểu', ok: true, run: async () => { const w = { ...where, status: 'APPROVED' as const }; return Promise.all([this.prisma.formTemplate.count({ where: w }), this.prisma.formTemplate.findMany({ where: w, select: { code: true, name: true, issuingCode: true }, skip, take: size, orderBy: { code: 'asc' } })]).then(([n, r]) => [n, r.map((x) => ({ title: x.name, detail: [x.code, x.issuingCode].filter(Boolean).join(' · '), href: `/mau-bieu?q=${encodeURIComponent(x.code)}` }))]); } },
      { kind: 'Chỉ tiêu Sổ tay', ok: true, run: async () => Promise.all([this.prisma.stdRequirement.count({ where }), this.prisma.stdRequirement.findMany({ where, select: { code: true, content: true, section: { select: { code: true, title: true } } }, skip, take: size, orderBy: { pageFrom: 'asc' } })]).then(([n, r]) => [n, r.map((x) => ({ title: x.content.slice(0, 160), detail: `${x.section.code}. ${x.section.title}`, href: `/tieu-chuan-cat-tuong?muc=${encodeURIComponent(x.section.code)}` }))]) },
      { kind: 'Danh mục dùng chung', ok: true, run: async () => Promise.all([this.prisma.codeItem.count({ where }), this.prisma.codeItem.findMany({ where, select: { code: true, name: true, list: { select: { mdCode: true, name: true } } }, skip, take: size, orderBy: { code: 'asc' } })]).then(([n, r]) => [n, r.map((x) => ({ title: x.name, detail: `${x.code} · ${x.list.name}`, href: `/master-data/${x.list.mdCode ?? ''}?q=${encodeURIComponent(x.code)}` }))]) },
      { kind: 'Hạng mục chuẩn', ok: true, run: async () => Promise.all([this.prisma.standardItem.count({ where }), this.prisma.standardItem.findMany({ where, select: { code: true, name: true }, skip, take: size, orderBy: { code: 'asc' } })]).then(([n, r]) => [n, r.map((x) => ({ title: x.name, detail: x.code, href: `/hang-muc?q=${encodeURIComponent(x.code)}` }))]) },
    ];
    const groups = await Promise.all(kinds.filter((k) => k.ok && pick(k.kind)).map(async (k) => { const [total, items] = await k.run(); return { kind: k.kind, total, items }; }));
    return { q: text, total: groups.reduce((n, g) => n + g.total, 0), groups: groups.filter((g) => g.total), kinds: kinds.filter((k) => k.ok).map((k) => k.kind) };
  }
}
