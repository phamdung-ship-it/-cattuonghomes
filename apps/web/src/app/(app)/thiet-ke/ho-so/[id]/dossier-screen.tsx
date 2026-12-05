'use client';

import { api, Badge, Button, Card, Dialog, DialogContent, Field, Input, PageHeader, prompt, Sheet, Skeleton, Textarea, toast, useData } from '@home/ui';
import { Box, Check, FileText, Layers, PenTool, Pencil, Plus, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Attachments, type StoredFile } from '@/components/attachments';
import { CAD, IFC, openView } from '@/lib/bim';
import { DISCIPLINE, REV_STATUS, STEP } from '@/lib/design-track';
import { vnDate } from '@/lib/schedule';
import { DossierForm, failed } from '../dossiers-screen';

interface Rev { id: string; seq: number; label: string; kind: string; changeDescription: string; status: string; forConstruction: boolean; preparedOn: string | null; voidedAt: string | null; voidReason: string; sourceFiles: string[]; files: number }
interface Dossier { id: string; projectCode: string; code: string; name: string; discipline: string | null; step: string | null; item: string; parentId: string | null; note: string; active: boolean; inactiveReason: string; revs: Rev[]; nextLabel: string; drawings: number; canEdit: boolean }
interface Check { blocking: string[] }

