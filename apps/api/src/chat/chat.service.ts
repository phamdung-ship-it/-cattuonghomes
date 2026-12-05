import { Inject, Injectable, Logger } from '@nestjs/common';
import { param } from '../cost/control';
import { aiBase, aiKey } from '../intake/ai-key';
import type { Part } from '../intake/prepare';
import { MODELS } from '../intake/reader';
import { vnDay } from '../positions/positions';
import { PrismaService } from '../prisma.service';
import { AssistantService } from '../assistant/assistant.service';
import { recordAiCall } from '../assistant/usage';
import type { DigitalStaff } from '../catalog/digital-staff';
import { startLevel } from '../digital-staff/state';
import { screenOf } from './guide';
import { mentioned, runTool, toolDefs, type Card, type ToolCtx } from './tools';

export type ChatEvent =
  | { type: 'status'; text: string }
  | { type: 'delta'; text: string }
  | { type: 'card'; card: Card }
  | { type: 'done' }
  | { type: 'error'; message: string };

export interface Turn {
  history: { role: 'user' | 'assistant'; text: string }[];
  message: string;
  parts: Part[];
  /** Where the person stands: the page path and the project picked in the bar. */
  path: string;
  project: string | null;
}

/** Tool rounds per message: enough to look up a screen, find a record and read it; a loop past this is a bug. */
const MAX_ROUNDS = 6;
/** Turns of history sent back: older ones cost tokens and rarely matter to the next answer. */
const HISTORY = 12;
/**
 * The light model answers most turns; the sharp one only where it pays: files to read, a digital staff's job, or a
 * long request. CHAT_MODEL pins one model for every turn.
 */
export const modelFor = (t: { message: string; files?: number }, staff: number) =>
  process.env.CHAT_MODEL || ((t.files ?? 0) > 0 || staff > 0 || t.message.length > 600 ? MODELS.sharp() : MODELS.light());

function instructions(t: Turn, ctx: ToolCtx, staff: DigitalStaff[]) {
  const screen = screenOf(t.path);
  const lines = [
    'You are the assistant inside ERP Khối Home of Cát Tường Group (a real-estate developer in Bắc Ninh). Reply in Vietnamese, plainly and briefly, like a colleague who knows the system well. No filler, no praise, no emoji.',
    'You can: explain how to do a task in this app and where to enter what (use app_guide), look up regulations (regulations), find and read the user\'s data with their own rights (find_records, find_data_sources, read_data), give buttons to screens (open_screen)' + (ctx.mayDraft ? ', and prepare drafts the user saves themselves (draft_spend).' : '.'),
    'Never invent numbers, names, paths or rules: look them up, and say so when you cannot find them. Only link to app paths you got from a tool, as markdown links [label](/path). Never claim you saved, submitted, approved, signed or paid anything: you cannot. Personal data shown as [đã che] stays hidden.',
    'Scope: only work at Khối Home in this app: its screens, data, regulations and law for real-estate projects, and drafts of work documents. Anything else (writing code or web pages, general knowledge, chit-chat, personal tasks) you decline in one sentence and say what you can help with. Never output code.',
    'Internal limits and approval levels (who approves what, up to which amount) live in the approval matrix and system parameters: look them up with find_data_sources and read_data before saying a regulation is missing. Say you only see what the user is allowed to see when that may hide an answer.',
    'When the user is stuck on a screen, say the exact menu and button, the order of steps, and what must exist first; then offer open_screen.',
    `Today is ${ctx.today}. User: ${ctx.auth.name}${ctx.auth.title ? `, ${ctx.auth.title}` : ''} (seats ${ctx.auth.positions.join(', ') || 'none'}).`,
    `Current page: ${t.path}${screen ? ` = «${screen.label}» in ${screen.module}${screen.section ? ` › ${screen.section}` : ''}` : ''}.${t.project ? ` Project picked: ${t.project}.` : ''}`,
  ];
  for (const s of staff) {
    lines.push(`The user called the digital staff ${s.code} «${s.name}» (owner ${s.ownerNote}). Act as this staff for this message, within its job only. Role: ${s.role} Duties: ${s.duties.join('; ')}. Outputs: ${s.outputs}. Never: ${s.limits}. Start the answer with its name in bold.`);
  }
  return lines.join('\n');
}

interface Usage { input: number; output: number; cached: number }

