'use client';

import { api, toast, type Tone } from '@home/ui';
import { useEffect } from 'react';

const CLASS: Record<string, string> = {
  IfcWall: 'Tường', IfcWallStandardCase: 'Tường', IfcSlab: 'Sàn', IfcColumn: 'Cột', IfcBeam: 'Dầm', IfcDoor: 'Cửa đi', IfcWindow: 'Cửa sổ', IfcCovering: 'Lớp hoàn thiện',
  IfcRoof: 'Mái', IfcStair: 'Cầu thang', IfcStairFlight: 'Vế cầu thang', IfcRailing: 'Lan can', IfcCurtainWall: 'Vách kính', IfcPlate: 'Tấm', IfcMember: 'Thanh',
  IfcFooting: 'Móng', IfcPile: 'Cọc', IfcRamp: 'Dốc', IfcRampFlight: 'Vế dốc', IfcBuildingElementProxy: 'Cấu kiện chung chung', IfcFurnishingElement: 'Đồ nội thất',
  IfcFurniture: 'Đồ nội thất', IfcFlowSegment: 'Đoạn ống, ống gió, máng cáp', IfcFlowTerminal: 'Thiết bị đầu cuối', IfcFlowFitting: 'Phụ kiện đường ống',
  IfcFlowController: 'Van, thiết bị đóng ngắt', IfcDistributionControlElement: 'Thiết bị điều khiển', IfcDuctSegment: 'Ống gió', IfcPipeSegment: 'Ống',
  IfcCableCarrierSegment: 'Máng cáp', IfcCableSegment: 'Dây cáp', IfcSanitaryTerminal: 'Thiết bị vệ sinh', IfcLightFixture: 'Đèn', IfcAirTerminal: 'Miệng gió',
  IfcSpace: 'Không gian', IfcReinforcingBar: 'Cốt thép', IfcBuildingElementPart: 'Chi tiết cấu kiện', IfcElementAssembly: 'Cụm cấu kiện', IfcMechanicalFastener: 'Bu lông, neo',
};
const UPPER = Object.fromEntries(Object.entries(CLASS).map(([k, v]) => [k.toUpperCase(), v]));
/** «IfcColumn» or «IFCCOLUMN» (as Fragments names it) → «Cột»; an unknown class keeps its name, split into words. */
export const classLabel = (cls: string) => CLASS[cls] ?? UPPER[cls.toUpperCase()] ?? (cls.replace(/^Ifc/i, '').replace(/([a-z])([A-Z])/g, '$1 $2') || cls);

export const READ_STATUS: Record<string, { label: string; tone: Tone }> = {
  QUEUED: { label: 'Đang chờ', tone: 'neutral' }, RUNNING: { label: 'Đang đọc', tone: 'warning' }, DONE: { label: 'Đã bóc', tone: 'success' },
  FAILED: { label: 'Lỗi', tone: 'danger' }, CANCELLED: { label: 'Đã hủy', tone: 'neutral' },
};
export const SOURCE: Record<string, string> = { MODEL: 'Khối lượng sẵn trong mô hình', GEOM: 'Tính từ hình học', COUNT: 'Chỉ số lượng', NONE: 'Không có số' };
export const QUALITY: Record<string, { label: string; tone: Tone }> = { PASS: { label: 'Đạt', tone: 'success' }, FAIL: { label: 'Không đạt', tone: 'danger' }, NO_DATA: { label: 'Chưa đủ dữ liệu', tone: 'neutral' } };
export const SEVERITY: Record<string, string> = { CAO: 'Mức cao', TRUNG_BINH: 'Mức trung bình', THAP: 'Mức thấp' };
export const MATCH: Record<string, { label: string; tone: Tone }> = {
  MATCHED: { label: 'Đã ghép', tone: 'success' }, WAITING: { label: 'Chưa có quy tắc', tone: 'warning' }, CONFLICT: { label: 'Xung đột quy tắc', tone: 'danger' },
  EXCLUDED: { label: 'Loại trừ', tone: 'neutral' }, NO_NUMBER: { label: 'Không có số', tone: 'neutral' },
};
export const GROUPS = [
  { value: 'type_storey_material', label: 'Loại × tầng × vật liệu' }, { value: 'type_storey', label: 'Loại × tầng' }, { value: 'type', label: 'Loại' }, { value: 'storey', label: 'Tầng' },
];
export const busy = (status: string) => status === 'QUEUED' || status === 'RUNNING';

/** Reloads every `ms` while `active`; the screens poll a running job this way. */
export function usePoll(active: boolean, reload: () => void, ms: number) {
  useEffect(() => {
    if (!active) return;
    const t = setInterval(reload, ms);
    return () => clearInterval(t);
  }, [active, reload, ms]);
}

export const IFC = /\.ifc$/i;
export const CAD = /\.(dwg|dxf)$/i;

/** «Xem 3D» / «Xem bản vẽ» from a stored file: asks the server for the view, then opens the viewer page. */
export async function openView(kind: '3d' | '2d', fileId: string) {
  try {
    const v = await api<{ id: string }>(kind === '3d' ? '/api/web-views' : '/api/drawing-views', { method: 'POST', body: { fileId } });
    window.location.assign(kind === '3d' ? `/xem-3d?xem=${v.id}` : `/xem-ban-ve?xem=${v.id}`);
  } catch (e) {
    toast.error((e as Error).message);
  }
}

