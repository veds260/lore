import { NextRequest, NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { eq } from 'drizzle-orm';
import { auth } from '@/lib/auth';
import { db } from '@/lib/db';
import { brands } from '@/lib/db/schema';
import { exchangeLinkedinCode, getLinkedinMember } from '@/lib/linkedin-oauth';
import { sealToken } from '@/lib/token-crypto';
import { appBase, ownedActiveBrandId } from '@/lib/posting-accounts';

const back = (param: string) => NextResponse.redirect(`${appBase()}/settings?${param}#posting`);

export async function GET(req: NextRequest) {
  const session = await auth();
  if (!session?.user?.id) return back('li_error=unauthorized');

  const code = req.nextUrl.searchParams.get('code');
  const state = req.nextUrl.searchParams.get('state');
  const jar = await cookies();
  const saved = jar.get('li_oauth_state')?.value;
  jar.delete('li_oauth_state');
  if (req.nextUrl.searchParams.get('error')) return back('li_error=denied');
  if (!code || !state || !saved || state !== saved) return back('li_error=state_mismatch');

  const brandId = await ownedActiveBrandId(session.user.id);
  if (!brandId) return back('li_error=no_brand');

  try {
    const t = await exchangeLinkedinCode(code);
    const me = await getLinkedinMember(t.accessToken);
    await db.update(brands).set({
      linkedinPersonId: me.sub,
      linkedinAccessToken: sealToken(t.accessToken),
      linkedinRefreshToken: null,
      linkedinTokenExpiresAt: t.expiresAt,
      updatedAt: new Date(),
    }).where(eq(brands.id, brandId));
    return back('li_connected=1');
  } catch (err) {
    console.error('[linkedin-oauth callback]', err instanceof Error ? err.message : err);
    return back('li_error=exchange_failed');
  }
}
