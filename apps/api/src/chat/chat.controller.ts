import { BadRequestException, Body, Controller, Get, Inject, Post, Query, Req, Res, UploadedFile, UploadedFiles, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor, FilesInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { AccessTokenGuard, type AuthedRequest } from '../auth/auth.guard';
import { DIGITAL_STAFF } from '../catalog/digital-staff';
import { aiBase, aiKey } from '../intake/ai-key';
import { partsOf, type Part } from '../intake/prepare';
import { recordAiCall } from '../assistant/usage';
import { PrismaService } from '../prisma.service';
import { ChatService, type ChatEvent, type Turn } from './chat.service';
import { startersFor } from './starters';

const MAX_FILES = 5;
const MAX_FILE_BYTES = 20 * 1024 * 1024;
/** OpenAI's transcription limit. */
const MAX_AUDIO_BYTES = 25 * 1024 * 1024;
const sttModel = () => process.env.CHAT_STT_MODEL || 'gpt-4o-transcribe';

function turnOf(raw: unknown): Omit<Turn, 'parts'> {
  let p: Partial<Turn>;
  try { p = (typeof raw === 'string' ? JSON.parse(raw) : raw) as Partial<Turn>; } catch { throw new BadRequestException('Nội dung gửi không hợp lệ.'); }
  const message = typeof p.message === 'string' ? p.message.trim().slice(0, 8000) : '';
  if (!message) throw new BadRequestException('Chưa nhập câu hỏi.');
  const history = Array.isArray(p.history) ? p.history.filter((h) => (h?.role === 'user' || h?.role === 'assistant') && typeof h.text === 'string').map((h) => ({ role: h.role, text: h.text.slice(0, 8000) })) : [];
  const path = typeof p.path === 'string' && p.path.startsWith('/') ? p.path.slice(0, 200) : '/';
  const project = typeof p.project === 'string' && /^[\w-]{1,20}$/.test(p.project) ? p.project : null;
  return { message, history, path, project };
}

/** The one chat of the app (Phụ lục I: the digital staff answer in it when called with @). */
@Controller('chat')
@UseGuards(AccessTokenGuard)
export class ChatController {
  constructor(@Inject(ChatService) private readonly chat: ChatService, @Inject(PrismaService) private readonly prisma: PrismaService) {}

  /** The thirteen digital staff for the @ list. */
  @Get('staff')
  staff() {
    return DIGITAL_STAFF.map(({ code, handle, name, role, owner, autonomy }) => ({ code, handle, name, role, owner, autonomy }));
  }

  /** The first questions for the empty chat, from the screen the person is on and their rights. */
  @Get('starters')
  async starters(@Query('path') path: string | undefined, @Query('project') project: string | undefined, @Req() req: AuthedRequest) {
    const rules = await this.prisma.lawDocument.count({ where: { docType: 'INTERNAL', verifiedAt: { not: null } } });
    return startersFor(path ?? '/', req.auth, project || null, rules > 0);
  }

  /** One message, answered as a server-sent event stream: status lines, text deltas, cards, then done or error. */
  @Post()
  @UseInterceptors(FilesInterceptor('files', MAX_FILES, { limits: { fileSize: MAX_FILE_BYTES } }))
  async send(@Body('payload') payload: unknown, @UploadedFiles() files: Express.Multer.File[] | undefined, @Req() req: AuthedRequest, @Res() res: Response) {
    const turn = turnOf(payload);
    const parts: Part[] = [];
    for (const f of files ?? []) {
      // Browsers send UTF-8 names that multer reads as latin1.
      const name = Buffer.from(f.originalname, 'latin1').toString('utf8');
      const read = await partsOf(name, f.buffer);
      parts.push({ kind: 'text', text: `Tệp đính kèm «${name}». ${read.note}` }, ...read.parts);
    }
    res.status(200).set({ 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    res.flushHeaders();
    const emit = (e: ChatEvent) => { if (!res.writableEnded) res.write(`data: ${JSON.stringify(e)}\n\n`); };
    const stop = new AbortController();
    res.on('close', () => stop.abort());
    const blocked = await this.chat.blocked(req.auth.sub);
    if (blocked) emit({ type: 'error', message: blocked });
    else await this.chat.run({ ...turn, parts }, { prisma: this.prisma, auth: req.auth, token: req.accessToken ?? '', project: turn.project }, emit, stop.signal);
    res.end();
  }

  /** Voice to text for the composer; the person reads and edits it before sending. */
  @Post('transcribe')
  @UseInterceptors(FileInterceptor('audio', { limits: { fileSize: MAX_AUDIO_BYTES } }))
  async transcribe(@UploadedFile() audio: Express.Multer.File | undefined, @Req() req: AuthedRequest) {
    if (!audio?.buffer.length) throw new BadRequestException('Chưa có đoạn ghi âm.');
    if (!aiKey()) throw new BadRequestException('Chưa cấu hình khoá dịch vụ AI (Quản trị › Cấu hình AI).');
    const started = Date.now();
    const form = new FormData();
    form.append('file', new Blob([new Uint8Array(audio.buffer)], { type: audio.mimetype || 'audio/webm' }), audio.mimetype?.includes('mp4') ? 'voice.mp4' : 'voice.webm');
    form.append('model', sttModel());
    form.append('language', 'vi');
    const r = await fetch(`${aiBase()}/v1/audio/transcriptions`, { method: 'POST', headers: { authorization: `Bearer ${aiKey()}` }, body: form, signal: AbortSignal.timeout(60_000) });
    const ok = r.ok;
    const body = (await r.json().catch(() => ({}))) as { text?: string };
    await recordAiCall(this.prisma, { task: 'VOICE', model: sttModel(), status: ok ? 'OK' : 'ERROR', userId: req.auth.sub, durationMs: Date.now() - started, error: ok ? undefined : `HTTP ${r.status}` }).catch(() => undefined);
    if (!ok) throw new BadRequestException('Chưa chuyển được giọng nói thành chữ, thử lại.');
    return { text: (body.text ?? '').trim() };
  }
}
