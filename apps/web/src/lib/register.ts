import type { Option, Tone } from '@home/ui';

export type Approval = 'DRAFT' | 'PENDING' | 'APPROVED' | 'RETURNED' | 'CANCELLED';
export const APPROVAL: Record<Approval, { label: string; tone: Tone }> = {
  DRAFT: { label: 'Nháp', tone: 'neutral' }, PENDING: { label: 'Chờ kiểm tra', tone: 'warning' }, APPROVED: { label: 'Đã duyệt', tone: 'success' },
  RETURNED: { label: 'Trả lại', tone: 'danger' }, CANCELLED: { label: 'Đã hủy', tone: 'neutral' },
};
export const RELIABILITY: Record<string, { label: string; warn: boolean }> = {
  VB_GOC: { label: 'Văn bản gốc', warn: false }, DA_DOI_CHIEU: { label: 'Đã đối chiếu bản gốc', warn: false }, CAN_CU: { label: 'Căn cứ trích dẫn', warn: false },
  BANG_TD: { label: 'Bảng theo dõi', warn: false }, NHAP_TRUC_TIEP: { label: 'Nhập trực tiếp, chưa đối chiếu', warn: false }, QUY_UOC_NB: { label: 'Quy ước nội bộ', warn: false },
  NGUON_THU_CAP: { label: 'Nguồn thứ cấp', warn: true }, SUY_LUAN: { label: 'Suy luận', warn: true }, OCR_CHUA_DUYET: { label: 'Nhận dạng chữ tự động chưa duyệt', warn: true },
};
export const DOC_STATUSES = [
  'Dự thảo', 'Đã trình', 'Đã ban hành / đã ký (chưa đến ngày hiệu lực)', 'Còn hiệu lực', 'Đã điều chỉnh (còn hiệu lực theo nội dung điều chỉnh)',
  'Bị thay thế', 'Hết hạn', 'Bị thu hồi, hủy bỏ, bãi bỏ', 'Dừng, không ban hành',
];
export const COPY_KINDS: Option[] = [
  { value: 'BAN_GOC', label: 'Bản gốc' }, { value: 'DIEN_TU_KY_SO', label: 'Bản điện tử ký số' }, { value: 'BAN_CHUP', label: 'Bản chụp, bản scan' },
  { value: 'BAN_SAO', label: 'Bản sao, bản photo' }, { value: 'CHUA_CO', label: 'Chưa có bản' },
];
export const LINK_KINDS: Option[] = [
  { value: 'CONTRACT', label: 'Hợp đồng' }, { value: 'PACKAGE', label: 'Gói thầu' }, { value: 'ADVANCE', label: 'Tạm ứng, thanh toán' }, { value: 'MILESTONE', label: 'Mốc dự án' },
  { value: 'REQUIRED_DOC', label: 'Danh mục hồ sơ phải có' }, { value: 'DESIGN', label: 'Hồ sơ thiết kế' }, { value: 'OTHER', label: 'Khác' },
];
export const LINK_ROLES: Option[] = [{ value: 'BANG_CHUNG', label: 'Bằng chứng' }, { value: 'CHUNG_TU', label: 'Chứng từ' }, { value: 'KET_QUA', label: 'Kết quả' }, { value: 'THAM_KHAO', label: 'Tham khảo' }];
export const labelOf = (o: Option[], v: string) => o.find((x) => x.value === v)?.label ?? v;

export interface DocRow {
  id: string; code: string; version: number; current: boolean; number: string; issuedOn: string | null; createdAt: string; docType: string; docTypeName: string;
  issuer: string; issuerTemp: boolean; summary: string; faceValue?: number | null; docStatus: string; phase: string | null; hasFile: boolean; sourceFile: string;
  unsigned: boolean; legalRegister: boolean; expiredBasis: boolean; reliability: string; approval: Approval;
  validFrom?: string | null; validTo?: string | null; copyKind?: string; paperLocation?: string; requiredLines?: string[]; indexStatus?: string | null;
}
