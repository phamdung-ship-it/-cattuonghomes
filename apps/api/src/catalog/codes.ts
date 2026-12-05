/** What every screen shows to say which project a row belongs to. */
export const PROJECT_LABEL = { code: true, name: true, displayName: true, stage: true } as const;
export const projectName = (p: { name: string; displayName: string | null }) => p.displayName ?? p.name;

/** What a project builds; the Khối's projects so far are social housing (XH) and commercial (TM). */
export const PROJECT_KINDS: Record<string, string> = { XH: 'Nhà ở xã hội', TM: 'Nhà ở thương mại', HH: 'Hỗn hợp' };
/** Construction grade under Thông tư 06/2021/TT-BXD. */
export const PROJECT_GRADES = ['Cấp đặc biệt', 'Cấp I', 'Cấp II', 'Cấp III', 'Cấp IV'] as const;

/** Shared by the API and the QLDA import, so both accept the same codes. */
export const PROJECT_CODE = /^\d{2}$/;
/** The CT part of DA.CT: a number for a building, letters for a technical work (TV, QL, DP, GP). */
export const WORK_PART = /^[A-Z0-9]{1,6}$/;
export const ITEM_CODE = /^[A-Z0-9]{1,6}$/;
/** The STT part of DA.CT.HM.STT. Old packages carry forms like 009.1, 49-1 or TTTC, so all are kept. */
export const PACKAGE_SEQ = /^[A-Z0-9]+([.-][A-Z0-9]+)*$/;

export const WORK_KINDS: Record<string, string> = {
  CC: 'Chung cư',
  LK: 'Liền kề',
  XH: 'Công trình xã hội',
  HT: 'Hạ tầng',
  CH: 'Hạng mục chung',
  NG: 'Khác (NG)',
  TV: 'Tư vấn',
  QL: 'Quản lý dự án',
  DP: 'Dự phòng',
  KH: 'Chi phí khác',
  GP: 'Giải phóng mặt bằng',
};

export const COST_GROUPS: [string, string][] = [
  ['XD', 'Xây lắp'],
  ['TB', 'Thiết bị'],
  ['TV', 'Tư vấn'],
  ['QL', 'Quản lý'],
  ['KH', 'Chi phí khác'],
  ['DP', 'Dự phòng'],
  ['GP', 'Giải phóng mặt bằng'],
  ['LV', 'Lãi vay'],
];
