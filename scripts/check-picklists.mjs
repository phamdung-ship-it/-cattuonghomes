// Fails when an API field that names a state, kind or source (status, kind, type, role, level, source, unit…) takes any
// text: such a field drifts into many spellings and can no longer be filtered or counted (legal_document.status held
// eight on 26/11/2026). Give it @IsIn(list) and a Select on screen; a field that is truly free text says so with a
// `free text:` comment on its line or the line above. Old ones sit in scripts/picklist-debt.txt, which only shrinks.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const NAME = /^(status|state|kind|type|category|role|grade|level|channel|source|stage|severity|priority|gender|unit)$|(Status|State|Kind|Type|Category|Role|Grade|Level|Channel|Source|Stage|Severity|Priority)$/;
const walk = (d) => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? (f === 'generated' ? [] : walk(p)) : p.endsWith('.ts') && !p.endsWith('.spec.ts') ? [p] : []; });

const found = [];
for (const file of walk(join(root, 'apps/api/src'))) {
  readFileSync(file, 'utf8').split('\n').forEach((line, i, lines) => {
    // The note may sit on the line or on the comment line just above it.
    if (line.includes('free text:') || lines[i - 1]?.includes('free text:')) return;
    for (const m of line.matchAll(/((?:@\w+\([^)]*\)\s*)+)(\w+)[!?]?\s*:\s*string\b/g)) {
      const [, decos, prop] = m;
      if (decos.includes('@IsString') && !/@Is(In|Enum)\b/.test(decos) && NAME.test(prop)) found.push(`${file.slice(root.length)} ${prop}`);
    }
  });
}
const debt = readFileSync(join(root, 'scripts/picklist-debt.txt'), 'utf8').split('\n').filter((l) => l && !l.startsWith('#'));
const fresh = found.filter((f) => !debt.includes(f));
const paid = debt.filter((d) => !found.includes(d));
if (fresh.length) console.log(`New free-text state fields (add @IsIn and a Select, or a 'free text:' note):\n${fresh.join('\n')}`);
if (paid.length) console.log(`Fixed, remove from scripts/picklist-debt.txt:\n${paid.join('\n')}`);
console.log(`Pick-list debt left: ${debt.length} free-text state fields.`);
process.exit(fresh.length || paid.length ? 1 : 0);
