import { Logger } from '@nestjs/common';
import { cert, getApp, getApps, initializeApp, type App } from 'firebase-admin/app';
import { getMessaging } from 'firebase-admin/messaging';

/** Firebase rejects these for good: the browser or phone is gone, so its token is dropped. */
const DEAD = new Set(['messaging/registration-token-not-registered', 'messaging/invalid-registration-token', 'messaging/invalid-argument']);

let app: App | null | undefined;
const log = new Logger('Push');

/** The Firebase app from the service account in the environment, or null when there is none (local, tests). */
function firebase(): App | null {
  if (app !== undefined) return app;
  const { FIREBASE_PROJECT_ID: projectId, FIREBASE_CLIENT_EMAIL: clientEmail, FIREBASE_PRIVATE_KEY: key } = process.env;
  // The key sits on one line in .env and secret stores, with «\n» written out.
  app = projectId && clientEmail && key ? (getApps().length ? getApp() : initializeApp({ credential: cert({ projectId, clientEmail, privateKey: key.replace(/\\n/g, '\n') }) })) : null;
  return app;
}

export interface PushMessage { title: string; body?: string; link?: string }

/**
 * Sends data only, so the app's service worker draws the notification and opens the link on this app's own address;
 * returns the tokens to forget.
 */
export async function push(tokens: string[], msg: PushMessage): Promise<string[]> {
  const fb = firebase();
  if (!fb || !tokens.length) return [];
  try {
    const res = await getMessaging(fb).sendEachForMulticast({ tokens, data: { title: msg.title, body: msg.body ?? '', link: msg.link ?? '' }, webpush: { headers: { Urgency: 'high' } } });
    return res.responses.flatMap((r, i) => (!r.success && DEAD.has(r.error?.code ?? '') ? [tokens[i]!] : []));
  } catch (e) {
    // The bell already holds the notice; a failed push must not fail the work that raised it.
    log.warn(`Không gửi được thông báo đẩy: ${(e as Error).message}`);
    return [];
  }
}
