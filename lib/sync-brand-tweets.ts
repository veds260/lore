import { db } from '@/lib/db';
import { ownPosts, brands, followerSnapshots } from '@/lib/db/schema';
import { fetchUserTweets, fetchUserTweetsSince, fetchUserInfo, xAvailable } from '@/lib/twitterapi';
import { eq, sql } from 'drizzle-orm';

const SIX_MONTHS_MS = 6 * 30 * 24 * 60 * 60 * 1000;

// Reading someone's own posts is the first thing Lore does and the thing everything
// else is built on, so an install with no X access has to hear about it. Returning 0
// on its own looks exactly like an account that has never posted.
export const NO_X_ACCESS = process.env.LORE_HOSTED === 'true'
  ? 'Lore could not reach X just now, so no posts were imported. Sync the handle again in a few minutes.'
  : 'X lookups are not set up, so no posts were imported. Either put TWITTERAPI_IO_KEY in .env.local (key from twitterapi.io/dashboard), or open the setup page, go to Extras, pick Shared relay and unlock the free credits. Then sync the handle again.';

function warnNoX(where: string, handle: string): void {
  console.warn(`[${where}] @${handle.replace(/^@/, '')}: ${NO_X_ACCESS}`);
}

// Fast-path: profile info + 10 most recent tweets. Used during interview-first onboarding
// so the question generator has something specific to reference in Q1-Q9. ~2-3 seconds.
export async function quickSyncBrandTweets(brandId: string, handle: string): Promise<number> {
  if (!(await xAvailable())) {
    warnNoX('quickSyncBrandTweets', handle);
    return 0;
  }

  const [profileRes, tweetsRes] = await Promise.allSettled([
    fetchUserInfo(handle),
    fetchUserTweets(handle, 10),
  ]);

  // Profile info → avatar + follower snapshot + bio (appended to briefMd for richer interview context)
  if (profileRes.status === 'fulfilled' && profileRes.value) {
    const info = profileRes.value;
    const updates: Record<string, unknown> = { updatedAt: new Date() };
    if (info.avatarUrl) updates.avatarUrl = info.avatarUrl;

    // If we have a bio, append it to the briefMd so the AI sees who they are beyond just tweets
    if (info.description?.trim() || info.location?.trim()) {
      const [current] = await db.select({ briefMd: brands.briefMd }).from(brands).where(eq(brands.id, brandId)).limit(1);
      const bioBlock = [
        info.description?.trim() ? `X bio: ${info.description.trim()}` : null,
        info.location?.trim() ? `Location: ${info.location.trim()}` : null,
      ].filter(Boolean).join('\n');
      updates.briefMd = current?.briefMd ? `${current.briefMd}\n\n${bioBlock}` : bioBlock;
    }

    await db.update(brands).set(updates).where(eq(brands.id, brandId));
    if (info.followerCount != null) {
      await db.insert(followerSnapshots).values({
        brandId,
        platform: 'twitter',
        followerCount: info.followerCount,
      }).catch(() => {});
    }
  }

  // 10 most recent tweets → ownPosts
  if (tweetsRes.status === 'fulfilled' && tweetsRes.value.length > 0) {
    const tweets = tweetsRes.value;
    const now = new Date();
    try {
      await db.insert(ownPosts).values(
        tweets.map(t => ({
          brandId,
          platform: 'twitter',
          externalId: t.id,
          content: t.text,
          postedAt: new Date(t.createdAt),
          likeCount: t.likeCount ?? 0,
          retweetCount: t.retweetCount ?? 0,
          replyCount: t.replyCount ?? 0,
          viewCount: t.viewCount ?? 0,
          fetchedAt: now,
        }))
      ).onConflictDoNothing();
      return tweets.length;
    } catch (err) {
      console.error(`[quickSyncBrandTweets] insert failed:`, err instanceof Error ? err.message : err);
    }
  }
  return 0;
}

export async function syncBrandTweets(brandId: string, handle: string): Promise<number> {
  if (!(await xAvailable())) {
    warnNoX('syncBrandTweets', handle);
    return 0;
  }

  // Fetch profile info (avatar + follower count) alongside tweets
  const [userInfo] = await Promise.allSettled([
    fetchUserInfo(handle),
    Promise.resolve(null),
  ]);

  if (userInfo.status === 'fulfilled' && userInfo.value) {
    const info = userInfo.value;
    const updates: Record<string, unknown> = { updatedAt: new Date() };
    if (info.avatarUrl) updates.avatarUrl = info.avatarUrl;

    try {
      await db.update(brands).set(updates).where(eq(brands.id, brandId));

      if (info.followerCount != null) {
        await db.insert(followerSnapshots).values({
          brandId,
          platform: 'twitter',
          followerCount: info.followerCount,
        });
      }
    } catch (err) {
      console.error(`[syncBrandTweets] profile update failed:`, err instanceof Error ? err.message : err);
    }
  }

  const since = new Date(Date.now() - SIX_MONTHS_MS);
  let tweets: Awaited<ReturnType<typeof fetchUserTweetsSince>>;
  try {
    tweets = await fetchUserTweetsSince(handle, since, 200);
  } catch (err) {
    console.error(
      `[syncBrandTweets] @${handle.replace(/^@/, '')}: the X lookup failed, so no posts were imported. ${err instanceof Error ? err.message : String(err)}`,
    );
    return 0;
  }

  if (tweets.length === 0) {
    console.warn(`[syncBrandTweets] @${handle.replace(/^@/, '')}: X returned no posts from the last six months.`);
    return 0;
  }

  const BATCH = 50;
  let inserted = 0;
  const now = new Date();

  for (let i = 0; i < tweets.length; i += BATCH) {
    const batch = tweets.slice(i, i + BATCH);
    try {
      await db.insert(ownPosts).values(
        batch.map(t => ({
          brandId,
          platform: 'twitter',
          externalId: t.id,
          content: t.text,
          postedAt: new Date(t.createdAt),
          likeCount: t.likeCount ?? 0,
          retweetCount: t.retweetCount ?? 0,
          replyCount: t.replyCount ?? 0,
          viewCount: t.viewCount ?? 0,
          fetchedAt: now,
        }))
      ).onConflictDoUpdate({
        target: [ownPosts.brandId, ownPosts.externalId],
        set: {
          likeCount: sql`excluded.like_count`,
          retweetCount: sql`excluded.retweet_count`,
          replyCount: sql`excluded.reply_count`,
          viewCount: sql`excluded.view_count`,
          fetchedAt: sql`now()`,
        },
      });
      inserted += batch.length;
    } catch (err) {
      console.error(`[syncBrandTweets] Batch insert failed at offset ${i}:`, err instanceof Error ? err.message : err);
    }
  }
  return inserted;
}
