import { pathToFileURL } from 'node:url';
import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import { AppModule } from './app.module';

export function configureApp(app: INestApplication): void {
  app.use(cookieParser());
  // Zalo signs the exact bytes it sends; registered before Nest's JSON parser, which then leaves the body alone.
  app.use('/zalo/webhook', (req: import('node:http').IncomingMessage & { body?: Buffer; _body?: boolean }, _res: unknown, next: (e?: unknown) => void) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (c: Buffer) => { size += c.length; if (size > 1024 * 1024) req.destroy(); else chunks.push(c); });
    req.on('end', () => { req.body = Buffer.concat(chunks); req._body = true; next(); });
    req.on('error', next);
  });
  // Behind nginx: take the client address from X-Forwarded-For, so sessions record the real IP.
  (app as NestExpressApplication).set('trust proxy', 1);
  // The 100 kB default refused a law's full text pasted into a form (customer log 04/12); files go as multipart, not JSON.
  (app as NestExpressApplication).useBodyParser('json', { limit: '10mb' });
  (app as NestExpressApplication).useBodyParser('urlencoded', { limit: '10mb', extended: true });
}

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule.register());
  configureApp(app);
  // On a deploy Kubernetes sends SIGTERM: stop taking connections and let requests in flight finish before exiting.
  app.enableShutdownHooks();
  await app.listen(Number(process.env.PORT || 3040));
  // The web proxy reuses idle sockets longer than Node's 5 s default; closing first turned some requests into 500 (ECONNRESET).
  const server = app.getHttpServer() as import('node:http').Server;
  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 66_000;
}

// Run only as the entry point: tests import configureApp without starting a server.
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) void bootstrap();
