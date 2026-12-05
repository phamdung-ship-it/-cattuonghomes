// Lists files with a row of more than four StatCards in one grid: past four, the cards stop answering «what needs me» and
// read as noise (59.png: seven colour counts above five chips). Prints "stat-cards <file>" for check-design.sh's debt list.
import { readFileSync } from 'node:fs';

const MAX = 4;
const out = new Set();
for (const file of process.argv.slice(2)) {
  const lines = readFileSync(file, 'utf8').split('\n');
  lines.forEach((line, i) => {
    if (!/className="[^"]*\bgrid\b[^"]*"/.test(line) || !/<div\b/.test(line)) return;
    const indent = line.match(/^\s*/)[0].length;
    let end = i + 1;
    while (end < lines.length && !(lines[end].trim().startsWith('</div>') && lines[end].match(/^\s*/)[0].length <= indent)) end++;
    const block = lines.slice(i + 1, end).join('\n');
    const count = (t) => (t.match(/<StatCard\b/g) ?? []).length;
    let n = count(block);
    // Two sets shown one at a time (a ? <>…</> : <>…</>) put only the larger set on screen.
    for (const m of block.matchAll(/\? <>([\s\S]*?)<\/> : <>([\s\S]*?)<\/>/g)) n -= Math.min(count(m[1]), count(m[2]));
    if (n > MAX) out.add(file);
  });
}
for (const f of [...out].sort()) console.log(`stat-cards ${f}`);
