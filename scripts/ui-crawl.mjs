// Layout crawl of the whole app: every screen in the menu (apps/api/src/chat/guide.json, hidden ones skipped) is
// opened as a local admin at 1440×900 and 1280×800, and checked for the layout breaks people kept finding by hand:
//   page-scroll       the whole page scrolls sideways
//   page-overflow     an element's content spills out of its box (deepest box only)
//   page-clipped      an overflow-hidden box cuts its content (text-overflow: ellipsis is meant and skipped)
//   page-scroll-x     a box other than a table scrolls sideways
//   wide-table        a DataTable scrolls sideways (many columns); reported apart, it is meant to scroll
//   dialog-overflow   the create dialog, or anything in it, is wider than its box or scrolls sideways
//   dialog-clipped    text inside the create dialog cut by its box (a column label, a button)
//   dialog-narrow     an input in the create dialog with a visible width under 60 px
//   page-error        an uncaught error in the page
//   api-5xx           an API call that answered 500 or more
// The create dialog is the one behind the header's «Tạo mới / Thêm… / Lập…» (or its primary button); it is opened,
// given one row in each line grid («Thêm dòng»), measured at both widths and closed with Escape. Nothing is ever submitted: every write to the app is refused with a 403.
//
//   npm run ui:crawl                                     BASE=http://localhost:3093 by default (local only)
//   ONLY=/nhan-su,/hcns/mua-sam npm run ui:crawl         a few screens
//   SHOTS=1 npm run ui:crawl                             screenshot every screen, not only those with a finding
//   PAGES=3 (parallel pages), CRAWL_USER=admin, TEST_PASSWORD (else the demo one, then SEED_ADMIN_PASSWORD)
// Writes scratchpad-ui/crawl-<stamp>.json, crawl-<stamp>.md and shots-<stamp>/; exits 1 when a defect is found.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PLAYWRIGHT = process.env.PLAYWRIGHT ?? 'playwright';
const CHROME = process.env.CHROME ?? join(homedir(), 'Library/Caches/ms-playwright/chromium_headless_shell-1243/chrome-headless-shell-mac-arm64/chrome-headless-shell');
const BASE = (process.env.BASE ?? 'http://localhost:3093').replace(/\/$/, '');
const WIDTHS = [[1440, 900], [1280, 800]];
const PAGES = Number(process.env.PAGES ?? 3);
// Kinds that do not fail the run: they are meant (wide-table) or listed in the report with a reason.
const INFO = new Set(['wide-table']);

if (!['localhost', '127.0.0.1'].includes(new URL(BASE).hostname)) throw new Error(`ui-crawl runs against a local server only, not ${BASE}`);

const user = process.env.CRAWL_USER ?? 'admin';
// The local demo password (docs/walkthrough.md) first, then the first-account seed password; neither is ever printed.
const passwords = [process.env.TEST_PASSWORD, readFileSync(join(ROOT, 'apps/api/.env'), 'utf8').match(/^SEED_ADMIN_PASSWORD=(.*)$/m)?.[1]?.trim()].filter(Boolean);

const only = process.env.ONLY?.split(',');
const screens = [...new Map(JSON.parse(readFileSync(join(ROOT, 'apps/api/src/chat/guide.json'), 'utf8')).screens
  .filter((s) => !s.hidden && (!only || only.includes(s.href)))
  .map((s) => [s.href, s])).values()];

const stamp = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 19).replaceAll(':', '');
const outDir = join(ROOT, 'scratchpad-ui');
const shotDir = join(outDir, `shots-${stamp}`);
mkdirSync(shotDir, { recursive: true });

// Charts re-measure a beat after a resize; measuring sooner reports the old width as an overflow.
const settle = (page) => page.waitForTimeout(500);

