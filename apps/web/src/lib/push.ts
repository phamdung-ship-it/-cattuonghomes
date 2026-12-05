'use client';

import { api } from '@home/ui';
import { getApp, getApps, initializeApp } from 'firebase/app';
import { getMessaging, getToken, isSupported, onMessage, type MessagePayload } from 'firebase/messaging';

// Web settings of the Cát Tường Firebase project (shared with HTQT). Public by design: every browser that opens the app
// receives them; the secret service account lives only on the server.
const CONFIG = {
  apiKey: 'AIzaSyAToCdGEmSuTflZjTuQe5jxvyDtNrtcbM4',
  authDomain: 'cattuonggroup.firebaseapp.com',
  projectId: 'cattuonggroup',
  messagingSenderId: '293785841367',
  appId: '1:293785841367:web:ca16961bf5983e607a8a92',
};
/** Cloud Messaging → Web Push certificates → Key pair (public); left empty, pushes stay off and the bell works as before. */
const VAPID_KEY = 'BEl7RmIh4lGzA2SPSELlYPI1omWGoOe8ghMbY_DVoon0GUx7qdrs6FT38_WmwaGXWmqQRZWjUQqF7WbICYWoDzg';
const SAVED = 'push-token';

export type PushState = 'off' | 'ask' | 'on' | 'blocked';

async function messaging() {
  if (typeof window === 'undefined' || !VAPID_KEY || !('serviceWorker' in navigator) || !(await isSupported().catch(() => false))) return null;
  return getMessaging(getApps().length ? getApp() : initializeApp(CONFIG));
}

/** Whether this browser can get pushes and whether the person has said yes. */
export async function pushState(): Promise<PushState> {
  if (!(await messaging())) return 'off';
  return Notification.permission === 'granted' ? 'on' : Notification.permission === 'denied' ? 'blocked' : 'ask';
}

/** Asks (only when `ask`, from a click) and hands this browser's token to the server; true when pushes are on. */
export async function enablePush(ask: boolean): Promise<boolean> {
  const m = await messaging();
  if (!m) return false;
  if (Notification.permission === 'default' && (!ask || (await Notification.requestPermission()) !== 'granted')) return false;
  if (Notification.permission !== 'granted') return false;
  await navigator.serviceWorker.register('/firebase-messaging-sw.js');
  // A worker just registered is still installing, and subscribing then fails; wait until it runs.
  const reg = await navigator.serviceWorker.ready;
  const token = await getToken(m, { vapidKey: VAPID_KEY, serviceWorkerRegistration: reg });
  if (!token) return false;
  await api('/api/notifications/push-token', { method: 'POST', body: { token } });
  localStorage.setItem(SAVED, token);
  return true;
}

/** On sign-out, so the next person on this computer does not get the last one's notices. */
export async function forgetPush() {
  const token = localStorage.getItem(SAVED);
  if (!token) return;
  localStorage.removeItem(SAVED);
  await api('/api/notifications/push-token/remove', { method: 'POST', body: { token } }).catch(() => {});
}

/** While the app is open the service worker stays quiet; the page hears the push instead. */
export async function onPush(cb: (p: MessagePayload) => void): Promise<() => void> {
  const m = await messaging();
  return m ? onMessage(m, cb) : () => {};
}
