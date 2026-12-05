import { NotFoundException } from '@nestjs/common';
import type { PrismaClient } from '../generated/prisma/client';
import { vnDay } from '../positions/positions';
import { day } from '../schedule/schedule.service';
import { maskId } from './common';
import { fmtMoney, stageOf, type Bo, type Filled, type Owners } from './dossier';

/** Labels for the «còn thiếu» list, in the words of their field catalogue (truong-du-lieu.js). */
export const LABEL: Record<string, string> = {
  ten_kh: 'Họ tên khách hàng', cccd: 'Số CCCD', ngay_cap: 'Ngày cấp CCCD', noi_cap: 'Nơi cấp CCCD', ngay_sinh: 'Ngày sinh', dia_chi: 'Địa chỉ liên hệ', thuong_tru: 'Hộ khẩu thường trú',
  dien_thoai: 'Điện thoại', email: 'Email', mst: 'Mã số thuế', mst_kh: 'Mã số thuế khách hàng', stk: 'Tài khoản ngân hàng', stk_kh: 'Tài khoản ngân hàng khách hàng', tai_khoan: 'Tài khoản ngân hàng',
  vc_ten: 'Họ tên vợ / chồng', vc_cccd: 'CCCD vợ / chồng', vc_ngay_cap: 'Ngày cấp CCCD vợ / chồng', vc_noi_cap: 'Nơi cấp CCCD vợ / chồng', dong_so_huu: 'Người đồng sở hữu',
  dsh_cccd: 'CCCD người đồng sở hữu', dsh_ngay_cap: 'Ngày cấp CCCD người đồng sở hữu', dsh_noi_cap: 'Nơi cấp CCCD người đồng sở hữu',
  ma_can: 'Mã căn', ma_can_tp: 'Mã căn (bỏ mã dự án)', ma_can6: 'Mã căn (6 ký tự cuối)', du_an: 'Tên dự án', ten_du_an: 'Tên dự án', du_an_hoa: 'Tên dự án', ma_du_an: 'Mã dự án',
  toa: 'Tòa', ten_toa: 'Tòa', toa_ky: 'Ký hiệu tòa', tang: 'Tầng', tang2: 'Tầng (2 chữ số)', can_so: 'Số căn trên tầng', can_so4: 'Số căn (4 chữ số)', so_can4: 'Số căn (4 chữ số)', so_can: 'Số căn',
  loai_can: 'Loại căn', so_pn: 'Số phòng ngủ', huong: 'Hướng', dien_tich: 'Diện tích', dt_tt: 'Diện tích thông thủy', dt_san: 'Diện tích sàn', dt_xd: 'Diện tích xây dựng',
  so_hd: 'Số hợp đồng', so_hdmb: 'Số HĐ mua bán', ngay_ky: 'Ngày ký hợp đồng', ngay_hdmb: 'Ngày ký HĐ mua bán', ngay_ky_viet: 'Ngày ký hợp đồng (bằng chữ)', ngay_viet_hdmb: 'Ngày ký HĐ mua bán (bằng chữ)',
  ngay_don: 'Ngày đơn đề nghị mua', ngay_de_nghi: 'Ngày đề nghị mua', so_vbtt: 'Số văn bản thỏa thuận sở hữu chung', ngay_vbtt: 'Ngày văn bản thỏa thuận sở hữu chung',
  so_vbtt_sc: 'Số văn bản thỏa thuận sở hữu chung', ngay_vbtt_sc: 'Ngày văn bản thỏa thuận sở hữu chung', nh_vay: 'Ngân hàng cho vay', loai_hd: 'Loại hợp đồng',
  ten_cong_ty: 'Tên công ty bên bán', cong_ty: 'Tên công ty bên bán', company: 'Tên công ty bên bán', dia_chi_cong_ty: 'Địa chỉ bên bán', sdt_cong_ty: 'Điện thoại bên bán', mst_cong_ty: 'Mã số thuế bên bán',
  stk_cong_ty: 'Tài khoản bên bán', ngan_hang_cong_ty: 'Ngân hàng bên bán', nguoi_dai_dien: 'Người đại diện bên bán', chuc_vu_dai_dien: 'Chức vụ người đại diện', giay_uy_quyen: 'Giấy ủy quyền',
  chu_dau_tu: 'Chủ đầu tư',
  don_gia: 'Đơn giá nền', gia_truoc_thue: 'Giá trước thuế', vat_pct: 'Thuế suất VAT', thue_vat: 'Thuế VAT', gia_sau_thue: 'Giá sau thuế', gia_ban: 'Giá bán căn hộ', phi_bao_tri: 'Phí bảo trì',
  tong_gia: 'Tổng giá căn hộ', tong_gia_tri: 'Tổng giá trị hợp đồng', gia_tri_hdmb: 'Giá trị HĐ mua bán', gia_tri: 'Giá trị hợp đồng', giam_gia: 'Giảm giá',
  tien_sh_chung: 'Tiền sở hữu chung', tien_s_chung: 'Tiền sở hữu chung', tien_bhcn: 'Tiền bảo hiểm cháy nổ', gia_tri_ht: 'Giá trị hoàn thiện', gia_tri_hoan_thien: 'Giá trị hoàn thiện',
  da_thu: 'Số tiền đã thu', da_tt: 'Số tiền đã thanh toán HĐMB', con_lai: 'Số tiền còn lại',
  dot: 'Đợt thu tiền', ten_dot: 'Tên đợt thu tiền', phai_nop: 'Số tiền phải nộp', da_nop: 'Số tiền đã nộp', con_nop: 'Số tiền còn phải nộp', tong_phai_nop: 'Tổng số tiền phải nộp', con_tong: 'Tổng số tiền còn phải nộp',
  luy_ke_dot_tb: 'Số tiền phải nộp đến hết đợt đang thông báo', con_no_dot_tb: 'Số tiền còn phải nộp đến hết đợt đang thông báo',
  tu_ngay_nop: 'Thời gian nộp tiền: từ ngày', den_ngay_nop: 'Thời gian nộp tiền: đến ngày',
  phai_nop_bg: 'Tổng phải nộp đến bàn giao', con_tien_nha_bg: 'Tiền nhà còn phải nộp (bàn giao)', con_bao_tri_bg: 'Phí bảo trì còn phải nộp', con_hoan_thien_bg: 'Tiền hoàn thiện còn phải nộp',
  con_nop_bg: 'Tổng còn phải nộp (bàn giao)', da_nop_bg: 'Tổng số tiền khách đã nộp (bàn giao)', tong_con_bg: 'Tổng còn phải nộp gồm bảo hiểm cháy nổ',
  so_hdtt: 'Số HĐ thỏa thuận hoàn thiện', so_hd_ht: 'Số HĐ hoàn thiện', ngay_hdtt: 'Ngày ký HĐ thỏa thuận hoàn thiện', ngay_viet_hdtt: 'Ngày ký HĐ thỏa thuận hoàn thiện (bằng chữ)',
  so_hdt: 'Số HĐ thuê', ngay_hdt: 'Ngày ký HĐ thuê', thue_tu_ngay: 'Ngày bắt đầu thuê', thue_den_ngay: 'Ngày kết thúc thuê', ngay_giao_thue: 'Ngày giao nhận nhà thuê', thoi_han_thue: 'Thời hạn thuê (tháng)',
  ngay_bat_dau: 'Ngày bắt đầu thuê', ngay_ket_thuc: 'Ngày kết thúc thuê', tien_thue: 'Tiền thuê/tháng', gia_thue: 'Tiền thuê/tháng', tien_coc_thue: 'Tiền đặt cọc thuê', dat_coc: 'Tiền đặt cọc',
  tl_thue_phai: 'Tiền thuê phải thanh toán', tl_thue_da: 'Tiền thuê đã thanh toán', tl_thue_hoan: 'Tiền thuê hoàn trả', tl_coc_hoan: 'Tiền cọc hoàn trả',
  ngay_bg: 'Ngày bàn giao căn hộ', ngay_bg_tb: 'Ngày bàn giao (thông báo bàn giao)', so_tb_bg: 'Số thông báo bàn giao', ngay_tb_bg: 'Ngày thông báo bàn giao', han_nop_bg: 'Hạn nộp tiền bàn giao',
  so_gcn: 'Số Giấy chứng nhận', sh_so_gcn: 'Số Giấy chứng nhận', sh_ngay_cap_so: 'Ngày cấp Giấy chứng nhận', ngay_cap_gcn_can: 'Ngày cấp Giấy chứng nhận',
  sh_ten: 'Sổ hồng — người đứng tên', sh_danh_xung: 'Sổ hồng — Ông / Bà', sh_ngay_sinh: 'Sổ hồng — ngày sinh', sh_cccd: 'Sổ hồng — số CCCD', sh_ngay_cap: 'Sổ hồng — ngày cấp CCCD',
  sh_noi_cap: 'Sổ hồng — nơi cấp CCCD', sh_dia_chi: 'Sổ hồng — địa chỉ thường trú', sh_dien_thoai: 'Sổ hồng — điện thoại', sh_so_nguoi: 'Sổ hồng — số người đứng tên',
  sh_vc_quan_he: 'Sổ hồng — Vợ / Chồng', sh_vc_ten: 'Sổ hồng — họ tên vợ / chồng', sh_vc_ngay_sinh: 'Sổ hồng — ngày sinh vợ / chồng', sh_vc_cccd: 'Sổ hồng — CCCD vợ / chồng',
  sh_vc_ngay_cap: 'Sổ hồng — ngày cấp CCCD vợ / chồng', sh_vc_noi_cap: 'Sổ hồng — nơi cấp CCCD vợ / chồng', sh_vc_dia_chi: 'Sổ hồng — thường trú vợ / chồng', sh_cung_khau: 'Sổ hồng — cùng / khác khẩu',
  sh_con_can: 'Công nợ HĐMB còn phải thu', sh_tong_nop: 'Tổng số tiền còn phải nộp khi nhận sổ', lptb_gia_tri: 'Giá trị nhà tính lệ phí trước bạ', lptb_tien: 'Số tiền lệ phí trước bạ',
  ban_ve_can: 'Bản vẽ căn hộ', ban_ve_tang: 'Bản vẽ mặt bằng tầng',
  ngay: 'Ngày in', ngay_viet: 'Ngày in (bằng chữ)', ngay_in: 'Ngày in', ngay_in_viet: 'Ngày in (bằng chữ)', dd: 'Ngày', mm: 'Tháng', yyyy: 'Năm', nguoi_in: 'Người in', nguoi_lap: 'Người lập',
  ky_hieu: 'Ký hiệu căn',
};
/** Fields of papers we keep no record of (the loan contract, finishing payments): labelled, never filled. */
const NOT_HELD_LABEL: Record<string, string> = {
  so_hdv: 'Số HĐ vay', ngay_hdv: 'Ngày ký HĐ vay', ngay_viet_hdv: 'Ngày ký HĐ vay (bằng chữ)', tien_vay: 'Số tiền vay', thoi_han_vay: 'Thời hạn vay', vay_da_nhan: 'Số tiền khách đã cho vay',
  so_pl_vay: 'Số phụ lục HĐ vay', so_pl_gh: 'Số phụ lục gia hạn HĐ vay', ngay_dao_han: 'Ngày đáo hạn HĐ vay', vay_lai_tong: 'Tổng tiền lãi HĐ vay', vay_goc_con: 'Tiền gốc còn phải trả',
  vay_dot1: 'Giải ngân đợt 1 (HĐ vay)', vay_dot2: 'Giải ngân đợt 2 (HĐ vay)', vay_dot3: 'Giải ngân đợt 3 (HĐ vay)', vay_dot4: 'Giải ngân đợt 4 (HĐ vay)',
  da_thu_ht: 'Số tiền đã thu HĐ hoàn thiện', da_tt_ht: 'Số tiền đã thanh toán HĐ hoàn thiện',
};
/** Their fields of documents we do not hold at all (loan contract, GCN batch notice, pink-book file), named for the «còn thiếu» list. */
const NOT_HELD = /^(sh_bb_|sh_lptb_|sh_tb_|tb_gcn|gcn_|dc_|to_ban_do|thua_dat|dt_thua|dia_chi_thua|hinh_thuc_sd|muc_dich_sd|thoi_han_sd|nguon_goc_sd|nam_xd|ket_cau|so_tang_|dia_diem_bg_gcn|gio_lam_viec|giay_to_mang|lien_he|dot_gcn|tien_dot_gcn|han_dot_gcn|ngay_bg_gcn|tb_)/;
/** A placeholder our records can fill: a catalogue field, a schedule round, or the words / upper case of one. */
export const fillable = (k: string): boolean => k in LABEL || /^tt\d?_(dot|pct|han|ten)\d$/.test(k) || (/_(chu|hoa)$/.test(k) && fillable(k.replace(/_(chu|hoa)$/, '')));
export const labelOf = (k: string) => LABEL[k] ?? NOT_HELD_LABEL[k] ?? (/^tt\d?_dot(\d)$/.test(k) ? `Số tiền đợt ${/(\d)$/.exec(k)![1]}` : /^tt\d?_pct(\d)$/.test(k) ? `Tỷ lệ đợt ${/(\d)$/.exec(k)![1]}` : NOT_HELD.test(k) ? `${k} (hệ thống chưa lưu)` : k);
/** The label a user can read, or null for a field only their app knew by code (counted, not listed, on screen). */
export const userLabel = (k: string) => { const l = labelOf(k); return l === k || l.endsWith('(hệ thống chưa lưu)') ? null : l; };

