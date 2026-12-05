'use client';

import { api, Badge, Button, Card, cn, confirm, Field, Input, PageHeader, RecordSheet, SearchSelect, Select, Sheet, Skeleton, StatCard, toast, useData, type Option } from '@home/ui';
import { ChevronRight, FileArchive, FileStack, Folder, FolderCheck, FolderOpen, FolderUp, Inbox, ListChecks, Lock, Pencil, Plus, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useMemo, useRef, useState } from 'react';
import { Attachments, type StoredFile } from '@/components/attachments';
import { useProject } from '@/lib/schedule';
import { ScreenTabs } from '@/components/screen-tabs';

interface Folder { id: string; parentId: string | null; code: string | null; name: string; adds: 'work' | 'lot' | 'job' | 'parcel' | null; fixed: boolean; files: number; private: boolean; rule: string | null }
interface Tree {
  canEdit: boolean; canPrivate: boolean; folders: Folder[]; inbox: { files: number; overdue: number };
  adds: Record<string, string>; suggest: Record<string, string[]>; notRequired: string[];
}

const label = (f: Folder) => (f.code ? `${f.code} ${f.name}` : f.name);

/** The project's records, filed by the customer's folder tree; files hang on any folder with their versions. */
export function DossierScreen() {
  const project = useProject();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const { data, reload } = useData<Tree>(project.code ? `/api/dossier/${project.code}` : null);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [form, setForm] = useState<{ mode: 'add' | 'rename'; folder: Folder } | null>(null);
  const [moving, setMoving] = useState<StoredFile | null>(null);
  const [filesVersion, setFilesVersion] = useState(0);

  const t = useMemo(() => {
    const folders = data?.folders ?? [];
    const byId = new Map(folders.map((f) => [f.id, f]));
    const children = new Map<string | null, Folder[]>();
    for (const f of folders) children.set(f.parentId, [...(children.get(f.parentId) ?? []), f]);
    const total = new Map<string, number>();
    const sum = (f: Folder): number => {
      const n = f.files + (children.get(f.id) ?? []).reduce((s, c) => s + sum(c), 0);
      total.set(f.id, n);
      return n;
    };
    (children.get(null) ?? []).forEach(sum);
    const isLeaf = (f: Folder) => !children.has(f.id) && !f.adds;
    // The inbox and the retired folder are not records the project must have.
    const leaves = folders.filter((f) => isLeaf(f) && !(f.parentId === null && data?.notRequired.includes(f.code ?? '')));
    const path = (f: Folder): string => (f.parentId && byId.get(f.parentId) ? `${path(byId.get(f.parentId)!)} › ${label(f)}` : label(f));
    const targets: Option[] = folders.filter(isLeaf).map((f) => ({ value: f.id, label: path(f) }));
    return { byId, children, total, leaves, isLeaf, targets, filled: leaves.filter((f) => f.files > 0).length, files: folders.reduce((s, f) => s + f.files, 0) };
  }, [data]);

  const selected = t.byId.get(params.get('f') ?? '') ?? null;
  const path: Folder[] = [];
  for (let f = selected; f; f = f.parentId ? t.byId.get(f.parentId) ?? null : null) path.unshift(f);

  function select(f: Folder | null) {
    const next = new URLSearchParams(params);
    if (f) next.set('f', f.id); else next.delete('f');
    router.replace(`${pathname}?${next}`, { scroll: false });
    if (f) setOpen((o) => new Set([...o, ...path.map((p) => p.id), f.id]));
  }

  async function remove(f: Folder) {
    if (!(await confirm(`Xoá thư mục «${f.name}» cùng các thư mục con?`, { danger: true, confirmLabel: 'Xoá' }))) return;
    try {
      await api(`/api/dossier/folders/${f.id}`, { method: 'DELETE' });
      toast.success('Đã xoá thư mục');
      select(f.parentId ? t.byId.get(f.parentId) ?? null : null);
      reload();
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  const shown = selected ? t.children.get(selected.id) ?? [] : t.children.get(null) ?? [];
  const canEdit = !!data?.canEdit;

  return (
    <>
      <PageHeader title="Hồ sơ dự án" description={project.current ? `${project.current.displayName ?? project.current.name}` : undefined} />
      <ScreenTabs />
      {!data ? <Skeleton className="h-96" /> : (
        <>
          <div className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-3">
            <StatCard label="Thư mục đã có hồ sơ" value={`${t.filled}/${t.leaves.length}`} icon={FolderCheck} tone={t.filled === t.leaves.length ? 'success' : 'warning'} />
            <StatCard label="Số tệp" value={String(t.files)} icon={FileStack} tone="info" />
            <StatCard
              label="Hộp nạp chờ phân loại"
              value={String(data.inbox.files)}
              hint={data.inbox.overdue ? `${data.inbox.overdue} tệp quá 5 ngày làm việc` : undefined}
              icon={Inbox}
              tone={data.inbox.overdue ? 'danger' : data.inbox.files ? 'warning' : 'success'}
              onClick={() => { const box = (t.children.get(null) ?? []).find((f) => f.code === data.notRequired[0]); if (box) select(box); }}
            />
          </div>
          <div className="grid gap-4 lg:grid-cols-[minmax(260px,340px)_1fr]">
            <Card className="hidden max-h-[calc(100vh-14rem)] overflow-auto p-2 lg:block">
              <TreeList nodes={t.children.get(null) ?? []} depth={0} t={t} open={open} selected={selected?.id ?? null}
                onToggle={(id) => setOpen((o) => { const n = new Set(o); if (n.has(id)) n.delete(id); else n.add(id); return n; })} onSelect={select} />
            </Card>
            <div className="flex min-w-0 flex-col gap-4">
              <nav aria-label="Đường dẫn thư mục" className="flex flex-wrap items-center gap-1 text-sm">
                <button type="button" className="text-primary hover:underline" onClick={() => select(null)}>Hồ sơ dự án</button>
                {path.map((f) => (
                  <span key={f.id} className="flex items-center gap-1">
                    <ChevronRight className="size-3.5 text-muted" />
                    {f.id === selected?.id ? <span className="font-medium">{label(f)}</span> : <button type="button" className="text-primary hover:underline" onClick={() => select(f)}>{label(f)}</button>}
                  </span>
                ))}
              </nav>
              {selected?.rule && <p className="text-sm text-muted">{selected.rule}</p>}
              {selected && canEdit && (selected.adds || !selected.fixed) && (
                <div className="flex flex-wrap gap-2">
                  {selected.adds && <Button size="sm" variant="primary" onClick={() => setForm({ mode: 'add', folder: selected })}><Plus />Thêm {data.adds[selected.adds]}</Button>}
                  {!selected.fixed && <Button size="sm" onClick={() => setForm({ mode: 'rename', folder: selected })}><Pencil />Đổi tên</Button>}
                  {!selected.fixed && <Button size="sm" variant="ghost" onClick={() => remove(selected)}><Trash2 />Xoá thư mục</Button>}
                </div>
              )}
              {selected && !selected.parentId && selected.code === data.notRequired[0] && project.code && <InboxTools project={project.code} folder={selected.id} canEdit={canEdit} onDone={() => { setFilesVersion((n) => n + 1); reload(); }} />}
              {!selected && t.files === 0 && (
                <div className="flex flex-wrap items-center gap-2 rounded-md border border-dashed border-border-strong px-3 py-3 text-sm text-muted">
                  Mở một thư mục để tải tệp lên, hoặc tải cả lô vào Hộp nạp để hệ thống đọc và xếp vào thư mục.
                  {(t.children.get(null) ?? []).some((f) => f.code === data.notRequired[0]) && <Button size="sm" onClick={() => { const box = (t.children.get(null) ?? []).find((f) => f.code === data.notRequired[0]); if (box) select(box); }}><Inbox />Mở Hộp nạp</Button>}
                </div>
              )}
              {shown.length > 0 && (
                <ul className="divide-y divide-border rounded-md border border-border">
                  {shown.map((f) => (
                    <li key={f.id}>
                      <button type="button" onClick={() => select(f)} className="flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-surface-hover">
                        <Folder className={cn('size-4 shrink-0', t.total.get(f.id) ? 'text-primary' : 'text-muted')} />
                        <span className="min-w-0 flex-1"><span className="block truncate">{label(f)}</span>{f.rule && <span className="block truncate text-xs text-muted">{f.rule}</span>}</span>
                        {f.private && <Lock className="size-3.5 shrink-0 text-muted" aria-label="Hạn chế người xem" />}
                        <Badge tone={t.total.get(f.id) ? 'info' : 'neutral'}>{t.total.get(f.id) ? `${t.total.get(f.id)} tệp` : 'Trống'}</Badge>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {selected && selected.adds && shown.length === 0 && <p className="text-sm text-muted">Chưa có {data.adds[selected.adds]} nào</p>}
              {selected && t.isLeaf(selected) && (selected.private && !data.canPrivate
                ? <p className="flex items-center gap-2 text-sm text-muted"><Lock className="size-4" />Thư mục này chỉ người được phân quyền mới mở được.</p>
                : <Attachments key={`${selected.id}-${filesVersion}`} ownerType="dossier" ownerId={selected.id} canEdit={canEdit} onChange={reload} onMove={canEdit ? setMoving : undefined} />)}
            </div>
          </div>
        </>
      )}
      <Sheet open={!!moving} onOpenChange={(v) => !v && setMoving(null)}>
        {moving && selected && (
          <MoveForm file={moving} targets={t.targets.filter((o) => o.value !== selected.id)} onDone={() => { setMoving(null); setFilesVersion((n) => n + 1); reload(); }} />
        )}
      </Sheet>
      <Sheet open={!!form} onOpenChange={(v) => !v && setForm(null)}>
        {form && project.code && data && (
          <FolderForm
            {...form}
            project={project.code}
            kind={form.folder.adds ? data.adds[form.folder.adds]! : ''}
            suggest={form.mode === 'add' && form.folder.adds ? (data.suggest[form.folder.adds] ?? []).filter((s) => !(t.children.get(form.folder.id) ?? []).some((c) => c.name === s)) : []}
            onDone={() => { setForm(null); reload(); }}
          />
        )}
      </Sheet>
    </>
  );
}

function TreeList({ nodes, depth, t, open, selected, onToggle, onSelect }: {
  nodes: Folder[]; depth: number; t: { children: Map<string | null, Folder[]>; total: Map<string, number> };
  open: Set<string>; selected: string | null; onToggle: (id: string) => void; onSelect: (f: Folder) => void;
}) {
  return (
    <ul>
      {nodes.map((f) => {
        const kids = t.children.get(f.id) ?? [];
        const expanded = open.has(f.id);
        const n = t.total.get(f.id) ?? 0;
        return (
          <li key={f.id}>
            <div className={cn('flex items-center gap-1 rounded-md pr-2 text-sm', f.id === selected ? 'bg-primary-soft text-primary' : 'hover:bg-surface-hover')} style={{ paddingLeft: depth * 14 }}>
              {kids.length ? (
                <button type="button" aria-label={expanded ? 'Thu gọn' : 'Mở rộng'} aria-expanded={expanded} onClick={() => onToggle(f.id)} className="rounded p-1 text-muted hover:text-foreground">
                  <ChevronRight className={cn('size-3.5 transition-transform', expanded && 'rotate-90')} />
                </button>
              ) : <span className="w-[22px] shrink-0" />}
              <button type="button" onClick={() => onSelect(f)} className="flex min-w-0 flex-1 items-center gap-1.5 py-1.5 text-left">
                {expanded ? <FolderOpen className="size-4 shrink-0" /> : <Folder className={cn('size-4 shrink-0', !n && 'text-muted')} />}
                <span className={cn('truncate', !n && 'text-muted')}>{label(f)}</span>
                {n > 0 && <span className="ml-auto pl-2 text-xs text-muted">{n}</span>}
              </button>
            </div>
            {expanded && kids.length > 0 && <TreeList nodes={kids} depth={depth + 1} t={t} open={open} selected={selected} onToggle={onToggle} onSelect={onSelect} />}
          </li>
        );
      })}
    </ul>
  );
}

function FolderForm({ mode, folder, project, kind, suggest, onDone }: { mode: 'add' | 'rename'; folder: Folder; project: string; kind: string; suggest: string[]; onDone: () => void }) {
  const [name, setName] = useState(mode === 'rename' ? folder.name : '');
  return (
    <RecordSheet
      title={mode === 'add' ? `Thêm ${kind}` : 'Đổi tên thư mục'}
      description={mode === 'add' ? label(folder) : undefined}
      size="sm"
      canSave={!!name.trim()}
      onSave={() => (mode === 'add'
        ? api(`/api/dossier/${project}/folders`, { method: 'POST', body: { parentId: folder.id, name } })
        : api(`/api/dossier/folders/${folder.id}`, { method: 'PATCH', body: { name } }))}
      saved={mode === 'add' ? `Đã thêm ${kind}` : 'Đã đổi tên'}
      onDone={onDone}
    >
      {/* A lot folder must match a lot of the project, so it is picked, never typed; new lots are added in Sổ hợp đồng. */}
      {mode === 'add' && folder.adds === 'lot' ? (
        suggest.length
          ? <Field label="Gói thầu" htmlFor="folder-name"><Select id="folder-name" value={name || undefined} options={suggest.map((s) => ({ value: s, label: s }))} onChange={setName} placeholder="Chọn gói của dự án" /></Field>
          : <p className="text-sm text-muted">Mọi gói của dự án đã có thư mục ở đây. Gói mới thêm ở Sổ hợp đồng › Hợp đồng thi công.</p>
      ) : (
        <>
          <Field label="Tên" htmlFor="folder-name">
            <Input id="folder-name" value={name} onChange={(e) => setName(e.target.value)} list={suggest.length ? 'folder-suggest' : undefined} autoFocus />
          </Field>
          {suggest.length > 0 && <datalist id="folder-suggest">{suggest.map((s) => <option key={s} value={s} />)}</datalist>}
        </>
      )}
    </RecordSheet>
  );
}

/** Filing a paper from the inbox, or retiring a superseded one to «90 Hết hiệu lực»; every version moves with it. */
function MoveForm({ file, targets, onDone }: { file: StoredFile; targets: Option[]; onDone: () => void }) {
  const [to, setTo] = useState<{ value: string | null; label: string }>({ value: null, label: '' });
  const find = async (q: string) => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return targets.filter((o) => words.every((w) => o.label.toLowerCase().includes(w))).slice(0, 50);
  };
  return (
    <RecordSheet
      title="Chuyển thư mục"
      description={file.name}
      size="sm"
      canSave={!!to.value}
      onSave={() => api(`/api/dossier/files/${file.documentId}/move`, { method: 'POST', body: { folderId: to.value } })}
      saved="Đã chuyển tệp"
      onDone={onDone}
    >
      <Field label="Chuyển đến" htmlFor="move-to">
        <SearchSelect id="move-to" value={to.value} label={to.label} load={find} onChange={(v, o) => setTo({ value: v, label: o?.label ?? '' })} />
      </Field>
    </RecordSheet>
  );
}

/** TL-01: a whole folder or a zip dropped at once; each file is read and filed from here (spec 16.2). */
function InboxTools({ project, folder, canEdit, onDone }: { project: string; folder: string; canEdit: boolean; onDone: () => void }) {
  const dirPicker = useRef<HTMLInputElement>(null);
  const zipPicker = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<string | null>(null);

  async function sendFolder(files: FileList | null) {
    if (!files?.length) return;
    let done = 0;
    const failed: string[] = [];
    for (const file of Array.from(files)) {
      setBusy(`Đang tải ${done + failed.length + 1}/${files.length}`);
      const form = new FormData();
      form.set('ownerType', 'dossier');
      form.set('ownerId', folder);
      form.set('hint', file.webkitRelativePath.split('/').slice(0, -1).join('/'));
      form.set('file', file);
      try { await api('/upload/files', { method: 'POST', body: form }); done++; } catch { failed.push(file.name); }
    }
    setBusy(null);
    if (dirPicker.current) dirPicker.current.value = '';
    if (failed.length) toast.error(`Đã tải ${done} tệp; ${failed.length} tệp không nhận: ${failed.slice(0, 5).join(', ')}${failed.length > 5 ? '…' : ''}`);
    else toast.success(`Đã tải ${done} tệp vào Hộp nạp`);
    onDone();
  }

  async function sendZip(files: FileList | null) {
    const file = files?.[0];
    if (!file) return;
    setBusy('Đang tải và giải nén');
    try {
      const form = new FormData();
      form.set('file', file);
      const r = await api<{ added: number; skipped: string[] }>(`/upload/intake/${project}/archive`, { method: 'POST', body: form });
      toast.success(`Đã giải nén ${r.added} tệp vào Hộp nạp${r.skipped.length ? `; bỏ qua ${r.skipped.length} tệp` : ''}`);
      onDone();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(null);
      if (zipPicker.current) zipPicker.current.value = '';
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      {canEdit && <>
        <input ref={dirPicker} type="file" hidden multiple {...{ webkitdirectory: '' }} onChange={(e) => sendFolder(e.target.files)} />
        <input ref={zipPicker} type="file" hidden accept=".zip" onChange={(e) => sendZip(e.target.files)} />
        <Button size="sm" disabled={!!busy} onClick={() => dirPicker.current?.click()}><FolderUp />Tải cả thư mục</Button>
        <Button size="sm" disabled={!!busy} onClick={() => zipPicker.current?.click()}><FileArchive />Tải tệp nén .zip</Button>
      </>}
      <Link href={`/hop-nap?project=${project}`} className="inline-flex items-center gap-1.5 text-sm text-primary hover:underline"><ListChecks className="size-4" />Hộp nạp tài liệu</Link>
      {busy && <span className="text-sm text-muted">{busy}</span>}
    </div>
  );
}
