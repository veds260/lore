import { and, asc, desc, eq } from 'drizzle-orm';
import { db } from '@/lib/db';
import { brands, followerSnapshots, ownPosts, users } from '@/lib/db/schema';

export { normalizeHandle } from './handle';

/**
 * Booth data is strangers' data and it must never turn up in his own Lore.
 *
 * Every handle typed at a booth becomes a brand owned by ONE local account that
 * is not him, kept inactive, and named so it is obvious in a table. His own
 * screens all read brands by his user id, so nothing he opens can reach these
 * rows, and `npm run booth:purge` deletes that account, which takes the brands,
 * posts, skills and corrections with it.
 */
export const BOOTH_EMAIL = 'booth-demo@lore.localhost';
export const BOOTH_BRAND_PREFIX = 'booth demo ';

/** The local account every booth brand hangs off. Created on first use. */
export async function boothUserId(): Promise<string> {
  const [existing] = await db.select({ id: users.id }).from(users).where(eq(users.email, BOOTH_EMAIL)).limit(1);
  if (existing) return existing.id;
  const [created] = await db
    .insert(users)
    .values({ email: BOOTH_EMAIL, name: 'Booth demo (local only)' })
    .returning({ id: users.id });
  return created.id;
}

export async function ensureBoothBrand(handle: string): Promise<string> {
  const userId = await boothUserId();
  const [existing] = await db
    .select({ id: brands.id })
    .from(brands)
    .where(and(eq(brands.userId, userId), eq(brands.handle, handle)))
    .orderBy(asc(brands.createdAt))
    .limit(1);
  if (existing) return existing.id;

  const [created] = await db
    .insert(brands)
    .values({
      userId,
      name: `${BOOTH_BRAND_PREFIX}@${handle}`,
      handle,
      isActive: false, // keeps it out of every brand picker and every active-brand query
    })
    .returning({ id: brands.id });
  return created.id;
}

export interface BrandFacts {
  bio: string | null;
  avatarUrl: string | null;
  followers: number | null;
  posts: Array<{ text: string; views: number; likes: number; postedAt: Date }>;
}

export async function readBrandFacts(brandId: string, limit = 10): Promise<BrandFacts> {
  const [brand] = await db
    .select({ briefMd: brands.briefMd, avatarUrl: brands.avatarUrl })
    .from(brands)
    .where(eq(brands.id, brandId))
    .limit(1);

  const [followers] = await db
    .select({ count: followerSnapshots.followerCount })
    .from(followerSnapshots)
    .where(eq(followerSnapshots.brandId, brandId))
    .orderBy(desc(followerSnapshots.recordedAt))
    .limit(1);

  const rows = await db
    .select({
      content: ownPosts.content,
      viewCount: ownPosts.viewCount,
      likeCount: ownPosts.likeCount,
      postedAt: ownPosts.postedAt,
    })
    .from(ownPosts)
    .where(and(eq(ownPosts.brandId, brandId), eq(ownPosts.platform, 'twitter')))
    .orderBy(desc(ownPosts.postedAt))
    .limit(limit);

  // quickSync writes the X bio into briefMd, which is where the topic comes from.
  const bio = brand?.briefMd?.match(/X bio:\s*(.+)/)?.[1]?.trim() ?? null;

  return {
    bio: bio || null,
    avatarUrl: brand?.avatarUrl ?? null,
    followers: followers?.count ?? null,
    posts: rows.map((r) => ({
      text: r.content,
      views: r.viewCount,
      likes: r.likeCount,
      postedAt: r.postedAt,
    })),
  };
}
