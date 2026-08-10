import { NextResponse, type NextRequest } from 'next/server';
import { ACCESS_COOKIE } from './lib/session';

/**
 * Route protection (P0-07). The middleware only checks that a token is
 * *present* — the API is the authority on whether it is valid. This keeps the
 * edge fast and means there is exactly one place that can grant access.
 */
const PUBLIC_PATHS = ['/login', '/rules'];

export function middleware(request: NextRequest): NextResponse {
  const { pathname } = request.nextUrl;

  const isPublic = PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));
  const hasToken = Boolean(request.cookies.get(ACCESS_COOKIE)?.value);

  if (!isPublic && !hasToken) {
    const url = request.nextUrl.clone();
    url.pathname = '/login';
    url.searchParams.set('next', pathname);
    return NextResponse.redirect(url);
  }

  if (pathname === '/login' && hasToken) {
    const url = request.nextUrl.clone();
    url.pathname = '/dashboard';
    url.search = '';
    return NextResponse.redirect(url);
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/((?!api|_next/static|_next/image|favicon.ico|.*\\.svg).*)'],
};
