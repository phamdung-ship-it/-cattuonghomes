'use client';

import { api, Button, DataTable, DatePicker, Field, Input, PageHeader, RecordSheet, Sheet, useList, type Column, withRowActions } from '@home/ui';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { vnDate } from '@/lib/schedule';

interface Holiday { day: string; name: string }

const WEEKDAY = ['Chủ nhật', 'Thứ hai', 'Thứ ba', 'Thứ tư', 'Thứ năm', 'Thứ sáu', 'Thứ bảy'];
const dayOf = (h: Holiday) => h.day.slice(0, 10);

const COLUMNS: Column<Holiday>[] = [
  { id: 'day', header: 'Ngày', kind: 'date', sortable: true, value: (h) => dayOf(h) },
  { id: 'weekday', header: 'Thứ', value: (h) => WEEKDAY[new Date(`${dayOf(h)}T00:00:00Z`).getUTCDay()] },
  { id: 'name', header: 'Tên ngày nghỉ', sortable: true, value: (h) => h.name },
];

const thisYear = new Date().getFullYear();
const YEARS = [thisYear - 1, thisYear, thisYear + 1, thisYear + 2].map((y) => ({ value: String(y), label: String(y) }));

/** Days off on every site; the master plans count working days without them. */
export function HolidaysScreen({ canEdit }: { canEdit: boolean }) {
  const list = useList<Holiday>('/api/holidays', { id: 'day', dir: 'asc' });
  const [open, setOpen] = useState<Holiday | 'new' | null>(null);
  const close = () => { setOpen(null); list.reload(); };
  return (
    <>
      <PageHeader title="Ngày nghỉ lễ" />
      <DataTable
        columns={withRowActions(COLUMNS, canEdit, { onEdit: setOpen, onDelete: (h) => api(`/api/holidays/${dayOf(h)}`, { method: 'DELETE' }), deleteQuestion: (h) => `Xoá ngày nghỉ ${vnDate(dayOf(h))}?`, onDeleted: list.reload })}
        rows={list.rows}
        rowKey={(h) => h.day}
        loading={list.loading}
        onRowClick={canEdit ? setOpen : undefined}
        search={{ ...list.search, placeholder: 'Tìm tên ngày nghỉ…' }}
        filters={[{ id: 'year', label: 'Năm', options: YEARS, ...list.filter('year') }]}
        actions={canEdit && <Button variant="primary" size="sm" onClick={() => setOpen('new')}><Plus />Thêm ngày nghỉ</Button>}
        sort={list.sort}
        onSortChange={list.onSortChange}
        paging={list.paging}
        emptyText="Chưa có ngày nghỉ nào · chấm công và hạn xử lý tính theo danh sách này"
        emptyAction={canEdit && <Button variant="primary" size="sm" onClick={() => setOpen('new')}><Plus />Thêm ngày lễ năm nay</Button>}
      />
      <Sheet open={!!open} onOpenChange={(v) => !v && setOpen(null)}>
        {open && <HolidayForm row={open === 'new' ? null : open} onDone={close} />}
      </Sheet>
    </>
  );
}

function HolidayForm({ row, onDone }: { row: Holiday | null; onDone: () => void }) {
  const [day, setDay] = useState(row ? dayOf(row) : '');
  const [name, setName] = useState(row?.name ?? '');
  return (
    <RecordSheet
      title={row ? vnDate(dayOf(row)) : 'Thêm ngày nghỉ'}
      canSave={!!day && !!name.trim()}
      onSave={() => (row ? api(`/api/holidays/${dayOf(row)}`, { method: 'PATCH', body: { name } }) : api('/api/holidays', { method: 'POST', body: { day, name } }))}
      saved={row ? 'Đã lưu ngày nghỉ' : 'Đã thêm ngày nghỉ'}
      onDone={onDone}
    >
      {!row && <Field label="Ngày" htmlFor="day"><DatePicker id="day" value={day} onChange={setDay} /></Field>}
      <Field label="Tên ngày nghỉ" htmlFor="name"><Input id="name" autoFocus={!!row} value={name} onChange={(e) => setName(e.target.value)} placeholder="VD: Tết Nguyên đán" /></Field>
    </RecordSheet>
  );
}
