import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { useApp } from './harness';

/** A stand-in for the Responses API: the first round asks for the tools queued in `calls`, the next one answers. */
let calls: { name: string; args: Record<string, string> }[] = [];
const seen: Record<string, unknown>[] = [];
let stub: Server;

const sse = (events: object[]) => events.map((e) => `event: x\ndata: ${JSON.stringify(e)}\n\n`).join('');

beforeAll(async () => {
  stub = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      if (req.url?.startsWith('/v1/audio/transcriptions')) {
        res.setHeader('content-type', 'application/json');
        res.end(JSON.stringify({ text: ' Lập đề nghị chi tiền điện tháng 11 ' }));
        return;
      }
      const body = JSON.parse(raw) as Record<string, unknown>;
      seen.push(body);
      res.setHeader('content-type', 'text/event-stream');
      const id = `resp_${seen.length}`;
      if (!body.previous_response_id && calls.length) {
        res.end(sse([
          { type: 'response.created', response: { id } },
          ...calls.map((c, i) => ({ type: 'response.output_item.done', item: { type: 'function_call', name: c.name, arguments: JSON.stringify(c.args), call_id: `call_${i}` } })),
          { type: 'response.completed', response: { id, usage: { input_tokens: 100, output_tokens: 10 } } },
        ]));
        return;
      }
      res.end(sse([
        { type: 'response.created', response: { id } },
        { type: 'response.output_text.delta', delta: 'Vào ' },
        { type: 'response.output_text.delta', delta: 'Đề nghị chi.' },
        { type: 'response.completed', response: { id, usage: { input_tokens: 50, output_tokens: 5 } } },
      ]));
    });
  });
  await new Promise<void>((ok) => stub.listen(0, ok));
  process.env.OPENAI_API_KEY = 'test-key';
  process.env.OPENAI_BASE_URL = `http://127.0.0.1:${(stub.address() as AddressInfo).port}`;
});

afterAll(() => {
  stub.close();
  delete process.env.OPENAI_API_KEY;
  delete process.env.OPENAI_BASE_URL;
  delete process.env.CHAT_SELF_URL;
});

const events = (text: string) => text.split('\n\n').filter((b) => b.startsWith('data: ')).map((b) => JSON.parse(b.slice(6)) as { type: string; text?: string; card?: Record<string, unknown>; message?: string });

