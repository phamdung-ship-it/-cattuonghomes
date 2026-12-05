import { plain, PREAMBLE, splitArticles } from './laws';

/**
 * SCR-P03-08 «So sánh 3 nguồn»: each clause side by side, the CTG template | the rule (a legal model text, or the legal
 * checklist when there is none) | the contract sent. Pairing is done by rule so two runs give the same table; the AI may
 * only comment on rows already paired.
 */
export type Verdict = 'OK' | 'MISSING' | 'DIFFERENT' | 'AGAINST_RULE' | 'EXTRA';
export type Level = 'NONE' | 'LOW' | 'MEDIUM' | 'HIGH';
export interface Clause { no: string; heading: string; content: string }
export interface ThreeWayRow { label: string; template: string | null; rule: string | null; contract: string | null; verdict: Verdict; level: Level; note: string }

export const VERDICT: Record<Verdict, string> = { OK: 'Phù hợp', MISSING: 'Thiếu', DIFFERENT: 'Khác', AGAINST_RULE: 'Trái quy định', EXTRA: 'Bổ sung' };
export const LEVEL3: Record<Level, string> = { NONE: 'Không', LOW: 'Thấp', MEDIUM: 'Trung bình', HIGH: 'Cao' };

const PAIR_FROM = 0.3;
const SAME_FROM = 0.9;

const words = (s: string) => new Set(plain(s).split(/[^a-z0-9]+/).filter((x) => x.length > 1));

/** Jaccard over words: enough to tell «kept» from «edited» and to pair clauses on the same subject. */
export function similarity(a: string, b: string): number {
  const x = words(a), y = words(b);
  if (!x.size && !y.size) return 1;
  let both = 0;
  for (const t of x) if (y.has(t)) both++;
  return both / (x.size + y.size - both);
}

/** «Điều N.» clauses of a text; a text without articles is one block. */
export function clausesOf(text: string): Clause[] {
  const parts = splitArticles(text).filter((p) => p.label !== PREAMBLE);
  if (!parts.length) return text.trim() ? [{ no: 'Toàn văn', heading: '', content: text.trim() }] : [];
  return parts.map((p) => ({ no: p.label, heading: p.heading, content: p.content }));
}

const score = (a: Clause, b: Clause) => 0.6 * similarity(a.heading, b.heading) + 0.4 * similarity(a.content.slice(0, 400), b.content.slice(0, 400));
const scoreChecklist = (item: Clause, c: Clause) => Math.max(similarity(item.content, c.heading), 0.8 * similarity(item.content, c.content.slice(0, 300)));

/** Best pairs overall, highest score first, so an early clause never takes a later clause's true partner. */
export function bestPairs(na: number, nb: number, score: (i: number, j: number) => number, skipA = new Set<number>(), skipB = new Set<number>()): Map<number, number> {
  const pairs: [number, number, number][] = [];
  for (let i = 0; i < na; i++) {
    if (skipA.has(i)) continue;
    for (let j = 0; j < nb; j++) {
      if (skipB.has(j)) continue;
      const s = score(i, j);
      if (s >= PAIR_FROM) pairs.push([i, j, s]);
    }
  }
  pairs.sort((x, y) => y[2] - x[2]);
  const out = new Map<number, number>();
  const usedB = new Set<number>();
  for (const [i, j] of pairs) {
    if (out.has(i) || usedB.has(j)) continue;
    out.set(i, j);
    usedB.add(j);
  }
  return out;
}

const label = (c: Clause) => `${c.no}${c.heading ? `. ${c.heading}` : ''}`;

/** The three-way table. `partner`: the contract is the partner's own form, so departing from ours is weighed, not a breach. */
export function threeWay(contract: Clause[], template: Clause[], rule: Clause[], o: { checklist: boolean; partner: boolean }): ThreeWayRow[] {
  const tplToContract = bestPairs(template.length, contract.length, (i, j) => score(template[i], contract[j]));
  const ruleToTpl = bestPairs(rule.length, template.length, (i, j) => (o.checklist ? scoreChecklist(rule[i], template[j]) : score(rule[i], template[j])));
  const contractUsedByTpl = new Set(tplToContract.values());
  const ruleUsed = new Set(ruleToTpl.keys());
  const ruleToContract = bestPairs(rule.length, contract.length, (i, j) => (o.checklist ? scoreChecklist(rule[i], contract[j]) : score(rule[i], contract[j])), ruleUsed, contractUsedByTpl);
  const ruleOfTpl = new Map([...ruleToTpl].map(([r, t]) => [t, r]));
  const out: ThreeWayRow[] = [];
  const ruleShown = new Set<number>();
  const contractShown = new Set<number>();
  const add = (ti: number | null, ri: number | null, ci: number | null) => {
    if (ri !== null) ruleShown.add(ri);
    if (ci !== null) contractShown.add(ci);
    const t = ti === null ? null : template[ti], r = ri === null ? null : rule[ri], c = ci === null ? null : contract[ci];
    let verdict: Verdict, level: Level, note: string;
    if (!c) {
      verdict = 'MISSING';
      level = r ? (o.checklist ? 'MEDIUM' : 'HIGH') : o.partner ? 'LOW' : 'MEDIUM';
      note = r && t ? 'Hợp đồng thiếu điều có trong mẫu CTG và theo quy định' : r ? (o.checklist ? 'Hợp đồng chưa có nội dung theo checklist pháp lý' : 'Hợp đồng thiếu nội dung của mẫu theo quy định') : 'Hợp đồng thiếu điều của mẫu CTG';
    } else if (t) {
      const same = similarity(t.content, c.content) >= SAME_FROM;
      verdict = same ? 'OK' : 'DIFFERENT';
      level = same ? 'NONE' : o.partner ? 'LOW' : 'MEDIUM';
      note = same ? 'Giữ nguyên mẫu CTG' : o.partner ? 'Khác mẫu CTG: bản của đối tác, cần đánh giá, không mặc nhiên là vi phạm' : 'Câu chữ khác mẫu CTG';
    } else if (r) {
      const same = o.checklist || similarity(r.content, c.content) >= SAME_FROM;
      verdict = same ? 'OK' : 'DIFFERENT';
      level = same ? 'NONE' : 'LOW';
      note = o.checklist ? 'Có nội dung theo checklist pháp lý' : same ? 'Theo mẫu quy định' : 'Câu chữ khác mẫu theo quy định';
    } else {
      verdict = 'EXTRA';
      level = o.partner ? 'NONE' : 'LOW';
      note = 'Điều khoản không có trong mẫu CTG và mẫu theo quy định';
    }
    const name = c ? label(c) : t ? label(t) : r ? (o.checklist ? r.content : label(r)) : '';
    out.push({ label: name.slice(0, 500), template: t?.content ?? null, rule: r?.content ?? null, contract: c?.content ?? null, verdict, level, note });
  };
  for (let i = 0; i < template.length; i++) {
    const j = tplToContract.get(i) ?? null;
    let r = ruleOfTpl.get(i) ?? null;
    if (r === null && j !== null) {
      const hit = [...ruleToContract].find(([, cj]) => cj === j)?.[0];
      if (hit !== undefined) { r = hit; ruleToContract.delete(hit); }
    }
    add(i, r, j);
  }
  for (const [r, j] of ruleToContract) add(null, r, j);
  rule.forEach((_, r) => { if (!ruleShown.has(r)) add(null, r, null); });
  contract.forEach((_, j) => { if (!contractShown.has(j)) add(null, null, j); });
  return out;
}
