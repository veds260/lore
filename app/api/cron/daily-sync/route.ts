import { NextRequest, NextResponse } from 'next/server';
import { assertCronRequest, cronTriggeredBy } from '@/lib/cron-auth';
import { db } from '@/lib/db';
import { brands, cronRuns, drafts, ownPosts } from '@/lib/db/schema';
import { eq, isNotNull, isNull, and, gte } from 'drizzle-orm';
import { syncBrandTweets } from '@/lib/sync-brand-tweets';
import { syncLinkedInPosts } from '@/lib/sync-linkedin-posts';
import { learnRule } from '@/lib/learning/learn-rule';
import { brandBaseline, engagementScore, learnFromOutlier, OUTLIER_MULTIPLIER } from '@/lib/learning/learn-from-performance';

function bigrams(str: string): Set<string> {
  const s = str.toLowerCase().replace(/\s+/g, ' ').trim();
  const set = new Set<string>();
  for (let i = 0; i < s.length - 1; i++) set.add(s.slice(i, i + 2));
  return set;
}

function jaccardSimilarity(a: string, b: string): number {
  const ba = bigrams(a);
  const bb = bigrams(b);
  let intersection = 0;
  for (const g of ba) if (bb.has(g)) intersection++;
  const union = ba.size + bb.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

type Match = {
  draftId: string;
  userId: string;
  draft: string;
  posted: string;
  platform: string;
  similarity: number;
  metrics: { likes: number; reposts: number; replies: number; comments: number; views: number };
};

async function matchDraftsToOwnPosts(brandId: string): Promise<Match[]> {
  // Only match drafts that haven't been matched yet
  const unmatchedDrafts = await db
    .select({ id: drafts.id, content: drafts.content, userId: drafts.userId })
    .from(drafts)
    .where(and(eq(drafts.brandId, brandId), isNull(drafts.postedAt)));

  if (unmatchedDrafts.length === 0) return [];

  // Look at own posts from the last 60 days
  const since = new Date(Date.now() - 60 * 24 * 60 * 60 * 1000);
  const recentPosts = await db
    .select({
      content: ownPosts.content,
      platform: ownPosts.platform,
      postedAt: ownPosts.postedAt,
      likeCount: ownPosts.likeCount,
      retweetCount: ownPosts.retweetCount,
      replyCount: ownPosts.replyCount,
      commentCount: ownPosts.commentCount,
      viewCount: ownPosts.viewCount,
    })
    .from(ownPosts)
    .where(and(eq(ownPosts.brandId, brandId), gte(ownPosts.postedAt, since)));

  if (recentPosts.length === 0) return [];

  const matches: Match[] = [];
  for (const post of recentPosts) {
    let best: (typeof unmatchedDrafts)[number] | null = null;
    let bestScore = 0;

    for (const draft of unmatchedDrafts) {
      const score = jaccardSimilarity(draft.content, post.content);
      if (score > bestScore) {
        bestScore = score;
        best = draft;
      }
    }

    if (best && bestScore >= 0.65) {
      await db.update(drafts)
        .set({
          postedAt: post.postedAt,
          likes: post.likeCount,
          reposts: post.retweetCount,
          replies: post.replyCount + post.commentCount,
          impressions: post.viewCount,
          status: 'posted',
          updatedAt: new Date(),
        })
        .where(eq(drafts.id, best.id));

      matches.push({
        draftId: best.id,
        userId: best.userId,
        draft: best.content,
        posted: post.content,
        platform: post.platform,
        similarity: bestScore,
        metrics: { likes: post.likeCount, reposts: post.retweetCount, replies: post.replyCount, comments: post.commentCount, views: post.viewCount },
      });

      // Remove from candidates so it can't match again
      const idx = unmatchedDrafts.findIndex(d => d.id === best!.id);
      if (idx !== -1) unmatchedDrafts.splice(idx, 1);
    }
  }

  return matches;
}

// Per run and per brand, so a backlog of matches can't fire dozens of model calls at once.
const MAX_EDIT_LEARNS = 3;
const MAX_OUTLIER_LEARNS = 2;

// What the matches teach: the hand edit made before posting (draft vs posted text), and how the
// post did against the brand's own baseline on that platform.
async function learnFromMatches(brandId: string, matches: Match[]) {
  let edits = 0;
  let outliers = 0;
  const baselines = new Map<string, number | null>();

  for (const m of matches) {
    // A near-identical match means it went out as drafted, nothing to learn from the text.
    if (edits < MAX_EDIT_LEARNS && m.similarity < 0.97) {
      const r = await learnRule({
        brandId, userId: m.userId, original: m.draft, revised: m.posted,
        platform: m.platform, via: 'posted version',
      }).catch((e) => ({ learned: false, reason: e instanceof Error ? e.message : String(e) }));
      if (r.learned) edits++;
    }

    if (!baselines.has(m.platform)) baselines.set(m.platform, await brandBaseline(brandId, m.platform));
    const baseline = baselines.get(m.platform);
    if (!baseline) continue;
    const multiplier = engagementScore(m.platform, m.metrics) / baseline;
    await db.update(drafts).set({ engagementScore: multiplier }).where(eq(drafts.id, m.draftId));

    if (outliers < MAX_OUTLIER_LEARNS && multiplier >= OUTLIER_MULTIPLIER) {
      const r = await learnFromOutlier({
        brandId, userId: m.userId, platform: m.platform, content: m.posted, metrics: m.metrics, multiplier,
      }).catch((e) => ({ learned: false, reason: e instanceof Error ? e.message : String(e) }));
      if (r.learned) outliers++;
    }
  }
  return { edits, outliers };
}

// Triggered by Railway cron or admin panel. Not user-facing.
export async function POST(req: NextRequest) {
  const unauthorized = assertCronRequest(req);
  if (unauthorized) return unauthorized;
  const triggeredBy = cronTriggeredBy(req);

  const start = Date.now();
  const results: Record<string, { twitter: number; linkedin: number; matched: number; learnedEdits: number; learnedOutliers: number }> = {};

  const activeBrands = await db
    .select({ id: brands.id, handle: brands.handle, linkedinHandle: brands.linkedinHandle })
    .from(brands)
    .where(eq(brands.isActive, true));

  for (const brand of activeBrands) {
    let twitterSynced = 0;
    let linkedinSynced = 0;

    if (brand.handle) {
      twitterSynced = await syncBrandTweets(brand.id, brand.handle);
    }

    if (brand.linkedinHandle) {
      linkedinSynced = await syncLinkedInPosts(brand.id, brand.linkedinHandle);
    }

    const matches = await matchDraftsToOwnPosts(brand.id);
    const learned = matches.length
      ? await learnFromMatches(brand.id, matches).catch((e) => {
          console.error('[daily-sync] learning failed', brand.id, e instanceof Error ? e.message : e);
          return { edits: 0, outliers: 0 };
        })
      : { edits: 0, outliers: 0 };

    results[brand.id] = { twitter: twitterSynced, linkedin: linkedinSynced, matched: matches.length, learnedEdits: learned.edits, learnedOutliers: learned.outliers };
  }

  const durationMs = Date.now() - start;
  const totalTwitter = Object.values(results).reduce((s, r) => s + r.twitter, 0);
  const totalLinkedin = Object.values(results).reduce((s, r) => s + r.linkedin, 0);
  const totalMatched = Object.values(results).reduce((s, r) => s + r.matched, 0);

  await db.insert(cronRuns).values({
    jobName: 'daily-sync',
    status: 'success',
    triggeredBy,
    result: { brands: activeBrands.length, totalTwitter, totalLinkedin, totalMatched, perBrand: results },
    durationMs,
  });

  return NextResponse.json({ ok: true, brands: activeBrands.length, totalTwitter, totalLinkedin, totalMatched, durationMs });
}
