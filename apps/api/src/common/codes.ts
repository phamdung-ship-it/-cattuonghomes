/**
 * The number after the highest code with this prefix. Counting rows instead hands out a code that already exists once
 * an earlier draft is deleted. shortcut: the highest code is found by text order, right while numbers keep their padding.
 */
export const nextNumber = (last: { code: string } | null, prefix: string): number => (last ? Number(last.code.slice(prefix.length)) || 0 : 0) + 1;
