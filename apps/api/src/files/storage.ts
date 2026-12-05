import { createReadStream, existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import type { Readable } from 'node:stream';
import { Client } from 'minio';

/**
 * Where attached files live: MinIO when MINIO_ENDPOINT is set (production, on the Khối's server), else the API
 * server's disk (local copies and tests). A file uploaded before the move is still read from the disk until
 * `npm run files:to-minio` copies it over.
 */
export const filesDir = () => resolve(process.env.FILES_DIR || 'data/files');
const onDisk = (key: string) => join(filesDir(), key.slice(0, 2), key);
const objectName = (key: string) => `${key.slice(0, 2)}/${key}`;

let client: Client | null | undefined;
let bucketReady: Promise<void> | undefined;

export function minio(): Client | null {
  if (client !== undefined) return client;
  const { MINIO_ENDPOINT: endPoint, MINIO_PORT: port, MINIO_USE_SSL: ssl, MINIO_ACCESS_KEY: accessKey, MINIO_SECRET_KEY: secretKey } = process.env;
  client = endPoint && accessKey && secretKey ? new Client({ endPoint, port: port ? Number(port) : undefined, useSSL: ssl === 'true', accessKey, secretKey }) : null;
  return client;
}

export const bucket = () => process.env.MINIO_BUCKET || 'files';

async function ready(c: Client) {
  bucketReady ??= c.bucketExists(bucket()).then(async (yes) => { if (!yes) await c.makeBucket(bucket()); }).catch((e) => { bucketReady = undefined; throw e; });
  return bucketReady;
}

/** Keys are UUIDs, so a stored path never comes from what the person typed. */
export async function saveFile(key: string, data: Buffer): Promise<void> {
  const c = minio();
  if (c) {
    await ready(c);
    await c.putObject(bucket(), objectName(key), data, data.length);
    return;
  }
  await mkdir(join(filesDir(), key.slice(0, 2)), { recursive: true });
  await writeFile(onDisk(key), data, { flag: 'wx' });
}

/** The bytes of a stored file as a stream; rejects when they are gone, so a caller answers 404 before any header. */
export async function openFile(key: string): Promise<Readable> {
  const c = minio();
  if (c) {
    try {
      return await c.getObject(bucket(), objectName(key));
    } catch (e) {
      if (!existsSync(onDisk(key))) throw e;
    }
  }
  const stream = createReadStream(onDisk(key));
  await new Promise((ok, fail) => stream.once('open', ok).once('error', fail));
  return stream;
}

export async function readBytes(key: string): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const c of await openFile(key)) chunks.push(c as Buffer);
  return Buffer.concat(chunks);
}
