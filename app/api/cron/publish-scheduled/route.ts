import { NextRequest, NextResponse } from 'next/server';
import { assertCronRequest, cronTriggeredBy } from '@/lib/cron-auth';
import { and, eq, gte, lte, sql } from 'drizzle-orm';
import { db } from '@/lib/db';
import { cronRuns, scheduledPosts, users } from '@/lib/db/schema';
import { sendMessage } from '@/lib/telegram';
import { LINKEDIN_SHARE_URL, xIntentUrl } from '@/lib/post-intents';
import { postTweet, postUrl as xPostUrl, xPostingConfigured } from '@/lib/x-oauth';
import { postToLinkedin } from '@/lib/linkedin-oauth';
import { linkedinAccessFor, xAccessFor } from '@/lib/posting-accounts';

export const maxDuration = 120;

const BATCH = 50;

// When a scheduled post is due: if the brand connected that platform for posting, publish it
// (official X API / LinkedIn Share API). Otherwise, or if posting fails, fall back to a
// Telegram reminder with a one-tap share link, which is what every post got before.
//
// X is pay-per-use for the operator (about $0.015 a text post, $0.20 with a link), so posts
// with links stay reminders and each user gets X_POSTS_PER_USER_MONTH auto-posts a month.

interface ItemResult {
  id: string;
  status: 'posted' | 'reminded' | 'marked' | 'skipped' | 'failed';
  error?: string;
}

const HAS_LINK = /https?:\/\/|\bwww\.|\b[a-z0-9-]+\.(com|xyz|io|ai|co|org|net|app|dev)\b/i;

function xMonthlyCap(): number {
  const n = Number(process.env.X_POSTS_PER_USER_MONTH ?? '60');
  return Number.isFinite(n) && n >= 0 ? n : 60;
}

async function xPostsThisMonth(userId: string): Promise<number> {
  const now = new Date();
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(scheduledPosts).where(and(
    eq(scheduledPosts.userId, userId),
    eq(scheduledPosts.platform, 'twitter'),
    eq(scheduledPosts.status, 'posted'),
    gte(scheduledPosts.postedAt, monthStart),
  ));
  return n;
}

// Returns the live URL, or null when this post should go out as a reminder instead.
async function tryPublish(post: typeof scheduledPosts.$inferSelect): Promise<{ url: string } | { skip: string }> {
  if (!post.brandId) return { skip: 'no brand' };
  if (post.platform === 'linkedin') {
    const li = await linkedinAccessFor(post.brandId);
    if (!li) return { skip: 'linkedin not connected' };
    const r = await postToLinkedin(li.token, li.personId, post.content);
    return { url: r.url };
  }
  if (!xPostingConfigured()) return { skip: 'x posting off' };
  if (HAS_LINK.test(post.content)) return { skip: 'has a link' };
  const x = await xAccessFor(post.brandId);
  if (!x) return { skip: 'x not connected' };
  if (await xPostsThisMonth(post.userId) >= xMonthlyCap()) return { skip: 'monthly x cap' };
  if (post.content.length > 280) return { skip: 'longer than 280' };
  const r = await postTweet(x.token, post.content);
  return { url: xPostUrl(x.username, r.id) };
}

function reminderText(platform: string, content: string): string {
  const link = platform === 'linkedin' ? LINKEDIN_SHARE_URL : xIntentUrl(content);
  const where = platform === 'linkedin' ? 'LinkedIn' : 'X';
  return `time to post this one on ${where}\n\n${content}\n\n${link}`;
}

export async function POST(req: NextRequest) {
  const unauthorized = assertCronRequest(req);
  if (unauthorized) return unauthorized;
  const triggeredBy = cronTriggeredBy(req);

  const start = Date.now();
  const results: ItemResult[] = [];
  const telegramReady = !!process.env.TELEGRAM_BOT_TOKEN;

  const due = await db
    .select({ id: scheduledPosts.id })
    .from(scheduledPosts)
    .where(and(eq(scheduledPosts.status, 'pending'), lte(scheduledPosts.scheduledFor, new Date())))
    .limit(BATCH);

  for (const item of due) {
    // Atomic claim, another concurrent run skips rows it can't claim.
    const [claimed] = await db.update(scheduledPosts)
      .set({ status: 'due' })
      .where(and(eq(scheduledPosts.id, item.id), eq(scheduledPosts.status, 'pending')))
      .returning();
    if (!claimed) {
      results.push({ id: item.id, status: 'skipped' });
      continue;
    }

    let publishError: string | null = null;
    try {
      const out = await tryPublish(claimed);
      if ('url' in out) {
        await db.update(scheduledPosts)
          .set({ status: 'posted', postedAt: new Date(), postUrl: out.url, error: null })
          .where(eq(scheduledPosts.id, claimed.id));
        results.push({ id: claimed.id, status: 'posted' });
        const [owner] = await db.select({ telegramChatId: users.telegramChatId }).from(users).where(eq(users.id, claimed.userId)).limit(1);
        if (telegramReady && owner?.telegramChatId) {
          await sendMessage(owner.telegramChatId, `posted on ${claimed.platform === 'linkedin' ? 'LinkedIn' : 'X'}: ${out.url}`).catch(() => {});
        }
        continue;
      }
    } catch (err) {
      publishError = (err instanceof Error ? err.message : String(err)).slice(0, 300);
      console.error('[publish-scheduled] publish failed, sending a reminder instead', publishError);
    }

    try {
      const [owner] = await db
        .select({ telegramChatId: users.telegramChatId })
        .from(users)
        .where(eq(users.id, claimed.userId))
        .limit(1);

      if (!telegramReady || !owner?.telegramChatId) {
        if (publishError) await db.update(scheduledPosts).set({ error: publishError }).where(eq(scheduledPosts.id, claimed.id));
        results.push({ id: claimed.id, status: 'marked' });
        continue;
      }

      const prefix = publishError ? `couldn't post this automatically (${publishError.slice(0, 120)}), so here it is to post yourself.\n\n` : '';
      await sendMessage(owner.telegramChatId, prefix + reminderText(claimed.platform, claimed.content));
      await db.update(scheduledPosts)
        .set({ status: 'done', error: publishError })
        .where(eq(scheduledPosts.id, claimed.id));
      results.push({ id: claimed.id, status: 'reminded' });
    } catch (err) {
      const message = (err instanceof Error ? err.message : String(err)).slice(0, 500);
      await db.update(scheduledPosts)
        .set({ error: message })
        .where(eq(scheduledPosts.id, claimed.id));
      results.push({ id: claimed.id, status: 'failed', error: message });
    }
  }

  const posted = results.filter(r => r.status === 'posted').length;
  const reminded = results.filter(r => r.status === 'reminded').length;
  const marked = results.filter(r => r.status === 'marked').length;
  const failed = results.filter(r => r.status === 'failed').length;

  let status: 'success' | 'partial' | 'failed' = 'success';
  if (failed > 0 && posted + reminded + marked === 0) status = 'failed';
  else if (failed > 0) status = 'partial';

  const durationMs = Date.now() - start;
  await db.insert(cronRuns).values({
    jobName: 'publish-scheduled',
    status,
    triggeredBy,
    result: { due: due.length, posted, reminded, marked, failed, details: results },
    durationMs,
  });

  return NextResponse.json({ ok: true, due: due.length, posted, reminded, marked, failed, durationMs, status, details: results });
}
