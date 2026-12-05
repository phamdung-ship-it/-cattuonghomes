import type { Prisma } from '../generated/prisma/client';

/** The Khối's document states (MD-08b), in the order the register lists them. */
export const DOC_STATUSES = [
  'Dự thảo', 'Đã trình', 'Đã ban hành / đã ký (chưa đến ngày hiệu lực)', 'Còn hiệu lực', 'Đã điều chỉnh (còn hiệu lực theo nội dung điều chỉnh)',
  'Bị thay thế', 'Hết hạn', 'Bị thu hồi, hủy bỏ, bãi bỏ', 'Dừng, không ban hành',
] as const;

/** How far a recorded fact can be trusted; the last three need a second look. */
export const RELIABILITY: Record<string, { label: string; warn: boolean }> = {
  VB_GOC: { label: 'Văn bản gốc', warn: false },
  DA_DOI_CHIEU: { label: 'Đã đối chiếu bản gốc', warn: false },
  CAN_CU: { label: 'Căn cứ trích dẫn', warn: false },
  BANG_TD: { label: 'Bảng theo dõi', warn: false },
  NHAP_TRUC_TIEP: { label: 'Nhập trực tiếp, chưa đối chiếu', warn: false },
  QUY_UOC_NB: { label: 'Quy ước nội bộ', warn: false },
  NGUON_THU_CAP: { label: 'Nguồn thứ cấp', warn: true },
  SUY_LUAN: { label: 'Suy luận', warn: true },
  OCR_CHUA_DUYET: { label: 'Nhận dạng chữ tự động chưa duyệt', warn: true },
};

export const COPY_KINDS: Record<string, string> = {
  BAN_GOC: 'Bản gốc', DIEN_TU_KY_SO: 'Bản điện tử ký số', BAN_CHUP: 'Bản chụp, bản scan', BAN_SAO: 'Bản sao, bản photo', CHUA_CO: 'Chưa có bản',
};

export const LINK_KINDS: Record<string, string> = {
  CONTRACT: 'Hợp đồng', PACKAGE: 'Gói thầu', ADVANCE: 'Tạm ứng, thanh toán', MILESTONE: 'Mốc dự án', REQUIRED_DOC: 'Danh mục hồ sơ phải có', DESIGN: 'Hồ sơ thiết kế', OTHER: 'Khác',
};
export const LINK_ROLES: Record<string, string> = { BANG_CHUNG: 'Bằng chứng', CHUNG_TU: 'Chứng từ', KET_QUA: 'Kết quả', THAM_KHAO: 'Tham khảo' };

/** Fields the change log names in Vietnamese, as the record page shows them. */
export const FIELD_LABELS: Record<string, string> = {
  docType: 'Loại văn bản', number: 'Số hiệu', issuedOn: 'Ngày ban hành', receivedOn: 'Ngày nhận', issuer: 'Bên ban hành', issuerTemp: 'Tên tạm',
  signerTitle: 'Chức vụ người ký', summary: 'Trích yếu', docStatus: 'Trạng thái văn bản', validFrom: 'Hiệu lực từ', validTo: 'Hiệu lực đến',
  phase: 'Giai đoạn', procedureCode: 'Thủ tục', faceValue: 'Giá trị', copyKind: 'Loại bản lưu', unsigned: 'Bản chưa ký/không dấu',
  paperLocation: 'Nơi lưu bản giấy', legalRegister: 'Thuộc sổ pháp lý', reliability: 'Độ tin cậy', note: 'Ghi chú', source: 'Nguồn',
};

/** VB-<project>-nnnnn, the register's running number; also used when Hộp nạp tài liệu files a paper here. */
export async function nextRegisterCode(prisma: Pick<Prisma.TransactionClient, 'projectDocument'>, project: string) {
  const prefix = `VB-${project}-`;
  const last = await prisma.projectDocument.findFirst({ where: { projectCode: project, code: { startsWith: prefix } }, orderBy: { code: 'desc' }, select: { code: true } });
  return `${prefix}${String((Number(last?.code.slice(prefix.length)) || 0) + 1).padStart(5, '0')}`;
}
