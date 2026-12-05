'use client';

import { api, Button, cn, Sheet, SheetFrame, toast } from '@home/ui';
import { ArrowUp, ArrowUpRight, AtSign, FileText, Loader2, MessageSquare, Mic, Paperclip, Square, SquarePen, X } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { Markdown } from './markdown';

interface Staff { code: string; handle: string; name: string; role: string }
type Card =
  | { type: 'link'; href: string; label: string }
  | { type: 'draft'; kind: 'spend'; path: string; body: Record<string, unknown>; title: string; fields: { label: string; value: string }[]; open: string; saved?: { code: string; id: string } };
interface Message { role: 'user' | 'assistant'; text: string; files?: string[]; cards?: Card[]; status?: string; error?: string; streaming?: boolean }

const MAX_FILES = 5;
const MAX_FILE_BYTES = 20 * 1024 * 1024;
const KEEP = 40;
const CHAT_WIDTH = 480;
const WIDTH_KEY = 'chat:width';
const clampWidth = (w: number) => Math.round(Math.min(Math.max(w, 380), Math.max(380, Math.min(1200, window.innerWidth * 0.9))));

const Ctx = createContext<{ open: boolean; toggle: () => void } | null>(null);

/** One chat for the whole app: the header button opens it on any screen, and it knows which screen that is. */
export function ChatProvider({ userKey, children }: { userKey: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const toggle = useCallback(() => setOpen((o) => !o), []);
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'j') { e.preventDefault(); toggle(); } };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [toggle]);
  return (
    <Ctx.Provider value={{ open, toggle }}>
      {children}
      <Sheet open={open} onOpenChange={setOpen}>{open && <ChatPanel userKey={userKey} onClose={() => setOpen(false)} />}</Sheet>
    </Ctx.Provider>
  );
}

export function ChatButton() {
  const c = useContext(Ctx);
  return (
    <Button variant="ghost" size="sm" onClick={c?.toggle} title="Trợ lý (Ctrl/⌘ J)" aria-pressed={c?.open} className={cn(c?.open && 'bg-blue-soft text-link')}>
      <MessageSquare /><span className="hidden lg:inline">Trợ lý</span>
    </Button>
  );
}

const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').toLowerCase();

async function renewed() {
  const r = await fetch('/api/auth/refresh', { method: 'POST' });
  return r.ok;
}

