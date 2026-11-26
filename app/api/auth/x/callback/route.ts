import { NextRequest, NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { eq } from 'drizzle-orm';
import { auth } from '@/lib/auth';
import { db } from '@/lib/db';
import { brands } from '@/lib/db/schema';
import { exchangeCode, getMe } from '@/lib/x-oauth';
import { sealToken } from '@/lib/token-crypto';
import { appBase, ownedActiveBrandId } from '@/lib/posting-accounts';

const back = (param: string) => NextResponse.redirect(`${appBase()}/settings?${param}#posting`);

export async function GET(req: NextRequest) {
  const session = await auth();
  if (!session?.user?.id) return back('x_error=unauthorized');

  const code = req.nextUrl.searchParams.get('code');
  const state = req.nextUrl.searchParams.get('state');
  const jar = await cookies();
  const savedState = jar.get('x_oauth_state')?.value;
  const verifier = jar.get('x_oauth_verifier')?.value;
  jar.delete('x_oauth_state');
  jar.delete('x_oauth_verifier');
  if (!code || !state || !savedState || state !== savedState || !verifier) return back('x_error=state_mismatch');

  const brandId = await ownedActiveBrandId(session.user.id);
  if (!brandId) return back('x_error=no_brand');

  try {
    const tokens = await exchangeCode(code, verifier);
    const me = await getMe(tokens.accessToken); // the one identity read, at connect time only
    await db.update(brands).set({
      xUserId: me.id,
      xUsername: me.username,
      xAccessToken: sealToken(tokens.accessToken),
      xRefreshToken: sealToken(tokens.refreshToken),
      xTokenExpiresAt: tokens.expiresAt,
      xScope: tokens.scope,
      updatedAt: new Date(),
    }).where(eq(brands.id, brandId));
    return back('x_connected=1');
  } catch (err) {
    console.error('[x-oauth callback]', err instanceof Error ? err.message : err);
    return back('x_error=exchange_failed');
  }
}
