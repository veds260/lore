import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { auth } from '@/lib/auth';
import { buildAuthUrl, codeChallenge, generateCodeVerifier, xPostingConfigured } from '@/lib/x-oauth';
import { appBase } from '@/lib/posting-accounts';

// Starts the X OAuth2 PKCE flow. State and verifier live in short-lived httpOnly cookies.
export async function GET() {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.redirect(`${appBase()}/login`);
  if (!xPostingConfigured()) return NextResponse.redirect(`${appBase()}/settings?x_error=not_configured`);

  const state = generateCodeVerifier();
  const verifier = generateCodeVerifier();
  const challenge = await codeChallenge(verifier);
  const jar = await cookies();
  const opts = { httpOnly: true, secure: appBase().startsWith('https'), sameSite: 'lax' as const, maxAge: 600, path: '/' };
  jar.set('x_oauth_state', state, opts);
  jar.set('x_oauth_verifier', verifier, opts);
  return NextResponse.redirect(buildAuthUrl(state, challenge));
}