describe('chat', () => {
  const { ctx, http, signInAs } = useApp();
  const send = (cookie: string, message: string, extra: Record<string, unknown> = {}) =>
    http().post('/chat').set('Cookie', cookie).field('payload', JSON.stringify({ message, history: [], path: '/de-nghi-chi', project: null, ...extra })).buffer(true).parse((res, cb) => { let t = ''; res.on('data', (c: Buffer) => { t += c.toString(); }); res.on('end', () => cb(null, t)); });

  it('looks the task up in the guide, then streams the answer and a draft card, and logs the turn', async () => {
    process.env.CHAT_SELF_URL = `http://127.0.0.1:${(ctx.app.getHttpServer().address() as AddressInfo).port}`;
    const { cookie, user } = await signInAs('kt', ['HOME-FIN-02']);
    await ctx.prisma.legalEntity.create({ data: { code: 'CT', name: 'Công ty CP Cát Tường' } });
    calls = [
      { name: 'app_guide', args: { query: 'lập đề nghị chi' } },
      { name: 'draft_spend', args: { kind: 'EXPENSE', payee: 'Điện lực Bắc Ninh', purpose: 'Tiền điện tháng 11', amount: '3.200.000', dueOn: '2026-12-10', projectCode: '', entityCode: 'CT', invoiceNo: '' } },
    ];
    const res = await send(cookie, 'Lập đề nghị chi tiền điện tháng 11 giúp tôi').expect(200).expect('Content-Type', /event-stream/);
    const ev = events(res.body as string);
    expect(ev.filter((e) => e.type === 'delta').map((e) => e.text).join('')).toBe('Vào Đề nghị chi.');
    const draft = ev.find((e) => e.type === 'card')!.card!;
    expect(draft).toMatchObject({ type: 'draft', path: '/finance/spends', body: { kind: 'EXPENSE', amount: '3200000', dueOn: '2026-12-10' } });
    expect(ev.at(-1)!.type).toBe('done');
    // The guide answer went back to the model as the tool's output.
    const second = seen.at(-1)! as { input: { type: string; output: string }[]; previous_response_id: string };
    expect(second.previous_response_id).toBe(`resp_${seen.length - 1}`);
    expect(second.input[0]!.output).toContain('sections');
    // The draft card saves through the normal endpoint, as the person.
    await http().post('/finance/spends').set('Cookie', cookie).send(draft.body as object).expect(201);
    const log = await ctx.prisma.aiCall.findFirst({ where: { userId: user.id, task: 'CHAT' } });
    expect(log).toMatchObject({ status: 'OK', inputTokens: 150, outputTokens: 15 });
  });

  it('reads data only through declared routes, as the user', async () => {
    process.env.CHAT_SELF_URL = `http://127.0.0.1:${(ctx.app.getHttpServer().address() as AddressInfo).port}`;
    const { cookie } = await signInAs('nv', []);
    calls = [{ name: 'read_data', args: { path: '/finance/spends', query: '' } }, { name: 'read_data', args: { path: '/auth/me/../../secret', query: '' } }];
    await send(cookie, 'Có đề nghị chi nào của tôi?').expect(200);
    const outputs = (seen.at(-1)! as { input: { output: string }[] }).input.map((i) => i.output);
    expect(outputs[0]).toContain('"items"');
    expect(outputs[1]).toContain('Không có đường dẫn này');
  });

  it('lets an @ digital staff speak, without drafts for a suggest-only one', async () => {
    const { cookie } = await signInAs('pmo', ['HOME-PMO-03']);
    calls = [];
    await send(cookie, '@thiet-ke soát giúp bộ bản vẽ này').expect(200);
    const body = seen.at(-1)! as { instructions: string; tools: { name: string }[] };
    expect(body.instructions).toContain('HOME-AI-02');
    expect(body.tools.map((t) => t.name)).not.toContain('draft_spend');
    expect((await http().get('/chat/staff').set('Cookie', cookie).expect(200)).body).toHaveLength(13);
    await ctx.prisma.digitalStaffState.create({ data: { code: 'HOME-AI-02', active: false, autonomy: 'L0' } });
    const ev = events((await send(cookie, '@thiet-ke soát lại').expect(200)).body as string);
    expect(ev[0]).toMatchObject({ type: 'error', message: 'Thẩm tra viên thiết kế số đang tạm dừng, chủ quản đã cho nghỉ việc này.' });
  });

  it('turns a voice note into text', async () => {
    const { cookie } = await signInAs('kt2', ['HOME-FIN-02']);
    const r = await http().post('/chat/transcribe').set('Cookie', cookie).attach('audio', Buffer.from('fake-webm'), { filename: 'voice.webm', contentType: 'audio/webm' }).expect(201);
    expect(r.body.text).toBe('Lập đề nghị chi tiền điện tháng 11');
  });

  it('says why when the day is used up', async () => {
    const { cookie, user } = await signInAs('kt3', ['HOME-FIN-02']);
    await ctx.prisma.parameter.upsert({ where: { code: 'TS-AI-CHAT-LUOT-NGAY' }, update: { value: '1' }, create: { code: 'TS-AI-CHAT-LUOT-NGAY', name: 'Số lượt hỏi đáp mỗi ngày', module: 'AI', valueType: 'SO_NGUYEN', value: '1', unit: 'lượt' } });
    await ctx.prisma.aiCall.create({ data: { code: 'LT-X', task: 'CHAT', userId: user.id } });
    const ev = events((await send(cookie, 'xin chào').expect(200)).body as string);
    expect(ev[0]).toMatchObject({ type: 'error', message: 'Bạn đã dùng hết 1 lượt hỏi hôm nay.' });
    await ctx.prisma.parameter.delete({ where: { code: 'TS-AI-CHAT-LUOT-NGAY' } });
  });
});
