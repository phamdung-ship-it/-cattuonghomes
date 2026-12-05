// Lists Cards whose content would touch the border: no padding on the Card and the first child is not a padded piece.
// Prints "flush <file>" once per file, the shape check-design.sh compares with its debt list.
import { readFileSync } from 'node:fs';

const padded = /(^|\s)(p|px|py|pt|pl)-(\d|\[)/;
const okChild = /^<(CardHeader|CardContent|DataTable|Tabs|TabLinks|div|section|header|ul|ol|form|dl|table)\b/;
const out = new Set();
for (const file of process.argv.slice(2)) {
  const src = readFileSync(file, 'utf8');
  for (const m of src.matchAll(/(?<![\w.])<Card(\s[^>]*?)?>/g)) {
    const attrs = m[1] ?? '';
    if (/\/$/.test(attrs.trim())) continue;
    const cls = attrs.match(/className=(?:"([^"]*)"|\{[^}]*?['"`]([^'"`]*)['"`])/);
    // overflow-hidden frames an edge-to-edge piece (a viewer, a grid) on purpose.
    if (cls && (padded.test(cls[1] ?? cls[2] ?? '') || /overflow-hidden/.test(cls[1] ?? cls[2] ?? ''))) continue;
    const rest = src.slice(m.index + m[0].length).replace(/^\s*(\{\/\*.*?\*\/\}\s*)*/s, '');
    const child = rest.match(/^<[A-Za-z]+[^>]*>/)?.[0] ?? rest.slice(0, 40);
    if (/^<(CardHeader|CardContent|DataTable|Tabs)\b/.test(child)) continue;
    // A wrapper div with its own padding is fine; a bare div, text or a bare element touches the border.
    if (okChild.test(child) && padded.test(child.match(/className="([^"]*)"/)?.[1] ?? '')) continue;
    out.add(file);
  }
}
for (const f of [...out].sort()) console.log(`flush ${f}`);
