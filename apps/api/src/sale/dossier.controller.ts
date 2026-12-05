import { BadRequestException, Controller, Get, Inject, Param, ParseUUIDPipe, Query, Req, Res } from '@nestjs/common';
import type { Response } from 'express';
import { Need } from '../access/need';
import type { AuthedRequest } from '../auth/auth.guard';
import { PrismaService } from '../prisma.service';
import { seesPii } from './common';
import { BO_LABEL, docx, fileName, merge, placeOf, printPage, rides, tplKey, unitTemplates, withAnnex, type Bo, type Doc, type Filled, type Tpl } from './dossier';
import { dossierData, userLabel, type DossierCtx } from './dossier-data';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// The page is served on our origin and carries the Khối's own HTML: no script may run in it.
const PRINT_CSP = "default-src 'none'; img-src * data: blob:; style-src 'unsafe-inline'; font-src * data:";
/** One batch file stays printable in a browser tab. */
const MAX_BATCH = 100;
const list = (v: string | undefined) => (v ?? '').split(',').map((s) => s.trim()).filter(Boolean);
const missing = (keys: Iterable<string>) => [...new Set(keys)].map((key) => ({ key, label: userLabel(key) }));

/**
 * «In bộ hồ sơ» (their «Bộ hồ sơ theo căn»): the building templates that fit a unit and its stage, filled from our
 * records, as a print-ready page or a Word file; also many units into one file. Read with the right to see a contract.
 */
@Controller('sale/dossier')
export class SaleDossierController {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  private async unit(id: string, req: AuthedRequest, contractId?: string) {
    if (contractId && !UUID.test(contractId)) throw new BadRequestException('Mã hợp đồng không hợp lệ.');
    const data = await dossierData(this.prisma, id, { contractId, pii: seesPii(req), userName: req.auth.name });
    const u = (await this.prisma.saleUnit.findUniqueOrThrow({ where: { id }, select: { code: true, block: true, bedrooms: true } }));
    const heads = await this.prisma.salePrintTemplate.findMany({ where: { active: true, bo: { not: null } }, select: { code: true, name: true, kind: true, bo: true, scope: true, bedrooms: true } });
    const fit = unitTemplates(heads.map((h) => ({ ...h, content: '' })), placeOf(u), data.ctx.owners);
    const bodies = new Map((await this.prisma.salePrintTemplate.findMany({ where: { code: { in: fit.map((t) => t.code) } }, select: { code: true, content: true } })).map((t) => [t.code, t.content]));
    const templates: Tpl[] = fit.map((t) => ({ ...t, content: bodies.get(t.code) ?? '' }));
    return { data, templates };
  }

  private docs(data: Filled, picked: Tpl[], heading = (t: Tpl) => t.name) {
    const gaps = new Set<string>();
    const docs: Doc[] = picked.map((t) => ({ code: t.code, name: t.name, html: merge(t.content, data, gaps), heading: heading(t) }));
    return { docs, gaps };
  }

  private pick(templates: Tpl[], codes: string[], ctx: DossierCtx) {
    const chosen = codes.length ? codes.map((c) => templates.find((t) => t.code === c)).filter((t): t is Tpl => !!t) : templates.filter((t) => t.bo === ctx.stage);
    const out = withAnnex(chosen, templates.filter((t) => t.bo === 'hdmb' || t.bo === 'thue'));
    if (!out.length) throw new BadRequestException('Chưa chọn hồ sơ, hoặc mẫu không áp dụng cho căn này.');
    return out;
  }

  /** The documents of the unit's building, those of its stage ticked, each with the fields it still lacks. */
  @Get('units/:id')
  @Need('sale.view')
  async info(@Param('id', ParseUUIDPipe) id: string, @Query('contract') contract: string | undefined, @Req() req: AuthedRequest) {
    const { data, templates } = await this.unit(id, req, contract);
    return {
      unit: { id, code: data.ctx.code }, customer: data.ctx.customer, contractId: data.ctx.contractId, stage: data.ctx.stage, stageLabel: BO_LABEL[data.ctx.stage],
      sets: (Object.keys(BO_LABEL) as Bo[]).filter((b) => templates.some((t) => t.bo === b)).map((b) => ({ value: b, label: BO_LABEL[b] })),
      templates: templates.filter((t) => !rides(t, templates)).map((t) => {
        const gaps = new Set<string>();
        for (const x of withAnnex([t], templates)) merge(x.content, data, gaps);
        return { code: t.code, key: tplKey(t.code), name: t.name, kind: t.kind, bo: t.bo, boLabel: BO_LABEL[t.bo as Bo] ?? '', suggested: t.bo === data.ctx.stage, missing: missing(gaps) };
      }),
    };
  }

  @Get('units/:id/print')
  @Need('sale.view')
  async print(@Param('id', ParseUUIDPipe) id: string, @Query('codes') codes: string | undefined, @Query('contract') contract: string | undefined, @Req() req: AuthedRequest, @Res() res: Response) {
    const { data, templates } = await this.unit(id, req, contract);
    const { docs } = this.docs(data, this.pick(templates, list(codes), data.ctx));
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Content-Security-Policy', PRINT_CSP);
    res.send(printPage(`Hồ sơ ${data.ctx.code}`, docs));
  }