/** SCR-T2-02: the files of the chosen Rev in the middle, the Rev history on the right; no tabs. */
export function DossierScreen({ id }: { id: string }) {
  const router = useRouter();
  const { data: d, reload } = useData<Dossier>(`/api/design-dossiers/${id}`);
  const [pick, setPick] = useState<string | null>(null);
  const [newRev, setNewRev] = useState(false);
  const [editing, setEditing] = useState(false);
  if (!d) return <Skeleton className="h-96" />;
  const live = d.revs.filter((r) => !r.voidedAt);
  const rev = d.revs.find((r) => r.id === pick) ?? live[0] ?? null;
  const removeRev = async (r: Rev) => {
    const hasFiles = r.files > 0 || r.sourceFiles.length > 0;
    const reason = hasFiles ? await prompt(`Rev ${r.label} đã có tệp. Hủy vì nhập sai — ghi lý do (ít nhất 10 ký tự)`, { confirmLabel: 'Hủy Rev' }) : null;
    if (hasFiles && !reason) return;
    try { await api(`/api/design-revs/${r.id}${reason ? `?reason=${encodeURIComponent(reason)}` : ''}`, { method: 'DELETE' }); toast.success(hasFiles ? 'Đã hủy Rev' : 'Đã xóa hẳn Rev'); setPick(null); reload(); } catch (e) { failed(e); }
  };
  const takeoff = async (f: StoredFile) => {
    try { const x = await api<{ readId: string }>(`/api/projects/${d.projectCode}/bim-models`, { method: 'POST', body: { fileId: f.id } }); toast.success('Đã xếp lần bóc vào hàng chờ'); router.push(`/thiet-ke/mo-hinh/${x.readId}`); } catch (e) { failed(e); }
  };
  const fileActions = (f: StoredFile) => IFC.test(f.name) ? <>
    <Button size="sm" variant="ghost" aria-label="Xem 3D" title="Xem 3D" onClick={() => openView('3d', f.id)}><Box /></Button>
    {d.canEdit && <Button size="sm" variant="ghost" aria-label="Bóc khối lượng" title="Bóc khối lượng" onClick={() => takeoff(f)}><Layers /></Button>}
  </> : CAD.test(f.name) ? <Button size="sm" variant="ghost" aria-label="Xem bản vẽ" title="Xem bản vẽ" onClick={() => openView('2d', f.id)}><PenTool /></Button> : null;
  const approve = async (r: Rev) => { try { await api(`/api/design-revs/${r.id}/status`, { method: 'POST', body: { status: 'APPROVED', forConstruction: true } }); toast.success(`Đã duyệt Rev ${r.label}`); reload(); } catch (e) { failed(e); } };
  const removeDossier = async () => {
    try {
      const c = await api<Check>(`/api/design-dossiers/${id}/removal-check`);
      const reason = c.blocking.length ? await prompt(`Hồ sơ còn ${c.blocking.join(', ')}; chỉ dừng được. Lý do dừng hồ sơ (ít nhất 10 ký tự)`, { confirmLabel: 'Dừng hồ sơ' }) : null;
      if (c.blocking.length && !reason) return;
      await api(`/api/design-dossiers/${id}${reason ? `?reason=${encodeURIComponent(reason)}` : ''}`, { method: 'DELETE' });
      toast.success(reason ? 'Đã dừng hồ sơ' : 'Đã xóa hồ sơ');
      if (reason) reload(); else router.push(`/thiet-ke/ho-so?project=${d.projectCode}`);
    } catch (e) { failed(e); }
  };
  return (
    <>
      <PageHeader title={d.name} description={[DISCIPLINE[d.discipline ?? 'KHAC'], d.step ? STEP[d.step] : null, d.item || null, rev ? `Rev hiện hành ${live[0]?.label ?? '—'}` : 'Chưa có Rev'].filter(Boolean).join(' · ')}
        actions={<div className="flex gap-2">
          <Link href={`/thiet-ke/ho-so?project=${d.projectCode}`} className="self-center text-sm text-primary hover:underline">Danh sách hồ sơ</Link>
          {d.drawings > 0 && <Link href={`/thiet-ke/ban-ve?project=${d.projectCode}&ho-so=${d.code}`} className="self-center text-sm text-primary hover:underline">{d.drawings} bản vẽ</Link>}
          {d.canEdit && <Button onClick={() => setEditing(true)}><Pencil />Sửa</Button>}
          {d.canEdit && d.active && <Button onClick={removeDossier}><Trash2 />Xóa hồ sơ</Button>}
        </div>} />
      {!d.active && <Card className="mb-4 border-warning/40 bg-warning-soft p-3 text-sm text-warning">Hồ sơ đã dừng: {d.inactiveReason}</Card>}
      <div className="grid gap-4 lg:grid-cols-[1fr_18rem]">
        <Card className="p-4">
          {!rev ? <div className="py-10 text-center text-sm text-muted">Hồ sơ chưa có Rev. Tạo «Rev mới» rồi tải bản vẽ lên.</div> : (
            <>
              <div className="mb-3 flex flex-wrap items-center gap-2">
                <h3 className="font-semibold text-navy">Tệp của {rev.label}</h3>
                <Badge tone={REV_STATUS[rev.status]?.tone ?? 'neutral'}>{REV_STATUS[rev.status]?.label ?? rev.status}</Badge>
                {rev.forConstruction && <Badge tone="success">Dùng để thi công</Badge>}
                {rev.voidedAt && <Badge tone="danger">Đã hủy: {rev.voidReason}</Badge>}
              </div>
              {rev.changeDescription && <p className="mb-3 text-sm text-text-2">{rev.changeDescription}</p>}
              <Attachments ownerType="designrev" ownerId={rev.id} canEdit={d.canEdit && !rev.voidedAt} onChange={reload} rowActions={fileActions} />
              {rev.sourceFiles.length > 0 && (
                <div className="mt-4">
                  <h4 className="mb-1 text-xs font-semibold uppercase text-muted">Tệp trên app của Khối</h4>
                  {rev.sourceFiles.map((f) => <p key={f} className="flex items-center gap-2 text-sm"><FileText className="size-4 text-faint" />{f}</p>)}
                </div>
              )}
            </>
          )}
        </Card>
        <Card className="flex flex-col gap-2 p-4">
          <div className="flex items-center justify-between"><h3 className="font-semibold text-navy">Lịch sử Rev</h3>{d.canEdit && d.active && <Button size="sm" variant="primary" onClick={() => setNewRev(true)}><Plus />Rev mới</Button>}</div>
          {!d.revs.length && <p className="text-sm text-muted">Chưa có Rev</p>}
          {d.revs.map((r) => (
            <div key={r.id} className={`rounded-md border p-2 text-sm ${r.id === rev?.id ? 'border-primary bg-info-soft' : 'border-border'}`}>
              <button type="button" className="w-full text-left" onClick={() => setPick(r.id)}>
                <div className="flex items-center justify-between gap-2"><b className={r.voidedAt ? 'line-through' : 'text-navy'}>{r.label}</b><Badge tone={REV_STATUS[r.status]?.tone ?? 'neutral'}>{REV_STATUS[r.status]?.label ?? r.status}</Badge></div>
                <div className="text-xs text-muted">{r.kind === 'ADJUST' ? 'Điều chỉnh' : 'Lập mới'} · {vnDate(r.preparedOn)} · {r.files + r.sourceFiles.length} tệp</div>
              </button>
              {d.canEdit && !r.voidedAt && <div className="mt-1 flex gap-1">
                {r.status !== 'APPROVED' && <Button size="sm" onClick={() => approve(r)}><Check />Duyệt</Button>}
                <Button size="sm" onClick={() => removeRev(r)}><Trash2 />Xóa Rev</Button>
              </div>}
            </div>
          ))}
        </Card>
      </div>
      <Dialog open={newRev} onOpenChange={setNewRev}>{newRev && <NewRev dossier={d} onDone={(revId) => { setNewRev(false); setPick(revId); reload(); }} />}</Dialog>
      <Sheet open={editing} onOpenChange={setEditing}>{editing && <DossierForm project={d.projectCode} groups={[]} row={d} onDone={() => { setEditing(false); reload(); }} />}</Sheet>
    </>
  );
}

function NewRev({ dossier, onDone }: { dossier: Dossier; onDone: (id: string) => void }) {
  const [label, setLabel] = useState(dossier.nextLabel);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { const r = await api<{ id: string }>(`/api/design-dossiers/${dossier.id}/revs`, { method: 'POST', body: { label, changeDescription: note } }); toast.success(`Đã tạo ${label}; tải bản vẽ lên`); onDone(r.id); } catch (e) { failed(e); } finally { setBusy(false); }
  };
  return (
    <DialogContent title="Rev mới" footer={<Button variant="primary" disabled={busy || !label.trim()} onClick={save}>Tạo</Button>}>
      <div className="flex flex-col gap-4">
        <Field label="Ký hiệu" htmlFor="rv-label"><Input id="rv-label" value={label} onChange={(e) => setLabel(e.target.value)} /></Field>
        <Field label="Ghi chú thay đổi" htmlFor="rv-note"><Textarea id="rv-note" rows={3} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      </div>
    </DialogContent>
  );
}