/** Runs in the page: layout findings for `scope` ('page' = everything outside dialogs, or the open dialog). */
function measure(scope) {
  const dialog = scope === 'dialog' ? [...document.querySelectorAll('[role=dialog]')].pop() : null;
  if (scope === 'dialog' && !dialog) return [];
  const root = dialog ?? document.body;
  const out = [];
  const name = (el) => {
    const cls = typeof el.className === 'string' ? el.className.split(/\s+/).filter(Boolean).slice(0, 4).join('.') : '';
    const text = (el.innerText ?? el.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 40);
    return `${el.tagName.toLowerCase()}${cls ? '.' + cls : ''}${text ? ` «${text}»` : ''}`;
  };
  const visible = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 2 && r.height > 2 && s.visibility !== 'hidden' && s.opacity !== '0'; };
  const isField = (el) => el.matches('input, textarea, select');
  const ellipsis = (el) => getComputedStyle(el).textOverflow === 'ellipsis';

  if (!dialog && document.documentElement.scrollWidth > window.innerWidth + 1) out.push({ kind: 'page-scroll', el: `html ${document.documentElement.scrollWidth}px > ${window.innerWidth}px` });

  const wide = [];
  for (const el of root.querySelectorAll('*')) {
    if (!dialog && el.closest('[role=dialog]')) continue;
    if (el.scrollWidth <= el.clientWidth + 1 || el.clientWidth === 0 || isField(el) || !visible(el)) continue;
    const s = getComputedStyle(el);
    // sr-only text is clipped to 1 px on purpose.
    if (s.position === 'absolute' && el.getBoundingClientRect().width <= 2) continue;
    const by = `${el.scrollWidth - el.clientWidth}px`;
    if (s.overflowX === 'auto' || s.overflowX === 'scroll') {
      const table = !!el.querySelector('table') && !!el.closest('[data-table-box]');
      out.push({ kind: dialog ? 'dialog-overflow' : table ? 'wide-table' : 'page-scroll-x', el: name(el), by });
    } else if (s.overflowX === 'hidden' || s.overflowX === 'clip') {
      if (!ellipsis(el)) out.push({ kind: dialog ? 'dialog-overflow' : 'page-clipped', el: name(el), by });
    } else wide.push([el, by]);
  }
  // A child that is too wide makes every visible-overflow ancestor too wide as well; keep the deepest box only.
  const spills = (el) => {
    const r = el.getBoundingClientRect();
    const out = (b) => b.width > 0 && (b.right > r.right + 1 || b.left < r.left - 1);
    for (const n of el.childNodes) {
      if (n.nodeType === 3 && n.textContent.trim()) { const g = document.createRange(); g.selectNodeContents(n); if (out(g.getBoundingClientRect())) return true; }
      if (n.nodeType === 1 && !['absolute', 'fixed'].includes(getComputedStyle(n).position) && out(n.getBoundingClientRect())) return true;
    }
    return false;
  };
  for (const [el, by] of wide) {
    if (!wide.some(([o]) => o !== el && el.contains(o)) && spills(el)) out.push({ kind: dialog ? 'dialog-overflow' : 'page-overflow', el: name(el), by });
  }
  if (!dialog) return out;

  if (dialog.getBoundingClientRect().right > window.innerWidth + 1) out.push({ kind: 'dialog-overflow', el: 'dialog wider than the window' });
  const clips = (el) => {
    const boxes = [];
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      if (getComputedStyle(p).overflowX !== 'visible') boxes.push(p);
      if (p === dialog) break;
    }
    return boxes;
  };
  const walker = document.createTreeWalker(dialog, NodeFilter.SHOW_TEXT);
  for (let t = walker.nextNode(); t; t = walker.nextNode()) {
    const el = t.parentElement;
    if (!t.textContent.trim() || !el || !visible(el) || el.closest('.sr-only')) continue;
    // A value cut with «…» in a picker is meant; a field label cut the same way is not.
    if (ellipsis(el) && !el.closest('label')) continue;
    const range = document.createRange();
    range.selectNodeContents(t);
    const r = range.getBoundingClientRect();
    if (!r.width) continue;
    const cut = [...clips(el), null].find((b) => {
      const c = b ? b.getBoundingClientRect() : { left: 0, right: window.innerWidth };
      return r.left < c.left - 1 || r.right > c.right + 1;
    });
    if (cut !== undefined) out.push({ kind: 'dialog-clipped', el: `«${t.textContent.trim().slice(0, 40)}» in ${name(el).split(' ')[0]}` });
  }
  for (const f of dialog.querySelectorAll('input:not([type=checkbox]):not([type=radio]):not([type=hidden]):not([type=file]), textarea, select, button[role=combobox]')) {
    if (!visible(f) || f.getAttribute('aria-hidden') === 'true') continue;
    const r = f.getBoundingClientRect();
    let left = r.left, right = r.right;
    for (const b of clips(f)) { const c = b.getBoundingClientRect(); left = Math.max(left, c.left); right = Math.min(right, c.right); }
    const w = Math.round(right - left);
    if (w < 60) out.push({ kind: 'dialog-narrow', el: `${f.id ? '#' + f.id : name(f)} ${w}px` });
  }
  return out;
}

