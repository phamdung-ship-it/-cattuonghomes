/** MD-10 package types of the Khối's catalogue, with the group they fall in (Tư vấn / Xây dựng). */
export const PACKAGE_TYPES: Record<string, { name: string; group: 'TU_VAN' | 'XAY_DUNG' }> = {
  'LGT-TV': { name: 'Tư vấn', group: 'TU_VAN' },
  'LGT-DV': { name: 'Dịch vụ phi tư vấn (tổ chức thực hiện BTHT, bảo hiểm, kiểm toán…)', group: 'TU_VAN' },
  'LGT-XL': { name: 'Xây lắp', group: 'XAY_DUNG' },
  'LGT-TB': { name: 'Thiết bị, mua sắm hàng hóa', group: 'XAY_DUNG' },
  'LGT-HH': { name: 'Hỗn hợp', group: 'XAY_DUNG' },
  'LGT-EPC': { name: 'EPC (thiết kế – cung cấp thiết bị – thi công)', group: 'XAY_DUNG' },
};

/** L25 02/12: the consultancy headings the QLDA head files consultancy packages under, in the project's order of work. */
export const CONSULT_KINDS: Record<string, string> = {
  QUY_HOACH: 'Tư vấn quy hoạch', KS_DIA_HINH: 'Tư vấn khảo sát địa hình', KS_DIA_CHAT: 'Tư vấn khảo sát địa chất', NCKT_TKCS: 'Tư vấn lập báo cáo NCKT, TKCS',
  DTM: 'Tư vấn ĐTM', THAM_TRA_TKCS: 'Tư vấn thẩm tra TKCS', THAM_DINH_TKCS: 'Tư vấn thẩm định TKCS', TK_BVTC: 'Tư vấn thiết kế bản vẽ thi công',
  THAM_TRA_BVTC: 'Tư vấn thẩm tra TK BVTC', THAM_DINH_BVTC: 'Tư vấn thẩm định TK BVTC', THAM_TRA_DU_TOAN: 'Tư vấn thẩm tra dự toán, TMĐT',
  GIAM_SAT: 'Tư vấn giám sát', QLDA: 'Tư vấn quản lý dự án', KHAC: 'Tư vấn khác',
};

/** Selection methods of the internal rules; all four are «Được chọn» (BR-405). */
export const SELECTION_METHODS: Record<string, string> = {
  'HTLC-CDT': 'Chỉ định thầu theo quy chế nội bộ',
  'HTLC-CGCT': 'Chào giá cạnh tranh theo quy chế nội bộ',
  'HTLC-DTRR': 'Đấu thầu rộng rãi theo quy chế nội bộ',
  'HTLC-TTH': 'Tự thực hiện',
};

export const PACKAGE_STATUS = { PLANNED: 'Chưa lựa chọn', SELECTING: 'Đang lựa chọn nhà thầu', AWARDED: 'Đã có kết quả', SIGNED: 'Đã ký hợp đồng', CANCELLED: 'Đã hủy', MERGED: 'Đã gộp, tách' } as const;
