import { and, eq } from 'drizzle-orm';
import { db } from '@/lib/db';
import { brands } from '@/lib/db/schema';
import { getActiveBrandId } from '@/lib/active-brand';
import { openToken, sealToken } from '@/lib/token-crypto';
import { refreshAccessToken, xPostingConfigured } from '@/lib/x-oauth';
import { linkedinPostingConfigured } from '@/lib/linkedin-oauth';

export function appBase(): string {
  return (process.env.NEXT_PUBLIC_APP_URL ?? process.env.AUTH_URL ?? 'http://localhost:3000').replace(/\/$/, '');
}

/** The signed-in user's active brand, owned by them. */
export async function ownedActiveBrandId(userId: string): Promise<string | null> {
  const id = await getActiveBrandId(userId);
  if (!id) return null;
  const [b] = await db.select({ id: brands.id }).from(brands).where(and(eq(brands.id, id), eq(brands.userId, userId))).limit(1);
  return b?.id ?? null;
}

export async function postingStatus(brandId: string | null) {
  const [b] = brandId ? await db.select({
    xUsername: brands.xUsername, xAccessToken: brands.xAccessToken,
    linkedinPersonId: brands.linkedinPersonId, linkedinAccessToken: brands.linkedinAccessToken,
    linkedinTokenExpiresAt: brands.linkedinTokenExpiresAt,
  }).from(brands).where(eq(brands.id, brandId)).limit(1) : [];
  const liExpired = !!b?.linkedinTokenExpiresAt && b.linkedinTokenExpiresAt < new Date();
  return {
    x: { available: xPostingConfigured(), connected: !!b?.xAccessToken, username: b?.xUsername ?? null },
    linkedin: {
      available: linkedinPostingConfigured(),
      connected: !!b?.linkedinAccessToken && !liExpired,
      expired: !!b?.linkedinAccessToken && liExpired,
      expiresAt: b?.linkedinTokenExpiresAt?.toISOString() ?? null,
    },
  };
}

/** A usable X access token for the brand, refreshing (and saving the rotated pair) when near expiry. */
export async function xAccessFor(brandId: string): Promise<{ token: string; username: string | null } | null> {
  const [b] = await db.select({
    access: brands.xAccessToken, refresh: brands.xRefreshToken, exp: brands.xTokenExpiresAt, username: brands.xUsername,
  }).from(brands).where(eq(brands.id, brandId)).limit(1);
  if (!b?.access) return null;
  if (b.exp && b.exp.getTime() - Date.now() > 120_000) return { token: openToken(b.access)!, username: b.username };
  const refresh = openToken(b.refresh);
  if (!refresh) return null;
  const t = await refreshAccessToken(refresh);
  await db.update(brands).set({
    xAccessToken: sealToken(t.accessToken),
    xRefreshToken: sealToken(t.refreshToken ?? refresh),
    xTokenExpiresAt: t.expiresAt,
    updatedAt: new Date(),
  }).where(eq(brands.id, brandId));
  return { token: t.accessToken, username: b.username };
}

export async function linkedinAccessFor(brandId: string): Promise<{ token: string; personId: string } | null> {
  const [b] = await db.select({
    access: brands.linkedinAccessToken, person: brands.linkedinPersonId, exp: brands.linkedinTokenExpiresAt,
  }).from(brands).where(eq(brands.id, brandId)).limit(1);
  if (!b?.access || !b.person) return null;
  if (b.exp && b.exp < new Date()) return null;
  return { token: openToken(b.access)!, personId: b.person };
}
