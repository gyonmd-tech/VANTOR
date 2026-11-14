import { NextResponse, type NextRequest } from 'next/server';

/**
 * Optimistic auth check only: no session cookie → go to /login. The real check is the API's
 * AuthGuard on every request (docs/foundation/08); this just avoids flashing protected pages.
 */
export function proxy(request: NextRequest) {
  const hasSession = request.cookies.has('sid');
  const { pathname } = request.nextUrl;

  // M7b: the register opens without a session — an activated device keeps selling offline with the
  // cashier's PIN (ADR-028); every API call is still checked by the device token or the session.
  if (!hasSession && pathname !== '/login' && pathname !== '/pos' && !pathname.startsWith('/pos/')) {
    const url = new URL('/login', request.url);
    if (pathname !== '/') url.searchParams.set('next', pathname);
    return NextResponse.redirect(url);
  }
  if (hasSession && pathname === '/login') {
    return NextResponse.redirect(new URL('/dashboard', request.url));
  }
  return NextResponse.next();
}

export const config = {
  // Everything except the API proxy, Next internals and static files (brand logos, icons, manifest).
  matcher: ['/((?!api|_next/static|_next/image|favicon.ico|.*\\.[a-z0-9]+$).*)'],
};
