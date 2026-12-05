import { ACCESS_COOKIE, cookieValues } from '@home/auth';
import { NextResponse, type NextRequest } from 'next/server';
import { pmScreenAllowed } from './lib/modules';
import { readSession } from './lib/session';

// An expired access token is normal after 15 minutes: the sign-in page renews it silently from the
// refresh cookie and comes straight back, so the person does not see the form.
export async function proxy(req: NextRequest) {
  const session = await readSession(cookieValues(req.headers.get('cookie'), ACCESS_COOKIE));
  if (session) {
    // Same answer as a page refused by pageFor(): «not found», so a hidden screen does not announce itself.
    if (!pmScreenAllowed(session, req.nextUrl.pathname)) return NextResponse.rewrite(new URL('/khong-tim-thay', req.url));
    return NextResponse.next();
  }
  const url = req.nextUrl.clone();
  url.pathname = '/dang-nhap';
  url.search = `?next=${encodeURIComponent(req.nextUrl.pathname + req.nextUrl.search)}`;
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ['/((?!dang-nhap|auth/|api/|upload/|_next/|logo-cattuong.png|login-|favicon.ico|firebase-messaging-sw.js|modules/).*)'],
};
