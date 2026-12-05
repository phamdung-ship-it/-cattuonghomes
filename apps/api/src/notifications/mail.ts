import { Logger } from '@nestjs/common';
import { createTransport, type Transporter } from 'nodemailer';

const log = new Logger('Mail');
let transport: Transporter | null | undefined;

/** SMTP from the environment (SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, MAIL_FROM); none set means mail is off. */
function smtp(): Transporter | null {
  if (transport !== undefined) return transport;
  const host = process.env.SMTP_HOST;
  if (!host) return (transport = null);
  const port = Number(process.env.SMTP_PORT ?? 587);
  // A self-hosted server is judged on its pace: a burst of mail from a young IP reads as spam, so send at most one a second.
  transport = createTransport({
    host,
    port,
    secure: port === 465,
    pool: true,
    maxConnections: 1,
    rateDelta: 1000,
    rateLimit: 1,
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS ?? '' } : undefined,
  });
  return transport;
}

export const mailReady = () => smtp() !== null;

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

const APP = 'ERP Khối Home';

/**
 * The message a reminder becomes. Spam filters reward mail that looks like a person's: a real HTML document with the same
 * words as its text part, one link whose text says where it goes and whose address is the app's own domain, no images, no
 * shouting, and a footer saying why the reader gets it.
 */
export function renderMail(subject: string, text: string, url: string) {
  const footer = `Thư tự động từ ${APP} – Cát Tường Group. Anh/chị nhận thư này vì có việc cần xử lý trên hệ thống; vui lòng không trả lời thư này.`;
  const paragraphs = esc(text).split(/\n{2,}/).map((p) => `<p style="margin:0 0 12px">${p.replace(/\n/g, '<br>')}</p>`).join('');
  const html = `<!DOCTYPE html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(subject)}</title></head>`
    + `<body style="margin:0;padding:24px;background:#f4f6f5"><div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e1e6e3;border-radius:8px;padding:24px;font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.6;color:#17211d">`
    + `<p style="margin:0 0 16px;font-weight:bold;color:#1f5f4a">${APP}</p>${paragraphs}`
    + (url ? `<p style="margin:20px 0"><a href="${esc(url)}" style="color:#1f5f4a;font-weight:bold">Mở trên ${APP}</a></p>` : '')
    + `<p style="margin:24px 0 0;padding-top:12px;border-top:1px solid #e1e6e3;font-size:12px;color:#5b6660">${esc(footer)}</p></div></body></html>`;
  return { subject: subject.replace(/\s+/g, ' ').trim().slice(0, 200), text: `${text}${url ? `\n\nMở trên ${APP}: ${url}` : ''}\n\n--\n${footer}`, html };
}

/** Sends one message per address with an optional link back to the app; a failure is logged, never thrown into business code. */
export async function sendMail(to: string[], subject: string, text: string, link?: string): Promise<number> {
  const t = smtp();
  if (!t || !to.length) return 0;
  const url = link ? `${(process.env.WEB_URL ?? '').replace(/\/$/, '')}${link}` : '';
  const m = renderMail(subject, text, url);
  let sent = 0;
  for (const addr of to) {
    try {
      // Auto-Submitted keeps out-of-office replies from bouncing back to a mailbox nobody reads.
      await t.sendMail({ from: process.env.MAIL_FROM ?? process.env.SMTP_USER, to: addr, ...m, headers: { 'Auto-Submitted': 'auto-generated', 'X-Auto-Response-Suppress': 'All' } });
      sent++;
    } catch (e) {
      log.warn(`Không gửi được thư tới ${addr}: ${(e as Error).message}`);
    }
  }
  return sent;
}
