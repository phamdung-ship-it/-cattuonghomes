import type { Option, Tone } from '@home/ui';

export type AssetKind = 'FIXED' | 'TOOL' | 'IT' | 'VEHICLE' | 'SOFTWARE';
export const ASSET_KIND: Record<AssetKind, string> = { FIXED: 'Tài sản cố định', TOOL: 'Công cụ dụng cụ', IT: 'Thiết bị IT', VEHICLE: 'Xe', SOFTWARE: 'Phần mềm, tài khoản' };
export const KIND_OPTIONS: Option[] = Object.entries(ASSET_KIND).map(([value, label]) => ({ value, label }));

export type AssetState = 'IN_STOCK' | 'IN_USE' | 'REPAIR' | 'LOST' | 'DISPOSING' | 'DISPOSED';
export const ASSET_STATE: Record<AssetState, { label: string; tone: Tone }> = {
  IN_STOCK: { label: 'Trong kho', tone: 'neutral' }, IN_USE: { label: 'Đang sử dụng', tone: 'success' }, REPAIR: { label: 'Đang sửa', tone: 'warning' },
  LOST: { label: 'Mất', tone: 'danger' }, DISPOSING: { label: 'Chờ duyệt thanh lý', tone: 'warning' }, DISPOSED: { label: 'Đã thanh lý', tone: 'neutral' },
};

export type TripState = 'REQUESTED' | 'ASSIGNED' | 'DONE' | 'REJECTED' | 'CANCELLED';
export const TRIP_STATE: Record<TripState, { label: string; tone: Tone }> = {
  REQUESTED: { label: 'Chờ điều xe', tone: 'warning' }, ASSIGNED: { label: 'Đã điều xe', tone: 'info' }, DONE: { label: 'Đã đi', tone: 'success' },
  REJECTED: { label: 'Không có xe', tone: 'danger' }, CANCELLED: { label: 'Đã huỷ', tone: 'neutral' },
};

export const EVENT: Record<string, string> = { RECORD: 'Ghi sổ', HANDOVER: 'Bàn giao', RETURN: 'Thu hồi', SERVICE: 'Bảo dưỡng', REPAIR: 'Sửa chữa', LOST: 'Mất', DISPOSE: 'Thanh lý' };

export interface AssetRow {
  id: string; code: string; kind: AssetKind; name: string; spec: string; serial: string; purchasedOn: string | null; cost: number | null; purchaseId: string | null; misaCode: string;
  departmentCode: string | null; holderId: string | null; location: string; state: AssetState; plate: string; fuelNorm: number | null; serviceEveryDays: number | null;
  nextServiceOn: string | null; disposeRequestId: string | null; note: string;
}

export const vnTime = (iso: string) => new Date(iso).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' });
