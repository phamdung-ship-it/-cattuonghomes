/** Banks in Vietnam by the short name people write, offered while typing a bank so one bank is spelled one way. */
export const BANKS = [
  'Agribank', 'BIDV', 'Vietcombank', 'VietinBank', 'Techcombank', 'MB', 'ACB', 'VPBank', 'TPBank', 'Sacombank', 'HDBank', 'SHB',
  'VIB', 'MSB', 'OCB', 'SeABank', 'LPBank', 'Eximbank', 'Nam A Bank', 'Bac A Bank', 'ABBANK', 'VietABank', 'PVcomBank', 'NCB',
  'Kienlongbank', 'BaoViet Bank', 'Saigonbank', 'PGBank', 'VietBank', 'BVBank', 'CBBank', 'GPBank', 'OceanBank', 'Shinhan Bank',
  'Woori Bank', 'HSBC', 'Standard Chartered', 'UOB', 'Public Bank', 'Ngân hàng Chính sách xã hội', 'Ngân hàng Phát triển Việt Nam',
];

/** Who issues an ID card: the national police since 07/2024, the records police department before, a province for old ID cards. */
export const ID_ISSUERS = [
  'Bộ Công an', 'Cục Cảnh sát quản lý hành chính về trật tự xã hội', 'Công an tỉnh Bắc Ninh', 'Công an thành phố Hà Nội',
  'Công an tỉnh Bắc Giang', 'Công an tỉnh Hải Dương', 'Công an tỉnh Hưng Yên', 'Công an tỉnh Thái Nguyên', 'Công an tỉnh Vĩnh Phúc',
];

export const BANK_OPTIONS = BANKS.map((b) => ({ value: b, label: b }));
