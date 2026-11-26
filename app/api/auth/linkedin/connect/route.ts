import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { randomBytes } from 'crypto';
import { auth } from '@/lib/auth';
import { buildLinkedinAuthUrl, linkedinPostingConfigured } from '@/lib/linkedin-oauth';
import { appBase } from '@/lib/posting-accounts';

export async function GET() {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.redirect(`${appBase()}/login`);
  if (!linkedinPostingConfigured()) return NextResponse.redirect(`${appBase()}/settings?li_error=not_configured`);
  const state = randomBytes(24).toString('base64url');
  const jar = await cookies();
  jar.set('li_oauth_state', state, { httpOnly: true, secure: appBase().startsWith('https'), sameSite: 'lax', maxAge: 600, path: '/' });
  return NextResponse.redirect(buildLinkedinAuthUrl(state));
}