/** Runs in the page: marks the create button of the page header (or of the page) and returns its text. */
function markCreate() {
  const main = document.querySelector('main') ?? document.body;
  const head = main.querySelector('h1')?.parentElement?.parentElement;
  const shown = (b) => b.offsetParent && !b.disabled && !b.closest('[role=dialog]');
  const pick = (box) => {
    const all = [...(box?.querySelectorAll('button, a[href]') ?? [])].filter(shown);
    return all.find((b) => /^\+?\s*(Tạo|Thêm|Lập)/.test(b.innerText.trim())) ?? all.find((b) => b.tagName === 'BUTTON' && b.className.includes('bg-primary') && b.querySelector('.lucide-plus'));
  };
  const b = pick(head) ?? [...main.querySelectorAll('button')].filter(shown).find((x) => /^\+?\s*(Tạo mới|Thêm mới|Lập)/.test(x.innerText.trim()));
  if (!b) return null;
  b.setAttribute('data-ui-crawl', 'create');
  return b.innerText.trim().slice(0, 40);
}

const { chromium } = createRequire(import.meta.url)(PLAYWRIGHT);
const browser = await chromium.launch({ executablePath: CHROME });
const started = Date.now();
const results = [];
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'vi-VN' });
  let signedIn = false;
  for (const password of passwords) if (!signedIn) signedIn = (await context.request.post(`${BASE}/auth/login`, { data: { username: user, password } })).ok();
  if (!signedIn) throw new Error(`Sign-in as ${user} failed: set TEST_PASSWORD`);
  const blocked = new Set();
  // The guarantee that nothing is ever saved, whatever the crawl clicks.
  await context.route((u) => u.origin === BASE && !u.pathname.startsWith('/_next/') && !u.pathname.startsWith('/auth/'),
        (route) => {
      if (['GET', 'HEAD'].includes(route.request().method())) return route.continue();
      blocked.add(`${route.request().method()} ${new URL(route.request().url()).pathname}`);
      // A refusal the app already handles, rather than a dropped connection its JSON parsing would trip over.
      return route.fulfill({ status: 403, contentType: 'application/json', body: '{"message":"ui-crawl: writes are blocked"}' });
    });

  const queue = [...screens];
  const worker = async () => {
    const page = await context.newPage();
    let current = null;
    page.on('pageerror', (e) => current?.findings.push({ kind: 'page-error', el: String(e.message).slice(0, 160) }));
    page.on('response', (res) => {
      if (res.status() >= 500 && res.url().includes('/api/')) current?.findings.push({ kind: 'api-5xx', el: `${res.status()} ${res.request().method()} ${new URL(res.url()).pathname}` });
    });
    for (let s = queue.shift(); s; s = queue.shift()) {
      current = { href: s.href, label: s.label, module: s.module, create: null, findings: [] };
      results.push(current);
      const slug = s.href.replace(/\W+/g, '_').replace(/^_|_$/g, '') || 'home';
      const shot = async (name) => { const p = join(shotDir, `${slug}-${name}.png`); await page.screenshot({ path: p }).catch(() => {}); current.shots = [...(current.shots ?? []), p]; };
      const add = (w, list) => current.findings.push(...list.map((f) => ({ ...f, width: w })));
      try {
        await page.setViewportSize({ width: 1440, height: 900 });
        await page.goto(BASE + s.href, { waitUntil: 'domcontentloaded', timeout: 60000 });
        await page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {});
        await page.waitForFunction(() => !document.querySelector('[aria-busy=true]'), null, { timeout: 8000 }).catch(() => {});
        if (new URL(page.url()).pathname.startsWith('/dang-nhap')) throw new Error('signed out');

        const pageAt = {};
        pageAt[1440] = await page.evaluate(measure, 'page');
        current.create = await page.evaluate(markCreate);
        const dialogAt = {};
        if (current.create) {
          await page.click('[data-ui-crawl=create]', { timeout: 5000 });
          // A create button may open a menu of kinds first; its first item is enough to measure the form.
          const item = page.locator('[role=menuitem]').first();
          if (await item.isVisible({ timeout: 600 }).catch(() => false)) await item.click();
          const dialog = page.locator('[role=dialog]').last();
          if (await dialog.waitFor({ timeout: 4000 }).then(() => true, () => false)) {
            await page.waitForTimeout(350);
            // Line grids break only once they have a row: add one with each «Thêm …» of the form (local state, no request).
            const adders = await dialog.locator('button:not([type=submit])').filter({ hasText: /^\s*Thêm/ }).all();
            for (const a of adders) await a.click({ timeout: 1500 }).catch(() => {});
            if (adders.length) await page.waitForTimeout(250);
            for (const [w, h] of WIDTHS) {
              await page.setViewportSize({ width: w, height: h });
              await settle(page);
              dialogAt[w] = await page.evaluate(measure, 'dialog');
              if (dialogAt[w].length || process.env.SHOTS) await shot(`dialog-${w}`);
            }
            for (let i = 0; i < 3 && await page.locator('[role=dialog]').count(); i++) {
              await page.keyboard.press('Escape');
              await page.waitForTimeout(200);
            }
          } else if (new URL(page.url()).pathname !== s.href.split('?')[0]) {
            // The button led to a form page: measure that page as well, then come back.
            current.create += ' → ' + new URL(page.url()).pathname;
            await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
            for (const [w, h] of WIDTHS) {
              await page.setViewportSize({ width: w, height: h });
              await settle(page);
              dialogAt[w] = (await page.evaluate(measure, 'page')).map((f) => ({ ...f, kind: f.kind.replace('page-', 'dialog-') }));
            }
            await page.goto(BASE + s.href, { waitUntil: 'domcontentloaded' });
          } else current.create += ' (no dialog)';
        }
        await page.setViewportSize({ width: 1280, height: 800 });
        await settle(page);
        pageAt[1280] = await page.evaluate(measure, 'page');
        for (const [w] of WIDTHS) { add(w, pageAt[w]); add(w, dialogAt[w] ?? []); }
        if (pageAt[1280].some((f) => !INFO.has(f.kind)) || process.env.SHOTS) await shot('page-1280');
      } catch (e) {
        current.findings.push({ kind: 'crawl-error', el: String(e.message).split('\n')[0].slice(0, 160) });
      }
      process.stdout.write(`${results.length}/${screens.length} ${s.href} ${current.findings.filter((f) => !INFO.has(f.kind)).length ? '✗' : '✓'}\n`);
    }
    await page.close();
  };
  await Promise.all(Array.from({ length: PAGES }, worker));
  if (blocked.size) console.log(`Writes refused: ${[...blocked].join(', ')}`);
} finally {
  await browser.close();
}

