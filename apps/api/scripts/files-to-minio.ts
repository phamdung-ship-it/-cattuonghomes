// One-off move of attached files from the API server's disk into MinIO. Safe to run again: an object already in
// the bucket is skipped. Leaves the disk copies; delete the volume only after the count matches.
//
//   npm run files:to-minio            (needs MINIO_* in the environment)
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { bucket, filesDir, minio } from '../src/files/storage';

const c = minio();
if (!c) throw new Error('Thiếu MINIO_ENDPOINT, MINIO_ACCESS_KEY, MINIO_SECRET_KEY');
if (!(await c.bucketExists(bucket()))) await c.makeBucket(bucket());
let copied = 0;
let kept = 0;
for (const dir of await readdir(filesDir()).catch(() => [] as string[])) {
  for (const key of await readdir(join(filesDir(), dir))) {
    const name = `${dir}/${key}`;
    if (await c.statObject(bucket(), name).then(() => true, () => false)) { kept++; continue; }
    const data = await readFile(join(filesDir(), dir, key));
    await c.putObject(bucket(), name, data, data.length);
    copied++;
  }
}
console.log(`Đã chép ${copied} tệp sang MinIO, ${kept} tệp đã có sẵn.`);