const MONEY = new Set(['don_gia', 'gia_truoc_thue', 'thue_vat', 'gia_sau_thue', 'gia_ban', 'phi_bao_tri', 'tong_gia', 'tong_gia_tri', 'gia_tri_hdmb', 'gia_tri', 'giam_gia', 'tien_sh_chung', 'tien_s_chung',
  'tien_bhcn', 'gia_tri_ht', 'gia_tri_hoan_thien', 'da_thu', 'da_tt', 'con_lai', 'phai_nop', 'da_nop', 'con_nop', 'tong_phai_nop', 'con_tong', 'luy_ke_dot_tb', 'con_no_dot_tb', 'phai_nop_bg', 'con_tien_nha_bg',
  'con_bao_tri_bg', 'con_hoan_thien_bg', 'con_nop_bg', 'da_nop_bg', 'tong_con_bg', 'tien_thue', 'gia_thue', 'tien_coc_thue', 'dat_coc', 'tl_thue_phai', 'tl_thue_da', 'tl_thue_hoan', 'tl_coc_hoan', 'sh_con_can', 'sh_tong_nop',
  'lptb_gia_tri', 'lptb_tien']);

const n = (v: { toString(): string } | null | undefined) => (v === null || v === undefined ? null : Number(v));
const dmy = (d: Date | string | null | undefined) => { const s = d instanceof Date ? day(d) : d; return s ? `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}` : ''; };
const written = (d: Date | string | null | undefined) => { const s = dmy(d); if (!s) return ''; const [dd, mm, yy] = s.split('/'); return `ngày ${dd} tháng ${mm} năm ${yy}`; };
const addDays = (d: Date, k: number) => new Date(d.getTime() + k * 864e5);
const months = (from: Date, to: Date) => Math.round((to.getTime() - from.getTime()) / (864e5 * 30.44));
const LIVE = (s: string) => !['LIQUIDATED', 'CANCELLED'].includes(s);
/** A notice's late window: their app gives the buyer the due date plus 10 days. */
const PAY_GRACE_DAYS = 10;

