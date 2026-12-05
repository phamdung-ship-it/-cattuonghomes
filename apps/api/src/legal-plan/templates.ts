/** Fills «{key}» blanks; a key with no value becomes «[cần bổ sung: label]», which the draft counts as a blank. */
export function fill(text: string, values: Record<string, string>, labels: Record<string, string>): string {
  return text.replace(/\{([a-z0-9_]+)\}/g, (_, k: string) => values[k]?.trim() || `[cần bổ sung: ${labels[k] ?? k}]`);
}

export interface TemplateText { subject: string; issuer: string; unit: string; number: string; authority: string; recipients: string[]; bases: string[]; body: string; receivers: string[]; signerTitle: string }

export function render(t: TemplateText, values: Record<string, string>, labels: Record<string, string>): TemplateText {
  const f = (s: string) => fill(s, values, labels);
  return {
    subject: f(t.subject), issuer: f(t.issuer), unit: f(t.unit), number: f(t.number), authority: f(t.authority), body: f(t.body), signerTitle: f(t.signerTitle),
    recipients: t.recipients.map(f), bases: t.bases.map(f), receivers: t.receivers.map(f),
  };
}
