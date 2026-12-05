#!/usr/bin/env node
// The chat's map of the app: every menu screen (apps/web/src/lib/modules.tsx), every section of the user guide
// (docs/user-guide/guide.md) and every GET route of the API with its doc comment, written to apps/api/src/chat/guide.json.
// The API image carries neither the web code nor the docs, so the map is committed; `--check` fails when it is stale
// (run by scripts/check-design.sh).
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'apps/api/src/chat/guide.json');

const MODULE_OF = { DESK: 'Bàn làm việc', SUBSYSTEMS: 'Quản lý dự án', OPS: 'Hành chính - Nhân sự', SALES: 'Kinh doanh', LEGAL: 'Pháp chế – KSNB', FINANCE: 'Tài chính – Kế toán', SYSTEM: 'Quản trị hệ thống' };

function screens() {
  const lines = readFileSync(join(root, 'apps/web/src/lib/modules.tsx'), 'utf8').split('\n');
  const seen = new Set();
  const found = [];
  let module = '';
  for (const line of lines) {
    const head = /^(?:export )?const (\w+)/.exec(line);
    if (head) module = MODULE_OF[head[1]] ?? '';
    for (const m of line.matchAll(/\{ href: '([^']+)', label: '([^']+)'([^}]*)\}/g)) {
      const [, href, label, rest] = m;
      if (!module || seen.has(`${module}|${href}`)) continue;
      seen.add(`${module}|${href}`);
      const section = /(?:section|group): '([^']+)'/.exec(rest)?.[1] ?? '';
      const perm = /perm: \[([^\]]*)\]/.exec(rest)?.[1]?.match(/'[^']+'/g)?.map((p) => p.slice(1, -1)) ?? [];
      found.push({ href, label, module, section, hidden: /hidden: true/.test(rest), perm });
    }
  }
  return found;
}

// Binary or bulk answers the chat cannot read, and the sign-in routes.
const SKIP = /(export|excel|xlsx|word|docx|print|pdf|download|content|thumb|file|stream|auth|jwks|template)/i;

function routes() {
  const dir = join(root, 'apps/api/src');
  const files = readdirSync(dir, { recursive: true }).filter((f) => String(f).endsWith('.controller.ts')).sort();
  const found = [];
  for (const f of files) {
    const src = readFileSync(join(dir, String(f)), 'utf8');
    const base = /@Controller\('([^']*)'\)/.exec(src)?.[1];
    if (base === undefined) continue;
    for (const m of src.matchAll(/((?:\/\*\*(?:[^*]|\*(?!\/))*\*\/\s*)?)((?:@\w+\([^)]*\)\s*)*?)@Get\((?:'([^']*)')?\)((?:\s*@\w+\([^)]*\))*)\s*(?:async\s+)?(\w+)\(/g)) {
      const [, doc, before, sub, after, name] = m;
      const path = `/${[base, sub ?? ''].filter(Boolean).join('/')}`.replace(/\/+/g, '/');
      if (SKIP.test(path)) continue;
      const need = /@Need\(([^)]*)\)/.exec(before + after)?.[1]?.replace(/'/g, '') ?? '';
      const text = doc.replace(/^\s*\/\*\*|\*\/\s*$/g, '').split('\n').map((l) => l.replace(/^\s*\* ?/, '').trim()).join(' ').trim();
      found.push({ path, name, need, doc: text });
    }
  }
  return found;
}

function sections() {
  const text = readFileSync(join(root, 'docs/user-guide/guide.md'), 'utf8');
  const parts = [];
  let chapter = '';
  let cur = null;
  for (const line of text.split('\n')) {
    const h = /^(#{1,3}) (.+)$/.exec(line);
    if (h) {
      if (cur) parts.push(cur);
      if (h[1] === '#') chapter = h[2].trim();
      cur = { title: h[2].trim(), chapter, text: '' };
      continue;
    }
    if (cur && !/^!\[/.test(line.trim())) cur.text += `${line}\n`;
  }
  if (cur) parts.push(cur);
  return parts.map((p) => ({ ...p, text: p.text.replace(/\n{3,}/g, '\n\n').trim() })).filter((p) => p.text);
}

const json = `${JSON.stringify({ screens: screens(), sections: sections(), routes: routes() }, null, 1)}\n`;
if (process.argv.includes('--check')) {
  let now = '';
  try { now = readFileSync(out, 'utf8'); } catch { /* missing counts as stale */ }
  if (now !== json) { console.error('apps/api/src/chat/guide.json is stale: run node scripts/build-chat-guide.mjs'); process.exit(1); }
} else {
  writeFileSync(out, json);
  const { screens: s, sections: g, routes: r } = JSON.parse(json);
  console.log(`${s.length} screens, ${g.length} guide sections, ${r.length} routes`);
}
