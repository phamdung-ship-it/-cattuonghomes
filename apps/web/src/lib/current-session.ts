import { ACCESS_COOKIE, can, cookieValues, type AccessClaims } from '@home/auth';
import { headers } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import { readSession } from './session';

// Kept out of session.ts: the proxy imports that file and must not pull in next/headers.
export async function currentSession(): Promise<AccessClaims | null> {
  return readSession(cookieValues((await headers()).get('cookie'), ACCESS_COOKIE));
}

/** For a page: the session when it holds one of these permissions; otherwise the page does not exist. */
export async function pageFor(...perms: string[]): Promise<AccessClaims> {
  const session = await currentSession();
  if (!session) redirect('/dang-nhap');
  // No right named: any signed-in person; can() with none would refuse everyone but the admin.
  if (perms.length && !can(session, ...perms)) notFound();
  return session;
}
