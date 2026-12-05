#!/usr/bin/env node
/**
 * Picks the API test files a change can break, so a small fix does not wait for the whole suite.
 *
 *   node scripts/affected-tests.mjs [base] [--run]   (base defaults to origin/production, what runs on the server;
 *                                                     --run hands the pick to vitest)
 *
 * Every e2e file boots the whole app, so the import graph cannot tell them apart; routes can. A changed source folder
 * gives its controllers' paths, and the files that call one of those paths (or import the folder) are picked, with any
 * changed test file. A change to code every subsystem leans on prints ALL. Prints test paths, one per line, or ALL.
 */
import { execSync, spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const root = join(import.meta.dirname, '..');
const repo = execSync('git rev-parse --show-toplevel', { cwd: root }).toString().trim();
const run = process.argv.includes('--run');
const base = process.argv.slice(2).find((a) => !a.startsWith('--')) ?? 'origin/production';
const done = (files) => {
  if (!run) { console.log(files ? files.join('\n') : 'ALL'); process.exit(0); }
  if (files && !files.length) { console.log('No API test touches this change.'); process.exit(0); }
  console.log(files ? `${files.length} test files` : 'Shared code changed: the whole suite');
  process.exit(spawnSync('npx', ['vitest', 'run', ...(files ?? [])], { cwd: root, stdio: 'inherit' }).status ?? 1);
};
const git = (args) => execSync(`git ${args}`, { cwd: repo }).toString().split('\n').filter(Boolean);
const changed = [...new Set([...git(`diff --name-only ${base}...HEAD`), ...git('diff --name-only HEAD'), ...git('ls-files --others --exclude-standard')])];

// Code every subsystem runs through: a change here can break any test.
const SHARED = [
  /^apps\/api\/src\/(common|auth|access|approvals|notifications|files|audit|positions|delegations)\//,
  /^apps\/api\/src\/(main|db|config|prisma\.service)\.ts$/, /^apps\/api\/test\/(harness|global-setup|worker-env)\.ts$/, /^apps\/api\/(vitest\.config\.mts|package\.json)$/,
  /^packages\/(server-kit|auth)\//, /^package-lock\.json$/,
];
if (changed.some((f) => SHARED.some((r) => r.test(f)))) done(null);

const api = changed.filter((f) => f.startsWith('apps/api/')).map((f) => f.slice('apps/api/'.length));
const folders = new Set(api.filter((f) => /^src\/[^/]+\//.test(f)).map((f) => f.split('/').slice(0, 2).join('/')));
const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));
const routes = new Set();
for (const folder of folders) {
  for (const file of walk(join(root, folder)).filter((f) => f.endsWith('.ts'))) {
    for (const m of readFileSync(file, 'utf8').matchAll(/@Controller\('([^']+)'\)/g)) routes.add(m[1]);
  }
}
const scripts = api.filter((f) => f.startsWith('scripts/')).map((f) => f.replace(/\.(ts|mjs|sql)$/, ''));
const tests = walk(join(root, 'test')).filter((f) => f.endsWith('.e2e.spec.ts'));
const picked = new Set(api.filter((f) => /\.(e2e\.)?spec\.ts$/.test(f)));
for (const t of tests) {
  const src = readFileSync(t, 'utf8');
  const name = relative(root, t);
  if ([...routes].some((r) => new RegExp(`['\`]/${r.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(['\`/?]|$)`).test(src))) picked.add(name);
  else if ([...folders].some((f) => src.includes(`../${f}/`) || src.includes(`../${f}'`))) picked.add(name);
  else if (scripts.some((s) => src.includes(`../${s}'`))) picked.add(name);
}
// Registering a module boots with every file; one sign-in file shows the app still starts.
if (api.includes('src/app.module.ts')) picked.add('test/auth.e2e.spec.ts');
// Unit specs beside the changed code.
for (const folder of folders) for (const f of walk(join(root, folder)).filter((x) => x.endsWith('.spec.ts'))) picked.add(relative(root, f));
done([...picked].sort());