  @Get('units/:id/word')
  @Need('sale.view')
  async word(@Param('id', ParseUUIDPipe) id: string, @Query('codes') codes: string | undefined, @Query('contract') contract: string | undefined, @Req() req: AuthedRequest, @Res() res: Response) {
    const { data, templates } = await this.unit(id, req, contract);
    const picked = this.pick(templates, list(codes), data.ctx);
    const { docs } = this.docs(data, picked);
    const name = fileName(`${picked.length === 1 ? picked[0]!.name : 'Bo_ho_so'}_${data.ctx.code}.docx`);
    this.sendWord(res, name, docx(docs, name));
  }

  private async batch(units: string | undefined, req: AuthedRequest) {
    const ids = list(units);
    if (!ids.length || ids.some((x) => !UUID.test(x))) throw new BadRequestException('Chọn căn cần in.');
    if (ids.length > MAX_BATCH) throw new BadRequestException(`In hàng loạt tối đa ${MAX_BATCH} căn một lần.`);
    const out: { data: Filled & { ctx: DossierCtx }; templates: Tpl[] }[] = [];
    for (const id of ids) out.push(await this.unit(id, req));
    return out;
  }

  /** Per unit, the documents of its stage set (or of the set asked), narrowed to the kinds asked; annexes come along. */
  private batchPick(u: { data: Filled & { ctx: DossierCtx }; templates: Tpl[] }, bo: string | undefined, keys: string[]) {
    const set = bo && bo in BO_LABEL ? bo : u.data.ctx.stage;
    const all = u.templates.filter((t) => t.bo === set);
    return withAnnex(all.filter((t) => !keys.length || keys.includes(tplKey(t.code))), all);
  }

  /** The kinds of document the units offer and, per unit, its stage and what it still lacks. */
  @Get('batch')
  @Need('sale.view')
  async plan(@Query('units') units: string | undefined, @Query('bo') bo: string | undefined, @Query('keys') keys: string | undefined, @Req() req: AuthedRequest) {
    const rows = await this.batch(units, req);
    const kinds = new Map<string, { key: string; name: string; bo: string; boLabel: string }>();
    for (const r of rows) {
      const set = bo && bo in BO_LABEL ? bo : r.data.ctx.stage;
      const all = r.templates.filter((t) => t.bo === set);
      for (const t of all) if (!rides(t, all) && !kinds.has(tplKey(t.code))) kinds.set(tplKey(t.code), { key: tplKey(t.code), name: t.name.replace(/\s*\(tòa [^)]*\)$/i, ''), bo: t.bo!, boLabel: BO_LABEL[t.bo as Bo] ?? '' });
    }
    return {
      kinds: [...kinds.values()],
      units: rows.map((r) => {
        const picked = this.batchPick(r, bo, list(keys));
        const gaps = new Set<string>();
        for (const t of picked) merge(t.content, r.data, gaps);
        return { id: r.data.ctx.unitId, code: r.data.ctx.code, customer: r.data.ctx.customer, stage: r.data.ctx.stage, stageLabel: BO_LABEL[r.data.ctx.stage], documents: picked.length, missing: missing(gaps) };
      }),
    };
  }

  private async batchDocs(units: string | undefined, bo: string | undefined, keys: string | undefined, req: AuthedRequest) {
    const rows = await this.batch(units, req);
    const groups: Doc[][] = [];
    for (const r of rows) {
      const picked = this.batchPick(r, bo, list(keys));
      if (picked.length) groups.push(this.docs(r.data, picked, (t) => `Căn ${r.data.ctx.code} · ${t.name}`).docs);
    }
    if (!groups.length) throw new BadRequestException('Không có căn nào có hồ sơ phù hợp để in.');
    return { groups, count: groups.length };
  }

  @Get('batch/print')
  @Need('sale.view')
  async batchPrint(@Query('units') units: string | undefined, @Query('bo') bo: string | undefined, @Query('keys') keys: string | undefined, @Req() req: AuthedRequest, @Res() res: Response) {
    const { groups, count } = await this.batchDocs(units, bo, keys, req);
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Content-Security-Policy', PRINT_CSP);
    res.send(printPage(`In hàng loạt ${count} căn`, groups.flat()));
  }

  @Get('batch/word')
  @Need('sale.view')
  async batchWord(@Query('units') units: string | undefined, @Query('bo') bo: string | undefined, @Query('keys') keys: string | undefined, @Req() req: AuthedRequest, @Res() res: Response) {
    const { groups, count } = await this.batchDocs(units, bo, keys, req);
    const name = `In_hang_loat_${count}_can.docx`;
    this.sendWord(res, name, docx(groups.flat(), name, groups.map((g) => g.length)));
  }

  private sendWord(res: Response, name: string, buf: Buffer) {
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(name)}`);
    res.send(buf);
  }
}