export interface DossierCtx { unitId: string; code: string; contractId: string | null; customer: string | null; stage: Bo; owners: Owners }

/**
 * The field values of one unit (their hsData), from our records only: the unit, the sale contract picked (or the live
 * one), its buyer and co-owner, schedule and payments, the finishing contract, the lease, handover and pink book.
 * A field we cannot fill stays empty, so the merge prints dots and reports it.
 */
export async function dossierData(db: PrismaClient, unitId: string, opts: { contractId?: string | null; pii: boolean; userName: string }): Promise<Filled & { ctx: DossierCtx }> {
  const u = await db.saleUnit.findUnique({ where: { id: unitId }, include: { project: { select: { name: true } } } });
  if (!u) throw new NotFoundException('Không tìm thấy căn.');
  const contracts = await db.saleContract.findMany({
    where: { unitId }, orderBy: { createdAt: 'desc' },
    include: { customer: true, booking: { select: { createdAt: true } }, installments: { orderBy: { no: 'asc' } }, handover: true },
  });
  const c = opts.contractId ? contracts.find((x) => x.id === opts.contractId) : contracts.find((x) => LIVE(x.status)) ?? contracts[0];
  if (opts.contractId && !c) throw new NotFoundException('Hợp đồng không thuộc căn này.');
  const booking = c ? null : await db.saleBooking.findFirst({ where: { unitId, status: { in: ['HELD', 'DEPOSITED', 'PENDING_APPROVAL'] } }, orderBy: { createdAt: 'desc' }, include: { customer: true } });
  const finish = c ? await db.saleFinishContract.findFirst({ where: { contractId: c.id, status: { not: 'CANCELLED' } }, orderBy: { createdAt: 'desc' } }) : null;
  const leaseLine = await db.saleLeaseLine.findFirst({ where: { unitId }, orderBy: { lease: { fromOn: 'desc' } }, include: { lease: true } });
  const lease = leaseLine?.lease ?? null;
  const periods = lease ? await db.saleLeasePeriod.findMany({ where: { leaseId: lease.id }, orderBy: { no: 'asc' } }) : [];
  const title = await db.saleTitle.findFirst({ where: { OR: [{ unitId }, { projectCode: u.projectCode, unitCode: u.code }] } });
  const notice = await db.saleHandoverNotice.findFirst({ where: { projectCode: u.projectCode, block: u.block, kind: 'HANDOVER', issuedOn: { not: null }, cancelledAt: null }, orderBy: { issuedOn: 'desc' } });
  const k = c?.customer ?? booking?.customer ?? null;
  const t = (c?.terms ?? {}) as Record<string, string | number | boolean | undefined>;
  const str = (v: unknown) => (v === null || v === undefined ? '' : String(v));
  const P = (v: string) => (v && !opts.pii ? maskId(v) : v);

  const S: Record<string, string> = {};
  const N: Record<string, number | null> = {};
  const set = (o: Record<string, string>) => Object.assign(S, o);

  const last4 = /(\d{4})$/.exec(u.code)?.[1] ?? '';
  const floor = u.floor !== null ? String(u.floor).padStart(2, '0') : last4.slice(0, 2);
  set({
    ma_can: u.code, ma_can_tp: u.code.replace(/^[^-]+-/, ''), ma_can6: u.code.slice(-6), ky_hieu: u.code.slice(-2), du_an: u.project.name, ten_du_an: u.project.name, ma_du_an: u.code.split('-')[0] ?? '',
    toa: u.block, ten_toa: u.block, toa_ky: u.block ? `-${u.block}` : '', tang: floor, tang2: floor, can_so: last4.slice(2), so_can: last4.slice(2), can_so4: last4, so_can4: last4,
    loai_can: u.kind, so_pn: str(u.bedrooms), huong: u.doorDir && u.balconyDir ? `${u.doorDir}-${u.balconyDir}` : u.direction,
  });

  if (k) {
    set({
      ten_kh: k.name, cccd: P(k.idNo), ngay_cap: dmy(k.idIssuedOn), noi_cap: k.idIssuedBy, ngay_sinh: dmy(k.birthDate), dia_chi: k.address, thuong_tru: str(t.permanentAddress) || k.address,
      dien_thoai: k.phone, email: k.email, mst: P(k.taxCode || k.idNo), mst_kh: P(k.taxCode || k.idNo), stk: P(k.bankAccount), stk_kh: P(k.bankAccount), tai_khoan: P(k.bankAccount),
    });
  } else if (lease) {
    set({ ten_kh: lease.tenantName, cccd: P(lease.tenantIdNo), dien_thoai: lease.tenantPhone, dia_chi: lease.tenantAddress, thuong_tru: lease.tenantAddress });
  }
  if (c) {
    set({
      vc_ten: str(t.coName), vc_cccd: P(str(t.coIdNo)), vc_ngay_cap: dmy(str(t.coIdOn)), vc_noi_cap: str(t.coIdBy),
      dong_so_huu: str(t.coName), dsh_cccd: P(str(t.coIdNo)), dsh_ngay_cap: dmy(str(t.coIdOn)), dsh_noi_cap: str(t.coIdBy),
      so_hd: c.contractNo ?? '', so_hdmb: c.contractNo ?? '', ngay_ky: dmy(c.signedOn), ngay_hdmb: dmy(c.signedOn), ngay_ky_viet: written(c.signedOn), ngay_viet_hdmb: written(c.signedOn),
      ngay_don: dmy(str(t.requestOn) || c.booking?.createdAt.toISOString()), ngay_de_nghi: dmy(str(t.requestOn) || c.booking?.createdAt.toISOString()),
      so_vbtt: str(t.jointDocNo), so_vbtt_sc: str(t.jointDocNo), ngay_vbtt: dmy(str(t.jointDocOn)), ngay_vbtt_sc: dmy(str(t.jointDocOn)), nh_vay: c.loanBank, loai_hd: 'Hợp đồng mua bán',
      ten_cong_ty: str(t.sellerName), cong_ty: str(t.sellerName), company: str(t.sellerName), chu_dau_tu: str(t.sellerName), dia_chi_cong_ty: str(t.sellerAddress), sdt_cong_ty: str(t.sellerPhone),
      mst_cong_ty: str(t.sellerTaxCode), stk_cong_ty: str(t.sellerBankAccount), ngan_hang_cong_ty: str(t.sellerBank), nguoi_dai_dien: str(t.sellerRep), chuc_vu_dai_dien: str(t.sellerRepTitle), giay_uy_quyen: str(t.sellerProxyNo),
    });
    S.cong_ty_hoa = S.cong_ty!.toUpperCase();
  }

  // The price as the contract prints it: before VAT net of discounts, VAT, after tax; maintenance and finishing are separate amounts.
  N.dt_tt = n(t.areaNet as number) ?? n(u.floorArea);
  N.dt_san = N.dt_xd = n(t.areaFloor as number) ?? n(u.landArea);
  S.dien_tich = N.dt_tt !== null ? String(N.dt_tt) : '';
  N.don_gia = n(t.basePricePerM2 as number) ?? n(u.basePrice);
  N.vat_pct = n(u.vatPct);
  N.phi_bao_tri = n(t.maintFee as number) ?? n(u.maintFee);
  N.tien_sh_chung = N.tien_s_chung = n(t.commonArea as number);
  N.tien_bhcn = n(t.fireInsurance as number);
  N.gia_tri_ht = N.gia_tri_hoan_thien = n(finish?.value) ?? n(t.finishValue as number) ?? null;
  if (c) {
    N.gia_truoc_thue = Number(c.price) - Number(c.discount);
    N.thue_vat = Number(c.vatAmount);
    N.giam_gia = Number(c.discount);
    N.gia_sau_thue = N.gia_ban = Number(c.total);
    N.tong_gia = N.tong_gia_tri = N.gia_tri_hdmb = N.gia_tri = N.gia_ban + (N.phi_bao_tri ?? 0);
  }

  const inst = c?.installments ?? [];
  const paid = inst.reduce((s, i) => s + Number(i.paidAmount), 0);
  if (c) { N.da_thu = N.da_tt = paid; N.con_lai = Math.max(0, (N.gia_ban ?? 0) - paid); }
  const K = inst.length;
  inst.forEach((i, j) => {
    const no = j + 1;
    N[`tt_dot${no}`] = N[`tt${K}_dot${no}`] = Number(i.amount);
    S[`tt_pct${no}`] = S[`tt${K}_pct${no}`] = i.percent !== null ? String(Number(i.percent)) : '';
    S[`tt_han${no}`] = dmy(i.dueOn);
    S[`tt_ten${no}`] = i.title;
  });
  if (K) {
    // The round being collected: the first whose running total passes what has been paid.
    let cum = 0;
    let cur = inst[K - 1]!;
    for (const i of inst) { cum += Number(i.amount); if (cum > paid + 0.5) { cur = i; break; } }
    const upto = inst.filter((i) => i.no <= cur.no).reduce((s, i) => s + Number(i.amount), 0);
    const total = inst.reduce((s, i) => s + Number(i.amount), 0);
    Object.assign(N, { phai_nop: upto, da_nop: paid, con_nop: Math.max(0, upto - paid), tong_phai_nop: total, con_tong: Math.max(0, total - paid), luy_ke_dot_tb: upto, con_no_dot_tb: Math.max(0, upto - paid) });
    set({ dot: String(cur.no), ten_dot: cur.title, tu_ngay_nop: dmy(cur.dueOn), den_ngay_nop: dmy(addDays(cur.dueOn, PAY_GRACE_DAYS)) });
    const bgI = inst.findIndex((i) => /bàn giao|nhận nhà/i.test(i.title));
    const house = (bgI >= 0 ? inst.slice(0, bgI + 1) : inst).reduce((s, i) => s + Number(i.amount), 0);
    const maint = N.phi_bao_tri ?? 0, fin = N.gia_tri_ht ?? 0;
    N.con_tien_nha_bg = Math.max(0, house - paid);
    N.con_bao_tri_bg = Math.max(0, maint - Math.max(0, paid - house));
    N.con_hoan_thien_bg = fin;
    N.phai_nop_bg = house + maint + fin;
    N.con_nop_bg = N.con_tien_nha_bg + N.con_bao_tri_bg + N.con_hoan_thien_bg;
    N.da_nop_bg = paid;
    N.tong_con_bg = N.con_nop_bg + (N.tien_bhcn ?? 0);
  }

  if (finish) set({ so_hdtt: finish.contractNo ?? '', so_hd_ht: finish.contractNo ?? '', ngay_hdtt: dmy(finish.signedOn), ngay_viet_hdtt: written(finish.signedOn) });

  if (lease && leaseLine) {
    const today = vnDay(new Date());
    set({
      so_hdt: lease.code, ngay_hdt: dmy(lease.signedOn), thue_tu_ngay: dmy(lease.fromOn), ngay_bat_dau: dmy(lease.fromOn), thue_den_ngay: dmy(lease.toOn), ngay_ket_thuc: dmy(lease.toOn),
      ngay_giao_thue: dmy(str((lease.handover as { on?: string } | null)?.on) || lease.fromOn.toISOString()), thoi_han_thue: lease.toOn ? String(months(lease.fromOn, lease.toOn)) : '',
    });
    N.tien_thue = N.gia_thue = Number(leaseLine.rent);
    N.tien_coc_thue = N.dat_coc = N.tl_coc_hoan = Number(leaseLine.deposit);
    N.tl_thue_phai = periods.filter((p) => day(p.dueOn)! <= today).reduce((s, p) => s + Number(p.amount), 0);
    N.tl_thue_da = periods.reduce((s, p) => s + Number(p.paidAmount), 0);
    N.tl_thue_hoan = Math.max(0, N.tl_thue_da - N.tl_thue_phai);
  }

  const ho = c?.handover ?? null;
  set({ ngay_bg: dmy(ho?.handedOn), ngay_bg_tb: dmy(ho?.plannedOn ?? notice?.fromOn), so_tb_bg: notice?.docNo || notice?.code || '', ngay_tb_bg: dmy(notice?.issuedOn), han_nop_bg: dmy(notice?.toOn) });

  // Pink book: the buyer and the co-owner of the contract stand on it; we keep no separate pink-book owner file.
  const couple = !!S.vc_ten;
  const name = S.ten_kh ?? '';
  const madam = /\bth[iị]\b/i.test(name);
  set({
    sh_so_nguoi: name ? String(couple ? 2 : 1) : '', sh_ten: name, sh_danh_xung: name ? (madam ? 'Bà' : 'Ông') : '', sh_ngay_sinh: S.ngay_sinh ?? '', sh_cccd: S.cccd ?? '', sh_ngay_cap: S.ngay_cap ?? '',
    sh_noi_cap: S.noi_cap ?? '', sh_dia_chi: S.thuong_tru ?? '', sh_dien_thoai: S.dien_thoai ?? '',
    sh_vc_quan_he: couple ? (madam ? 'Chồng' : 'Vợ') : '', sh_vc_ten: couple ? S.vc_ten! : '', sh_vc_cccd: couple ? S.vc_cccd! : '', sh_vc_ngay_cap: couple ? S.vc_ngay_cap! : '',
    sh_vc_noi_cap: couple ? S.vc_noi_cap! : '', sh_vc_dia_chi: couple ? S.thuong_tru ?? '' : '', sh_cung_khau: couple ? 'cùng khẩu' : '',
    so_gcn: title?.issueNo ?? '', sh_so_gcn: title?.issueNo ?? '', sh_ngay_cap_so: dmy(title?.issuedOn), ngay_cap_gcn_can: dmy(title?.issuedOn),
  });
  N.lptb_gia_tri = N.gia_sau_thue ?? null;
  N.lptb_tien = N.lptb_gia_tri !== null ? Math.round((N.lptb_gia_tri * 0.5) / 100) : null;
  if (c) { N.sh_con_can = Math.max(0, (N.gia_tri_hdmb ?? 0) - paid); N.sh_tong_nop = N.sh_con_can; }

  const drawings = await db.salePrintTemplate.findMany({ where: { kind: 'ban_ve', active: true, code: { startsWith: `${u.code.split('-')[0]}-${u.block}-BV-`, mode: 'insensitive' } }, select: { code: true, content: true } });
  const fl = u.floor ?? Number(last4.slice(0, 2));
  const pos = last4.slice(2);
  const head = `${u.code.split('-')[0]}-${u.block}`.toUpperCase();
  const fits = (html: string) => { const m = /data-floors="(\d+)-(\d+)"/.exec(html); return !m || (fl >= Number(m[1]) && fl <= Number(m[2])); };
  const drawing = (suffix: string) => (drawings.find((d) => d.code.toUpperCase() === `${head}-BV-T${fl}-${suffix}`) ?? drawings.find((d) => d.code.toUpperCase() === `${head}-BV-${suffix}` && fits(d.content)))?.content ?? '';
  set({ ban_ve_can: drawing(pos), ban_ve_tang: drawing('TANG') });

  const today = vnDay(new Date());
  set({ ngay: dmy(today), ngay_in: dmy(today), ngay_viet: written(today), ngay_in_viet: written(today), dd: today.slice(8, 10), mm: today.slice(5, 7), yyyy: today.slice(0, 4), nguoi_in: opts.userName, nguoi_lap: opts.userName });

  for (const [key, v] of Object.entries(N)) {
    if (key in S) continue;
    S[key] = v === null ? '' : MONEY.has(key) || /^tt\d?_dot\d$/.test(key) ? fmtMoney(v) : String(v);
  }
  // Every catalogue field is known, empty when we have no value, so the merge reports it instead of leaving `{key}`.
  for (const key of Object.keys(LABEL)) S[key] ??= '';

  const loan = c?.loanStatus === 'YES' ? (/chính sách|nhcs/i.test(c.loanBank) ? 'nhcs' : 'bank') : c?.loanStatus === 'NO' ? 'none' : null;
  const stage = stageOf({ spa: !!c && c.status !== 'CANCELLED', handedOver: !!ho?.handedOn, titled: !!title?.issuedOn || !!title?.submittedOn, finish: !!finish, lease: !!lease });
  return {
    map: S, nums: N,
    ctx: { unitId, code: u.code, contractId: c?.id ?? null, customer: S.ten_kh || null, stage, owners: { count: couple ? 2 : 1, apartBooks: false, loan } },
  };
}