// The same element found at both widths is one finding with two widths.
for (const r of results) {
  const m = new Map();
  for (const f of r.findings) {
    const k = `${f.kind}|${f.el}`;
    m.set(k, { ...f, width: undefined, widths: [...(m.get(k)?.widths ?? []), f.width].filter(Boolean) });
  }
  r.findings = [...m.values()];
}
const seconds = Math.round((Date.now() - started) / 1000);
const kinds = [...new Set(results.flatMap((r) => r.findings.map((f) => f.kind)))].sort();
const count = (k, w) => results.reduce((n, r) => n + r.findings.filter((f) => f.kind === k && (!w || !f.widths.length || f.widths.includes(w))).length, 0);
const md = [`# UI crawl ${stamp}`, '', `${results.length} màn hình, ${seconds} giây, ${BASE}.`, '',
  '| Loại lỗi | 1440 | 1280 | Màn hình |', '|---|---|---|---|',
  ...kinds.map((k) => `| ${k}${INFO.has(k) ? ' (thông tin)' : ''} | ${count(k, 1440)} | ${count(k, 1280)} | ${results.filter((r) => r.findings.some((f) => f.kind === k)).length} |`), ''];
for (const k of kinds) {
  md.push(`## ${k}`, '');
  for (const r of results.filter((x) => x.findings.some((f) => f.kind === k))) {
    md.push(`- **${r.href}** ${r.label}`);
    for (const f of r.findings.filter((x) => x.kind === k)) md.push(`  - ${f.el}${f.by ? ` (+${f.by})` : ''}${f.widths.length ? ` @${f.widths.join('/')}` : ''}`);
  }
  md.push('');
}
const noCreate = results.filter((r) => !r.create).map((r) => r.href);
md.push(`## Không tìm thấy nút tạo (${noCreate.length})`, '', noCreate.join(', '), '');
writeFileSync(join(outDir, `crawl-${stamp}.json`), JSON.stringify({ base: BASE, seconds, screens: results }, null, 1));
writeFileSync(join(outDir, `crawl-${stamp}.md`), md.join('\n'));
const defects = results.reduce((n, r) => n + r.findings.filter((f) => !INFO.has(f.kind)).length, 0);
console.log(`\n${results.length} screens in ${seconds}s, ${defects} defects. ${join(outDir, `crawl-${stamp}.md`)}`);
process.exit(defects ? 1 : 0);
