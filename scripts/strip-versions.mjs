// Docker builds: the release number changes the manifests on every release, which threw away the cached dependency
// install even when no dependency changed. Pinning our own packages' versions to 0.0.0 keeps that layer identical.
import { readFileSync, writeFileSync } from 'node:fs';

const OWN = ['package.json', 'apps/api/package.json', 'apps/web/package.json', 'packages/auth/package.json', 'packages/server-kit/package.json', 'packages/ui/package.json'];
for (const file of OWN) {
  const pkg = JSON.parse(readFileSync(file, 'utf8'));
  pkg.version = '0.0.0';
  writeFileSync(file, JSON.stringify(pkg, null, 2));
}
const lock = JSON.parse(readFileSync('package-lock.json', 'utf8'));
lock.version = '0.0.0';
for (const dir of ['', 'apps/api', 'apps/web', 'packages/auth', 'packages/server-kit', 'packages/ui']) if (lock.packages[dir]) lock.packages[dir].version = '0.0.0';
writeFileSync('package-lock.json', JSON.stringify(lock, null, 2));
