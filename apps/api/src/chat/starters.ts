import { fold } from '@home/server-kit';
import { SCREENS } from './guide';

/** Questions each part of the Khối asks most, offered to whoever holds a right in that area. */
const BY_AREA: { prefix: string; asks: string[] }[] = [
  { prefix: 'fin.', asks: ['Đề nghị chi nào đến hạn trong tuần này?', 'Tạm ứng nào quá hạn hoàn ứng?', 'Ai duyệt khoản chi 200 triệu?'] },
  { prefix: 'pm.', asks: ['Dự án đang chọn có mốc nào trễ hoặc sắp đến hạn?', 'Hợp đồng nào sắp vượt giá trị?', 'Cập nhật tiến độ tuần này làm thế nào?'] },
  { prefix: 'sale.', asks: ['Căn nào còn trống ở dự án đang chọn?', 'Khách nào sắp đến hạn đóng tiền?', 'Khách tiềm năng nào chưa được liên hệ?'] },
  { prefix: 'legal.', asks: ['Ủy quyền nào sắp hết hạn?', 'Nghĩa vụ pháp lý nào đến hạn tháng này?', 'Luật Đất đai quy định gì về giao đất có thu tiền?'] },
  { prefix: 'ops.', asks: ['Hợp đồng lao động nào sắp hết hạn?', 'Công văn nào đang quá hạn xử lý?', 'Đặt phòng họp thế nào?'] },
  { prefix: 'ic.', asks: ['Có cảnh báo hậu kiểm nào mới?', 'Quyền nào vừa thay đổi tuần này?'] },
];

/** Four first questions for the empty chat: the screen the person is on, their own queue, then their areas of work. */
/** Asked only once the Khối's own rules are in the library; before that the answer would be «not found». */
const ON_RULES: Record<string, string> = {
  'fin.': 'Quy chế tài chính quy định gì về tạm ứng?',
  'ops.': 'Nội quy lao động quy định giờ làm việc thế nào?',
  'sale.': 'Quy chế bán hàng tính hoa hồng thế nào?',
  'pm.': 'Quy chế quản lý dự án quy định phê duyệt phát sinh thế nào?',
};

export function startersFor(path: string, auth: { perms: string[]; admin: boolean }, project: string | null, hasRules = false): string[] {
  // The area where the person holds most rights is their main job; a seat often carries a few rights elsewhere too.
  const held = (a: (typeof BY_AREA)[number]) => auth.perms.filter((p) => p.startsWith(a.prefix)).length;
  const areas = BY_AREA.filter((a) => auth.admin || held(a) > 0).sort((a, b) => held(b) - held(a));
  // One path can sit in several subsystems' menus under different names: take the one of the person's own area.
  const screens = SCREENS.filter((s) => s.href.split('?')[0] === path && s.href !== '/');
  const inArea = (a: (typeof BY_AREA)[number]) => screens.find((s) => fold(s.module).includes(AREA_MODULE[a.prefix]!));
  const here = areas.find(inArea);
  const screen = (here && inArea(here)) ?? screens[0];
  const out = [screen ? `Màn «${screen.label}» dùng để làm gì, cần nhập gì trước?` : 'Hôm nay tôi nên xử lý việc gì trước?', 'Việc nào đang chờ tôi duyệt?'];
  for (const a of [...(here ? [here] : []), ...areas.filter((x) => x !== here)]) {
    const rule = hasRules ? ON_RULES[a.prefix] : undefined;
    for (const q of [...(rule ? [rule] : []), ...a.asks]) if (out.length < 4 && (project || !q.includes('dự án đang chọn'))) out.push(q);
  }
  if (out.length < 4) out.push('Tìm hồ sơ, hợp đồng theo tên hoặc số');
  return out.slice(0, 4);
}

const AREA_MODULE: Record<string, string> = { 'fin.': 'tai chinh', 'pm.': 'du an', 'sale.': 'kinh doanh', 'legal.': 'phap che', 'ops.': 'hanh chinh', 'ic.': 'kiem soat' };
