import type { NextRequest } from 'next/server';

// The address the person is actually using. On the hosted service that's the canonical app
// URL. A self-hosted install can run on any port or on 127.0.0.1, and a link built from the
// default NEXT_PUBLIC_APP_URL (localhost:3000) would land on the wrong address and lose the
// session cookie, so use the request's own host there.
export function requestOrigin(req: NextRequest): string {
  if (process.env.LORE_HOSTED === 'true' && process.env.NEXT_PUBLIC_APP_URL) {
    return process.env.NEXT_PUBLIC_APP_URL.replace(/\/$/, '');
  }
  const host = req.headers.get('x-forwarded-host') ?? req.headers.get('host');
  const proto = req.headers.get('x-forwarded-proto') ?? req.nextUrl.protocol.replace(':', '');
  if (host) return `${proto}://${host}`;
  return (process.env.NEXT_PUBLIC_APP_URL ?? req.nextUrl.origin).replace(/\/$/, '');
}
