import { BadRequestException, Body, Controller, HttpCode, Post, Res, UseGuards } from '@nestjs/common';
import ExcelJS from 'exceljs';
import type { Response } from 'express';
import { AccessTokenGuard } from '../auth/auth.guard';

const MAX_ROWS = 20_000;
type Cell = string | number | null;

/** «1250000» → 1250000 so Excel sums it; codes with a leading zero («0451…», «08») and long digit runs stay text. */
export function cellOf(v: Cell): Cell {
  if (typeof v !== 'string') return v;
  return /^-?(0|[1-9]\d{0,14})(\.\d+)?$/.test(v) ? Number(v) : v;
}

/**
 * Every «Excel» button of the web app: the screen sends the rows it shows and gets a real .xlsx back,
 * header bold and frozen, filter on, amounts as numbers with thousands separators.
 */
@Controller('export')
export class ExportController {
  @Post('xlsx')
  @HttpCode(200)
  @UseGuards(AccessTokenGuard)
  async xlsx(@Body() dto: { name?: unknown; header?: unknown; rows?: unknown }, @Res() res: Response) {
    const header = Array.isArray(dto.header) ? dto.header.map(String) : null;
    const rows = Array.isArray(dto.rows) ? (dto.rows as unknown[]) : null;
    if (!header?.length || !rows || rows.length > MAX_ROWS || !rows.every(Array.isArray)) throw new BadRequestException('Dữ liệu xuất Excel không hợp lệ.');
    const name = String(dto.name ?? 'Du-lieu').replace(/[^\p{L}\p{N}_-]+/gu, '-').slice(0, 80) || 'Du-lieu';
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet(name.slice(0, 31));
    ws.addRow(header).font = { bold: true };
    for (const r of rows as Cell[][]) ws.addRow(r.map((c) => cellOf(c === undefined ? null : c)));
    ws.views = [{ state: 'frozen', ySplit: 1 }];
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: header.length } };
    ws.columns.forEach((col, i) => {
      const values = [header[i] ?? '', ...(rows as Cell[][]).slice(0, 500).map((r) => String(r[i] ?? ''))];
      col.width = Math.min(60, Math.max(10, ...values.map((v) => v.length + 2)));
      if ((rows as Cell[][]).some((r) => typeof cellOf(r[i] ?? null) === 'number')) col.numFmt = '#,##0.##';
    });
    const buffer = Buffer.from(await wb.xlsx.writeBuffer());
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(name)}.xlsx`);
    res.send(buffer);
  }
}
