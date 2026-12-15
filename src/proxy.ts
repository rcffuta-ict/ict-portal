import { NextResponse } from 'next/server'
import type { NextRequest } from 'next/server'

export async function proxy(request: NextRequest) {
  // UX-only: presence of a session cookie decides redirect vs. allow.
  // Real authorization happens in server actions/components (see AGENTS.md).
  const token = request.cookies.get('rcf-session')?.value
  const { pathname } = request.nextUrl

  // Define route types
  const isAuthPage = pathname.startsWith('/login')
  const isPublicAsset = pathname.startsWith('/_next') || pathname.startsWith('/api') ||
                       pathname.includes('.') // Files with extensions (images, etc.)
  const isDashboardPage = pathname.startsWith('/dashboard')

  // Skip middleware for public assets
  if (isPublicAsset) {
    return NextResponse.next()
  }

  // Public routes that don't need authentication
  // /profile is open to everyone, signed in or not: a leader registers with their
  // level's token like any member. The token is checked by the page's actions.
  // /academics is the same: members submit a semester's results with the Academic
  // Unit's round token, and its actions check the token and who the member is.
  const publicRoutes = ['/', '/profile', '/academics', '/about', '/lo-app', '/events']
  const isPublicRoute = publicRoutes.includes(pathname) ||
                       (pathname.startsWith('/events/')
                           && pathname !== '/events/new'
                           && !pathname.endsWith('/admin')
                           && !pathname.endsWith('/edit')) ||
                       // Lo! is a login-free app, and a shared testimony link must open
                       // for someone with no account at all. What each page shows is
                       // still decided by the server actions, not here.
                       pathname.startsWith('/lo-app/')

  // Handle authentication requirements
  if (!token) {
    // Unauthenticated user trying to access dashboard
    if (isDashboardPage) {
      const loginUrl = new URL('/login', request.url)
      loginUrl.searchParams.set('returnUrl', pathname)
      return NextResponse.redirect(loginUrl)
    }

    // Allow access to public routes and auth pages
    if (isPublicRoute || isAuthPage) {
      return NextResponse.next()
    }

    // For any other route, redirect to login (defensive approach)
    const loginUrl = new URL('/login', request.url)
    loginUrl.searchParams.set('returnUrl', pathname)
    return NextResponse.redirect(loginUrl)
  }

  // Authenticated user - redirect away from auth pages to dashboard
  if (token && isAuthPage) {
    const returnUrl = request.nextUrl.searchParams.get('returnUrl')
    const redirectUrl = returnUrl && returnUrl.startsWith('/') ? returnUrl : '/dashboard'
    return NextResponse.redirect(new URL(redirectUrl, request.url))
  }

  return NextResponse.next()
}

export const config = {
  matcher: [
    /*
     * Match all request paths except for the ones starting with:
     * - api (API routes)
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico (favicon file)
     * - public (public files)
     */
    '/((?!api|_next/static|_next/image|favicon.ico|public).*)',
  ],
}