function ChatPanel({ userKey, onClose }: { userKey: string; onClose: () => void }) {
  const storeKey = `chat:v1:${userKey}`;
  const pathname = usePathname();
  const project = useSearchParams().get('project');
  const [messages, setMessages] = useState<Message[]>(() => {
    try { return (JSON.parse(localStorage.getItem(storeKey) ?? '[]') as Message[]).map((m) => ({ ...m, streaming: false, status: undefined })); } catch { return []; }
  });
  const [staff, setStaff] = useState<Staff[]>([]);
  const busy = messages.some((m) => m.streaming);
  const stop = useRef<AbortController | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(() => clampWidth(Number(localStorage.getItem(WIDTH_KEY)) || CHAT_WIDTH));
  useEffect(() => { localStorage.setItem(WIDTH_KEY, String(width)); }, [width]);
  function startResize(e: ReactPointerEvent) {
    e.preventDefault();
    const move = (ev: PointerEvent) => setWidth(clampWidth(window.innerWidth - ev.clientX));
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); document.body.style.userSelect = ''; };
    document.body.style.userSelect = 'none';
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }

  useEffect(() => { api<Staff[]>('/api/chat/staff').then(setStaff, () => undefined); }, []);
  useEffect(() => { localStorage.setItem(storeKey, JSON.stringify(messages.filter((m) => !m.streaming).slice(-KEEP))); }, [messages, storeKey]);
  useEffect(() => { list.current?.scrollTo({ top: list.current.scrollHeight }); }, [messages]);
  const staffName = useCallback((h: string) => staff.find((s) => s.handle === h)?.name ?? null, [staff]);

  const patchLast = (fn: (m: Message) => Message) => setMessages((ms) => [...ms.slice(0, -1), fn(ms.at(-1)!)]);

  async function send(text: string, files: File[]) {
    const history = messages.filter((m) => !m.error && m.text).map((m) => ({ role: m.role, text: m.text }));
    setMessages((ms) => [...ms, { role: 'user', text, files: files.map((f) => f.name) }, { role: 'assistant', text: '', streaming: true, status: 'Đang đọc câu hỏi' }]);
    const ctl = new AbortController();
    stop.current = ctl;
    const body = () => {
      const fd = new FormData();
      fd.append('payload', JSON.stringify({ message: text, history, path: pathname, project }));
      for (const f of files) fd.append('files', f);
      return fd;
    };
    try {
      let res = await fetch('/api/chat', { method: 'POST', body: body(), signal: ctl.signal });
      if (res.status === 401 && (await renewed())) res = await fetch('/api/chat', { method: 'POST', body: body(), signal: ctl.signal });
      if (!res.ok || !res.body) {
        const data = (await res.json().catch(() => ({}))) as { message?: string | string[] };
        throw new Error((Array.isArray(data.message) ? data.message[0] : data.message) ?? (res.status === 413 ? 'Tệp quá lớn (tối đa 20 MB mỗi tệp).' : 'Chưa gửi được, thử lại.'));
      }
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = '';
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let cut: number;
        while ((cut = buf.indexOf('\n\n')) >= 0) {
          const line = buf.slice(0, cut);
          buf = buf.slice(cut + 2);
          if (!line.startsWith('data: ')) continue;
          const e = JSON.parse(line.slice(6)) as { type: string; text?: string; card?: Card; message?: string };
          if (e.type === 'delta') patchLast((m) => ({ ...m, text: m.text + e.text, status: undefined }));
          else if (e.type === 'status') patchLast((m) => ({ ...m, status: e.text }));
          else if (e.type === 'card') patchLast((m) => ({ ...m, cards: [...(m.cards ?? []), e.card!] }));
          else if (e.type === 'error') patchLast((m) => ({ ...m, error: e.message }));
        }
      }
    } catch (err) {
      if (!ctl.signal.aborted) patchLast((m) => ({ ...m, error: (err as Error).message }));
    } finally {
      patchLast((m) => ({ ...m, streaming: false, status: undefined }));
      stop.current = null;
    }
  }

  const saveDraft = async (mi: number, ci: number, card: Extract<Card, { type: 'draft' }>) => {
    try {
      const r = await api<{ id: string; code: string }>(`/api${card.path}`, { method: 'POST', body: card.body });
      setMessages((ms) => ms.map((m, i) => (i !== mi ? m : { ...m, cards: m.cards?.map((c, j) => (j === ci && c.type === 'draft' ? { ...c, saved: { id: r.id, code: r.code } } : c)) })));
      toast.success(`Đã lưu nháp ${r.code}`);
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  return (
    <SheetFrame title="Trợ lý" className="sm:w-[var(--chat-w)]" style={{ '--chat-w': `${width}px` } as CSSProperties}>
      <div role="separator" aria-orientation="vertical" aria-label="Kéo để đổi độ rộng" title="Kéo để đổi độ rộng, bấm đúp để trở lại mặc định" onPointerDown={startResize} onDoubleClick={() => setWidth(CHAT_WIDTH)} className="absolute inset-y-0 -left-1 z-10 hidden w-2 cursor-col-resize after:absolute after:inset-y-0 after:left-1 after:w-px after:bg-border hover:after:w-0.5 hover:after:bg-link sm:block" />
      <header className="flex h-14 shrink-0 items-center gap-2 border-b border-border px-4">
        <p className="font-semibold text-navy">Trợ lý</p>
        <div className="ml-auto flex items-center gap-1">
          <Button variant="ghost" size="sm" title="Cuộc trò chuyện mới" disabled={busy || !messages.length} onClick={() => setMessages([])}><SquarePen /></Button>
          <Button variant="ghost" size="sm" title="Đóng" onClick={onClose}><X /></Button>
        </div>
      </header>
      <div ref={list} className="flex-1 space-y-5 overflow-y-auto px-4 py-4">
        {!messages.length && <Starters path={pathname} project={project} onPick={(t) => void send(t, [])} />}
        {messages.map((m, i) => (m.role === 'user' ? (
          <div key={i} className="ml-10 flex flex-col items-end gap-1">
            {!!m.files?.length && <div className="flex flex-wrap justify-end gap-1">{m.files.map((f) => <span key={f} className="flex items-center gap-1 rounded-md bg-surface px-2 py-0.5 text-xs text-text-2"><FileText className="size-3" />{f}</span>)}</div>}
            <div className="whitespace-pre-wrap rounded-2xl rounded-br-md bg-surface px-3 py-2 text-sm text-text">{mentionText(m.text, staffName)}</div>
          </div>
        ) : (
          <div key={i} className="space-y-2">
            {m.text && <Markdown text={m.text} staffName={staffName} />}
            {m.status && <p className="flex items-center gap-2 text-xs text-muted"><Loader2 className="size-3.5 animate-spin" />{m.status}…</p>}
            {m.cards?.map((c, ci) => (c.type === 'link' ? (
              <Button key={ci} asChild size="sm" variant="secondary"><Link href={c.href}>{c.label}<ArrowUpRight /></Link></Button>
            ) : (
              <div key={ci} className="rounded-xl border border-border p-3">
                <p className="mb-2 text-sm font-semibold text-navy">{c.title}</p>
                <dl className="grid grid-cols-[7rem_1fr] gap-x-3 gap-y-1 text-sm">{c.fields.map((f) => <Fragment2 key={f.label} label={f.label} value={f.value} />)}</dl>
                <div className="mt-3 flex gap-2">
                  {c.saved
                    ? <Button asChild size="sm"><Link href={`${c.open}/${c.saved.id}`}>Mở {c.saved.code}<ArrowUpRight /></Link></Button>
                    : <Button size="sm" variant="primary" onClick={() => void saveDraft(i, ci, c)}>Lưu nháp</Button>}
                  {!c.saved && <Button asChild size="sm" variant="ghost"><Link href={c.open}>Tự nhập trên màn</Link></Button>}
                </div>
              </div>
            )))}
            {m.error && <p className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">{m.error}</p>}
          </div>
        )))}
      </div>
      <Composer staff={staff} busy={busy} onSend={send} onStop={() => stop.current?.abort()} />
    </SheetFrame>
  );
}

function Fragment2({ label, value }: { label: string; value: string }) {
  return <><dt className="text-muted">{label}</dt><dd className="text-text">{value || '—'}</dd></>;
}

const mentionText = (text: string, staffName: (h: string) => string | null): ReactNode[] =>
  text.split(/(@[a-z-]+)/g).map((part, i) => {
    const name = part.startsWith('@') ? staffName(part.slice(1)) : null;
    return name ? <span key={i} className="font-medium text-link">@{name}</span> : part;
  });

function Starters({ path, project, onPick }: { path: string; project: string | null; onPick: (t: string) => void }) {
  const [items, setItems] = useState<string[]>([]);
  useEffect(() => { api<string[]>(`/api/chat/starters?path=${encodeURIComponent(path)}${project ? `&project=${encodeURIComponent(project)}` : ''}`).then(setItems, () => setItems([])); }, [path, project]);
  return (
    <div className="flex h-full flex-col justify-end gap-2 pb-2">
      {items.map((t) => <button key={t} type="button" onClick={() => onPick(t)} className="rounded-xl border border-border px-3 py-2 text-left text-sm text-text-2 transition-colors hover:border-border-strong hover:bg-surface">{t}</button>)}
    </div>
  );
}

function Composer({ staff, busy, onSend, onStop }: { staff: Staff[]; busy: boolean; onSend: (text: string, files: File[]) => Promise<void>; onStop: () => void }) {
  const [text, setText] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [drag, setDrag] = useState(false);
  const [pick, setPick] = useState<{ q: string; at: number; i: number } | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const filePick = useRef<HTMLInputElement>(null);
  const voice = useVoice((t) => insert(t));
  // Where the caret goes once the new text is in the box; set before the next keystroke can land.
  const caret = useRef<number | null>(null);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
    if (caret.current !== null) { el.focus(); el.setSelectionRange(caret.current, caret.current); caret.current = null; }
  }, [text]);

  const add = (list: FileList | File[]) => {
    const next = [...files, ...Array.from(list)];
    const big = next.find((f) => f.size > MAX_FILE_BYTES);
    if (big) toast.error(`${big.name} quá 20 MB.`);
    setFiles(next.filter((f) => f.size <= MAX_FILE_BYTES).slice(0, MAX_FILES));
  };

  function insert(t: string) {
    const el = box.current;
    const at = el?.selectionStart ?? text.length;
    const before = text.slice(0, at);
    const glue = before && !/\s$/.test(before) ? ' ' : '';
    caret.current = before.length + glue.length + t.length;
    setText(`${before}${glue}${t}${text.slice(at)}`);
  }

  // A name or handle starting with what was typed beats one that only contains it («@ke» is Kế toán, not thiết kế).
  const matches = useMemo(() => {
    if (!pick) return [];
    const q = fold(pick.q);
    const score = (s: Staff) => { const words = fold(`${s.name} ${s.handle.replace(/-/g, ' ')}`); return fold(s.name).startsWith(q) || s.handle.startsWith(q) ? 0 : words.split(/\s+/).some((w) => w.startsWith(q)) ? 1 : words.includes(q) ? 2 : 9; };
    return staff.map((s) => ({ s, n: score(s) })).filter((x) => x.n < 9).sort((a, b) => a.n - b.n).slice(0, 8).map((x) => x.s);
  }, [pick, staff]);

  const onChange = (v: string, caret: number) => {
    setText(v);
    const m = /(^|\s)@([\p{L}\d-]*)$/u.exec(v.slice(0, caret));
    setPick(m ? { q: m[2]!, at: caret - m[2]!.length - 1, i: 0 } : null);
  };

  const choose = (s: Staff) => {
    if (!pick) return;
    const end = pick.at + 1 + pick.q.length;
    const v = `${text.slice(0, pick.at)}@${s.handle} ${text.slice(end)}`;
    caret.current = pick.at + s.handle.length + 2;
    setText(v);
    setPick(null);
  };

  const submit = () => {
    const t = text.trim();
    if (!t || busy) return;
    void onSend(t, files);
    setText('');
    setFiles([]);
  };

  return (
    <div
      className="relative shrink-0 border-t border-border p-3"
      onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
      onDragLeave={() => setDrag(false)}
      onDrop={(e) => { e.preventDefault(); setDrag(false); add(e.dataTransfer.files); }}
    >
      {drag && <div className="pointer-events-none absolute inset-2 z-10 flex items-center justify-center rounded-2xl border-2 border-dashed border-rail-accent bg-blue-soft text-sm font-medium text-link">Thả tệp vào đây</div>}
      {pick && !!matches.length && (
        <div className="absolute inset-x-3 bottom-full mb-2 overflow-hidden rounded-xl border border-border bg-card shadow-lg" role="listbox">
          {matches.map((s, i) => (
            <button key={s.handle} type="button" role="option" aria-selected={i === pick.i} onMouseDown={(e) => { e.preventDefault(); choose(s); }}
              className={cn('flex w-full flex-col items-start px-3 py-2 text-left', i === pick.i ? 'bg-surface' : 'hover:bg-surface')}>
              <span className="text-sm font-medium text-text">{s.name}</span>
              <span className="line-clamp-1 text-xs text-muted">{s.role}</span>
            </button>
          ))}
        </div>
      )}
      <div className="rounded-2xl border border-border bg-card focus-within:border-border-strong">
        {!!files.length && (
          <div className="flex flex-wrap gap-2 px-3 pt-3">
            {files.map((f, i) => <FileChip key={`${f.name}-${i}`} file={f} onRemove={() => setFiles(files.filter((_, j) => j !== i))} />)}
          </div>
        )}
        {voice.state === 'idle' ? (
          <textarea
            ref={box}
            rows={1}
            value={text}
            placeholder="Hỏi, hoặc gõ @ để giao việc cho nhân sự số"
            className="block max-h-[200px] w-full resize-none bg-transparent px-3 pt-3 pb-1 text-sm text-text outline-none placeholder:text-faint"
            onChange={(e) => onChange(e.target.value, e.target.selectionStart)}
            onPaste={(e) => { const imgs = Array.from(e.clipboardData.files); if (imgs.length) { e.preventDefault(); add(imgs); } }}
            onKeyDown={(e) => {
              if (pick && matches.length) {
                if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setPick({ ...pick, i: (pick.i + (e.key === 'ArrowDown' ? 1 : matches.length - 1)) % matches.length }); return; }
                if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); choose(matches[pick.i]!); return; }
                if (e.key === 'Escape') { setPick(null); return; }
              }
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit(); }
            }}
          />
        ) : (
          <div className="flex h-11 items-center gap-3 px-3 text-sm text-text-2">
            {voice.state === 'recording'
              ? <><span className="size-2.5 animate-pulse rounded-full bg-danger" /><span className="tabular-nums">{voice.time}</span><Level value={voice.level} /></>
              : <><Loader2 className="size-4 animate-spin" />Đang chuyển giọng nói thành chữ…</>}
          </div>
        )}
        <div className="flex items-center gap-1 px-2 pb-2">
          <input ref={filePick} type="file" multiple hidden onChange={(e) => { if (e.target.files) add(e.target.files); e.target.value = ''; }} />
          <Button variant="ghost" size="sm" title="Đính kèm ảnh, tệp" onClick={() => filePick.current?.click()} disabled={voice.state !== 'idle'}><Paperclip /></Button>
          <Button variant="ghost" size="sm" title="Gọi nhân sự số" onClick={() => { insert('@'); setPick({ q: '', at: (box.current?.selectionStart ?? text.length), i: 0 }); }} disabled={voice.state !== 'idle'}><AtSign /></Button>
          <div className="ml-auto flex items-center gap-1">
            {voice.state === 'recording'
              ? <><Button variant="ghost" size="sm" title="Huỷ" onClick={voice.cancel}><X /></Button><Button size="sm" variant="primary" title="Dừng và chuyển thành chữ" onClick={voice.stop}><Square className="fill-current" /></Button></>
              : <Button variant="ghost" size="sm" title="Nói thay vì gõ" onClick={voice.start} disabled={voice.state !== 'idle'}><Mic /></Button>}
            {busy
              ? <Button size="sm" variant="secondary" title="Dừng trả lời" onClick={onStop}><Square className="fill-current" /></Button>
              : <Button size="sm" variant="primary" title="Gửi (Enter)" onClick={submit} disabled={!text.trim() || voice.state !== 'idle'}><ArrowUp /></Button>}
          </div>
        </div>
      </div>
    </div>
  );
}