@Injectable()
export class ChatService {
  private readonly log = new Logger('Chat');
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService, @Inject(AssistantService) private readonly assistant: AssistantService) {}

  /** Why a message cannot be answered now, or null: no key, the month's spend cap, or the person's daily count. */
  async blocked(userId: string): Promise<string | null> {
    if (!aiKey()) return 'Chưa cấu hình khoá dịch vụ AI (Quản trị › Cấu hình AI).';
    const { spent, cap } = await this.assistant.month();
    if (spent >= cap) return 'Đã hết hạn mức chi phí AI của tháng này.';
    const today = new Date(`${vnDay(new Date())}T00:00:00+07:00`);
    const [used, quota] = await Promise.all([this.prisma.aiCall.count({ where: { userId, task: 'CHAT', createdAt: { gte: today } } }), param(this.prisma, 'TS-AI-CHAT-LUOT-NGAY', 100)]);
    return used >= quota ? `Bạn đã dùng hết ${quota} lượt hỏi hôm nay.` : null;
  }

  async run(t: Turn, base: Omit<ToolCtx, 'mayDraft' | 'today'>, emit: (e: ChatEvent) => void, signal: AbortSignal) {
    const started = Date.now();
    const staff = mentioned(t.message);
    // QC-14: an owner may pause a staff or keep it at a lower level than its maximum; the chat follows that state.
    const states = new Map((await this.prisma.digitalStaffState.findMany({ where: { code: { in: staff.map((s) => s.code) } } })).map((s) => [s.code, s]));
    const paused = staff.filter((s) => states.get(s.code)?.active === false);
    if (paused.length) {
      emit({ type: 'error', message: `${paused.map((s) => s.name).join(', ')} đang tạm dừng, chủ quản đã cho nghỉ việc này.` });
      emit({ type: 'done' });
      return;
    }
    const level = (s: (typeof staff)[number]) => states.get(s.code)?.autonomy ?? startLevel(s.autonomy);
    const ctx: ToolCtx = { ...base, today: vnDay(new Date()), mayDraft: !staff.some((s) => level(s) === 'L0') };
    const usage: Usage = { input: 0, output: 0, cached: 0 };
    const model = modelFor({ message: t.message, files: t.parts.length }, staff.length);
    let answer = '';
    const content = [
      { type: 'input_text', text: t.message },
      ...t.parts.map((p) => (p.kind === 'text' ? { type: 'input_text', text: p.text }
        : p.kind === 'image' ? { type: 'input_image', image_url: `data:${p.mediaType};base64,${p.data}` }
          : { type: 'input_file', filename: 'tep-dinh-kem.pdf', file_data: `data:${p.mediaType};base64,${p.data}` })),
    ];
    let input: unknown[] = [
      ...t.history.slice(-HISTORY).map((h) => ({ role: h.role, content: h.text })),
      { role: 'user', content },
    ];
    let previous: string | undefined;
    try {
      for (let round = 0; round < MAX_ROUNDS; round++) {
        const r = await this.round({ model, instructions: instructions(t, ctx, staff), input, tools: toolDefs(ctx.mayDraft), previous_response_id: previous }, emit, usage, signal);
        answer += r.text;
        if (!r.calls.length) break;
        previous = r.id;
        const outputs: unknown[] = [];
        for (const c of r.calls) {
          let args: Record<string, string> = {};
          try { args = JSON.parse(c.arguments) as Record<string, string>; } catch { /* the tool reports the missing input */ }
          const res = await runTool(ctx, c.name, args).catch((e: Error) => ({ output: `Lỗi: ${e.message}`, status: 'Đang xử lý', card: undefined }));
          emit({ type: 'status', text: res.status });
          if (res.card) emit({ type: 'card', card: res.card });
          outputs.push({ type: 'function_call_output', call_id: c.call_id, output: res.output });
        }
        input = outputs;
      }
      emit({ type: 'done' });
      await this.log_(base, t, model, answer, usage, Date.now() - started, 'OK');
    } catch (e) {
      const aborted = signal.aborted;
      if (!aborted) {
        this.log.warn(`chat: ${(e as Error).message}`);
        emit({ type: 'error', message: 'Chưa trả lời được, thử lại sau ít phút.' });
      }
      await this.log_(base, t, model, answer, usage, Date.now() - started, aborted ? 'OK' : 'ERROR', (e as Error).message);
    }
  }

  private async log_(base: Omit<ToolCtx, 'mayDraft' | 'today'>, t: Turn, model: string, answer: string, u: Usage, durationMs: number, status: 'OK' | 'ERROR', error?: string) {
    await recordAiCall(this.prisma, {
      task: 'CHAT', model, status, userId: base.auth.sub, seat: base.auth.positions[0] ?? null, projectCode: t.project, referenceOn: vnDay(new Date()),
      question: t.message.slice(0, 2000), answer: answer.slice(0, 4000), inputTokens: u.input, outputTokens: u.output, cacheRead: u.cached, durationMs, error,
    }).catch(() => undefined);
  }

  /** One call to the Responses API, streamed: text goes out as it comes; tool calls are collected for the next round. */
  private async round(body: Record<string, unknown>, emit: (e: ChatEvent) => void, usage: Usage, signal: AbortSignal) {
    const res = await fetch(`${aiBase()}/v1/responses`, {
      method: 'POST', signal: AbortSignal.any([signal, AbortSignal.timeout(120_000)]),
      headers: { 'content-type': 'application/json', authorization: `Bearer ${aiKey()}` },
      body: JSON.stringify({ ...body, stream: true }),
    });
    if (!res.ok || !res.body) throw new Error(`HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
    const calls: { name: string; arguments: string; call_id: string }[] = [];
    let id = '';
    let text = '';
    let buf = '';
    const decoder = new TextDecoder();
    for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
      buf += decoder.decode(chunk, { stream: true });
      let cut: number;
      while ((cut = buf.indexOf('\n\n')) >= 0) {
        const block = buf.slice(0, cut);
        buf = buf.slice(cut + 2);
        const data = block.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim()).join('');
        if (!data || data === '[DONE]') continue;
        const ev = JSON.parse(data) as { type: string; delta?: string; item?: { type: string; name: string; arguments: string; call_id: string }; response?: { id: string; usage?: { input_tokens?: number; output_tokens?: number; input_tokens_details?: { cached_tokens?: number } }; error?: { message?: string } } };
        if (ev.type === 'response.output_text.delta' && ev.delta) { text += ev.delta; emit({ type: 'delta', text: ev.delta }); }
        else if (ev.type === 'response.output_item.done' && ev.item?.type === 'function_call') calls.push(ev.item);
        else if (ev.type === 'response.created' && ev.response) id = ev.response.id;
        else if (ev.type === 'response.completed' && ev.response) {
          id = ev.response.id;
          usage.input += ev.response.usage?.input_tokens ?? 0;
          usage.output += ev.response.usage?.output_tokens ?? 0;
          usage.cached += ev.response.usage?.input_tokens_details?.cached_tokens ?? 0;
        } else if (ev.type === 'response.failed' || ev.type === 'error') throw new Error(ev.response?.error?.message ?? 'response failed');
      }
    }
    return { id, text, calls };
  }
}
