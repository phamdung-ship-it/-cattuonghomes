import { Body, ConflictException, Controller, HttpCode, Inject, Post, Req, UseGuards } from '@nestjs/common';
import { can } from '@home/auth';
import { body, lines } from '@home/server-kit';
import { Transform } from 'class-transformer';
import { IsString, Length } from 'class-validator';
import { AccessTokenGuard, type AuthedRequest } from '../auth/auth.guard';
import { DocumentReader } from '../intake/reader';
import { PrismaService } from '../prisma.service';
import { today } from './common';
import { cited, findSources, sourceFacts } from './sources';

class AskDto {
  @Transform(lines) @IsString() @Length(5, 2000) question!: string;
}

/**
 * «Jessica»: anyone asks a legal question in plain words and gets an answer drawn only from the library's articles, each
 * claim marked [n] against the article it rests on. Without an AI provider the matching articles are still listed.
 */
@Controller('legal/assistant')
@UseGuards(AccessTokenGuard)
export class LegalAssistantController {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(DocumentReader) private readonly reader: DocumentReader,
  ) {}

  @Post('ask')
  @HttpCode(200)
  async ask(@Body(body(AskDto)) dto: AskDto, @Req() req: AuthedRequest) {
    const sources = await findSources(this.prisma, dto.question, { all: can(req.auth, 'legal.records') });
    const view = (list: typeof sources) => list.map(({ excerpt, score: _, ...s }) => ({ ...s, excerpt: excerpt.slice(0, 400) }));
    if (!this.reader.configured()) return { answer: null, ai: false, sources: view(sources), cited: [] };
    if (!sources.length) return { answer: 'Kho tra cứu chưa có điều khoản nào khớp câu hỏi. Hãy gửi «Yêu cầu tư vấn» để Pháp chế trả lời.', ai: true, sources: [], cited: [] };
    const a = await this.reader
      .brief({
        job: `You are Jessica, the legal assistant of a Vietnamese real-estate developer. Answer the colleague's question from the numbered articles below only, as they stand today (${today()}). After every statement put the number of the article it rests on, like [2]. When the articles do not settle the question, say so and advise sending a request to Pháp chế. Never cite anything that is not listed.`,
        facts: `Câu hỏi: ${dto.question}\n\nCác điều trong kho tra cứu:\n${sourceFacts(sources)}`,
        sections: [{ key: 'answer', ask: 'the answer in Vietnamese, each statement followed by its [n].' }],
      })
      .catch(() => {
        throw new ConflictException('Dịch vụ AI đang lỗi. Xem các điều liên quan bên dưới hoặc thử lại sau.');
      });
    const answer = a.answer ?? '';
    return { answer, ai: true, sources: view(sources), cited: view(cited(answer, sources)) };
  }
}
