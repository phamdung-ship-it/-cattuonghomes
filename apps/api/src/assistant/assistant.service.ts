import { Inject, Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { param } from '../cost/control';
import type { Prisma } from '../generated/prisma/client';
import { aiBase, aiKey } from '../intake/ai-key';
import { projectFacts, type Fact } from './facts';
import { MODELS } from '../intake/reader';
import { vnDay } from '../positions/positions';
import { PrismaService } from '../prisma.service';
import { retrieve, runIndex, type Passage } from './knowledge';
import { asksPersonal, recordAiCall, setAiSink, type AiTask, type CallRecord, type Refusal } from './usage';

export interface Asked { question: string; projectCode: string | null; referenceOn: string; userId: string | null; seat: string | null; task?: AiTask }
export interface Answered {
  id: string; code: string; status: CallRecord['status']; refusal: Refusal | null; answer: string;
  passages: Omit<Passage, 'sourceId' | 'chunkId'>[]; expired: { title: string; href: string }[]; sources: { label: string; href: string; expired?: boolean }[];
}

/** SCR-AI-01 quick questions (the customer's YD-… intents), answered from the project's records. */
export const QUICK = [
  'Dự án đang ở giai đoạn nào, mốc tiếp theo là gì?',
  'Các hợp đồng đang thực hiện, giá trị và đã thanh toán?',
  'Việc nào đang quá hạn?',
  'Phiếu không phù hợp nào chưa đóng?',
  'Rủi ro nào đang mở?',
  'Dự án đã có những văn bản pháp lý nào?',
];

const SCHEMA = {
  type: 'object', additionalProperties: false, required: ['answer', 'sources', 'inScope'],
  properties: { answer: { type: 'string' }, sources: { type: 'array', items: { type: 'integer' } }, inScope: { type: 'boolean' } },
};

/** Trợ lý AI: retrieval first, then the light model words an answer from the numbered lines only. */
@Injectable()
export class AssistantService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('Assistant');
  private timer?: NodeJS.Timeout;
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  onModuleInit() {
    setAiSink((c) => recordAiCall(this.prisma, c));
    if (process.env.NODE_ENV === 'test') return;
    // SCR-AI-03: sources follow approvals by a nightly run; «Chạy lại toàn bộ» is the on-demand one.
    this.timer = setInterval(() => void this.nightly().catch((e: Error) => this.log.warn(`index: ${e.message}`)), 60 * 60_000);
    this.timer.unref();
  }

  onModuleDestroy() {
    clearInterval(this.timer);
  }

  private async nightly() {
    const today = vnDay(new Date());
    if (await this.prisma.aiIndexRun.count({ where: { trigger: 'AUTO', startedAt: { gte: new Date(`${today}T00:00:00+07:00`) } } })) return;
    await runIndex(this.prisma, 'AUTO', null);
  }

  /** Đồng spent this month and the cap TS-AI-TRAN-CHI-PHI-THANG; past the cap only retrieval runs (BR-937). */
  async month(now = new Date()) {
    const start = new Date(`${vnDay(now).slice(0, 7)}-01T00:00:00+07:00`);
    const [sum, cap] = await Promise.all([this.prisma.aiCall.aggregate({ where: { createdAt: { gte: start } }, _sum: { costVnd: true } }), param(this.prisma, 'TS-AI-TRAN-CHI-PHI-THANG', 5_000_000)]);
    return { spent: Number(sum._sum.costVnd ?? 0), cap };
  }

  async usedToday(userId: string) {
    const today = vnDay(new Date());
    const [used, quota] = await Promise.all([
      this.prisma.aiCall.count({ where: { userId, task: 'ASK', createdAt: { gte: new Date(`${today}T00:00:00+07:00`) }, OR: [{ refusal: null }, { refusal: { not: 'QUOTA' } }] } }),
      param(this.prisma, 'TS-AI-LUOT-NGAY', 30),
    ]);
    return { used, quota };
  }

  async ask(a: Asked): Promise<Answered> {
    const task = a.task ?? 'ASK';
    const base = { task, userId: a.userId, seat: a.seat, projectCode: a.projectCode, referenceOn: a.referenceOn, question: a.question } as const;
    const refuse = async (refusal: Refusal, answer: string) => this.done({ ...base, model: '', status: 'REFUSED', refusal, answer }, [], [], []);
    if (asksPersonal(a.question)) return refuse('PERSONAL_DATA', 'Câu hỏi đòi dữ liệu cá nhân; Trợ lý AI không trả lời.');
    if (task === 'ASK' && a.userId) {
      const q = await this.usedToday(a.userId);
      if (q.used >= q.quota) return refuse('QUOTA', `Đã dùng hết ${q.quota} lượt hôm nay.`);
    }
    const { valid, expired } = await retrieve(this.prisma, a.question, a.referenceOn, a.projectCode);
    // Live records describe today only; a past reference date answers from dated sources alone.
    const facts: Fact[] = a.projectCode && a.referenceOn >= vnDay(new Date()) ? await projectFacts(this.prisma, a.projectCode) : [];
    const lines = [...valid.map((p) => ({ kind: p.title, text: p.text, href: p.href, expired: false })), ...facts.map((f) => ({ ...f, expired: false }))];
    const { spent, cap } = await this.month();
    if (!aiKey() || spent >= cap) {
      if (!valid.length) return refuse(aiKey() ? 'NO_BASIS' : 'NO_KEY', aiKey() ? 'Không có căn cứ còn hiệu lực tại ngày tham chiếu.' : 'Chưa cấu hình dịch vụ AI; không có đoạn nguồn phù hợp.');
      return this.done({ ...base, model: '', status: 'FALLBACK' }, valid, expired, valid.map((p) => ({ label: p.title, href: p.href })));
    }
    if (!lines.length) return refuse('NO_BASIS', 'Không có căn cứ còn hiệu lực tại ngày tham chiếu.');
    const started = Date.now();
    const model = MODELS.light();
    try {
      const res = await fetch(`${aiBase()}/v1/responses`, {
        method: 'POST', signal: AbortSignal.timeout(60_000),
        headers: { 'content-type': 'application/json', authorization: `Bearer ${aiKey()}` },
        body: JSON.stringify({
          model,
          instructions: `Bạn trả lời câu hỏi về dự án và quy định của Khối Home chỉ bằng các dòng được đánh số dưới đây; ngày tham chiếu ${a.referenceOn}. Trả lời ngắn bằng tiếng Việt, tối đa 5 câu. Không suy đoán, không nêu tên hay thông tin cá nhân. Nếu các dòng không đủ căn cứ, nói rõ. inScope=false khi câu hỏi không thuộc công việc của dự án, quy định hay danh mục. sources: số thứ tự các dòng đã dùng.`,
          input: [{ role: 'user', content: [{ type: 'input_text', text: `${lines.map((l, i) => `${i}. [${l.kind}] ${l.text}`).join('\n')}\n\nCâu hỏi: ${a.question}` }] }],
          text: { format: { type: 'json_schema', name: 'answer', strict: true, schema: SCHEMA } },
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as { output?: { type: string; content?: { type: string; text?: string }[] }[]; usage?: { input_tokens?: number; output_tokens?: number; input_tokens_details?: { cached_tokens?: number } } };
      const raw = (json.output ?? []).filter((o) => o.type === 'message').flatMap((o) => o.content ?? []).filter((c) => c.type === 'output_text').map((c) => c.text ?? '').join('');
      const parsed = JSON.parse(raw || '{"answer":"","sources":[],"inScope":true}') as { answer: string; sources: number[]; inScope: boolean };
      const used = [...new Set(parsed.sources)].map((i) => lines[i]).filter((l): l is (typeof lines)[number] => !!l);
      const t = { model, inputTokens: json.usage?.input_tokens, outputTokens: json.usage?.output_tokens, cacheRead: json.usage?.input_tokens_details?.cached_tokens, durationMs: Date.now() - started };
      if (!parsed.inScope) return this.done({ ...base, ...t, status: 'REFUSED', refusal: 'OUT_OF_SCOPE', answer: 'Câu hỏi ngoài phạm vi Trợ lý AI.' }, [], [], []);
      if (!used.length) return this.done({ ...base, ...t, status: 'REFUSED', refusal: 'NO_BASIS', answer: parsed.answer || 'Không có căn cứ còn hiệu lực tại ngày tham chiếu.' }, valid, expired, []);
      return this.done({ ...base, ...t, status: 'OK', answer: parsed.answer }, valid, expired, used.map((l) => ({ label: `${l.kind}: ${l.text}`.slice(0, 160), href: l.href })));
    } catch (e) {
      this.log.warn(`ask: ${(e as Error).message}`);
      const err = { ...base, model, durationMs: Date.now() - started, error: (e as Error).message.slice(0, 200) };
      if (!valid.length) return this.done({ ...err, status: 'ERROR', answer: 'Dịch vụ AI đang bận, thử lại sau.' }, [], expired, []);
      return this.done({ ...err, status: 'FALLBACK' }, valid, expired, valid.map((p) => ({ label: p.title, href: p.href })));
    }
  }

  private async done(c: CallRecord, valid: Passage[], expired: Passage[], sources: Answered['sources']): Promise<Answered> {
    const warn = [...new Map(expired.map((p) => [p.sourceId, { title: p.title, href: p.href }])).values()];
    const row = await recordAiCall(this.prisma, { ...c, sources: [...sources, ...warn.map((w) => ({ label: w.title, href: w.href, expired: true }))] as unknown as Prisma.InputJsonValue });
    return {
      id: row.id, code: row.code, status: c.status, refusal: c.refusal ?? null, answer: c.answer ?? '',
      passages: valid.map(({ sourceId: _s, chunkId: _c, ...p }) => p), expired: warn, sources,
    };
  }
}