function FileChip({ file, onRemove }: { file: File; onRemove: () => void }) {
  const url = useMemo(() => (file.type.startsWith('image/') ? URL.createObjectURL(file) : null), [file]);
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);
  return (
    <span className="group relative flex items-center gap-2 rounded-lg border border-border bg-surface py-1 pr-7 pl-1 text-xs text-text-2">
      {url
        // eslint-disable-next-line @next/next/no-img-element -- a local preview of a file not yet uploaded
        ? <img src={url} alt="" className="size-8 rounded object-cover" />
        : <span className="flex size-8 items-center justify-center rounded bg-card"><FileText className="size-4" /></span>}
      <span className="max-w-32 truncate">{file.name}</span>
      <button type="button" aria-label={`Bỏ ${file.name}`} onClick={onRemove} className="absolute top-1/2 right-1.5 -translate-y-1/2 rounded p-0.5 text-muted hover:bg-card hover:text-text"><X className="size-3.5" /></button>
    </span>
  );
}

function Level({ value }: { value: number }) {
  return <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-2"><span className="block h-full rounded-full bg-rail-accent transition-[width] duration-75" style={{ width: `${Math.round(value * 100)}%` }} /></span>;
}

/** Records from the microphone, then the server turns it into text that lands in the box for the person to check. */
function useVoice(onText: (t: string) => void) {
  const [state, setState] = useState<'idle' | 'recording' | 'sending'>('idle');
  const [secs, setSecs] = useState(0);
  const [level, setLevel] = useState(0);
  const rec = useRef<{ media: MediaRecorder; chunks: Blob[]; stream: MediaStream; timer: number; raf: number; ctx: AudioContext; keep: boolean } | null>(null);

  const finish = () => {
    const r = rec.current;
    if (!r) return;
    clearInterval(r.timer);
    cancelAnimationFrame(r.raf);
    r.stream.getTracks().forEach((t) => t.stop());
    void r.ctx.close();
  };

  const start = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const type = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'].find((t) => MediaRecorder.isTypeSupported(t));
      const media = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
      const ctx = new AudioContext();
      const analyser = ctx.createAnalyser();
      ctx.createMediaStreamSource(stream).connect(analyser);
      const data = new Uint8Array(analyser.fftSize);
      const r = { media, chunks: [] as Blob[], stream, ctx, keep: true, timer: 0, raf: 0 };
      const tick = () => {
        analyser.getByteTimeDomainData(data);
        let peak = 0;
        for (const v of data) peak = Math.max(peak, Math.abs(v - 128));
        setLevel(Math.min(1, peak / 64));
        r.raf = requestAnimationFrame(tick);
      };
      tick();
      media.ondataavailable = (e) => { if (e.data.size) r.chunks.push(e.data); };
      media.onstop = async () => {
        finish();
        if (!r.keep || !r.chunks.length) { setState('idle'); return; }
        setState('sending');
        const fd = new FormData();
        fd.append('audio', new Blob(r.chunks, { type: media.mimeType }), media.mimeType.includes('mp4') ? 'voice.mp4' : 'voice.webm');
        try {
          const { text } = await api<{ text: string }>('/api/chat/transcribe', { method: 'POST', body: fd });
          if (text) onText(text);
          else toast.error('Không nghe rõ, thử nói lại.');
        } catch (e) {
          toast.error((e as Error).message);
        }
        setState('idle');
      };
      setSecs(0);
      r.timer = window.setInterval(() => setSecs((s) => s + 1), 1000);
      rec.current = r;
      media.start();
      setState('recording');
    } catch {
      toast.error('Chưa dùng được micro: hãy cho phép trình duyệt truy cập micro.');
    }
  };

  useEffect(() => () => { if (rec.current?.media.state === 'recording') { rec.current.keep = false; rec.current.media.stop(); } }, []);

  return {
    state, level, start: () => void start(),
    time: `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`,
    stop: () => rec.current?.media.stop(),
    cancel: () => { if (rec.current) { rec.current.keep = false; rec.current.media.stop(); } },
  };
}
