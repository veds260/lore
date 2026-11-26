import { quickSyncBrandTweets } from '@/lib/sync-brand-tweets';
import { ensureBoothBrand, readBrandFacts } from './brand';
import { evidenceLines, median, voiceStats } from './evidence';
import { loadRun, saveRun } from './cache';
import { FIXTURE_READ } from './fixture';
import { boothGenerate, MODEL_MS, orFallback, SCREEN_MS, withDeadline } from './model';
import type { BoothPost, BoothRead } from './types';

function day(d: Date): string {
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

export interface ReadResult {
  read: BoothRead;
  /** Their real posts, kept on the server: the drafts are built from these. */
  posts: BoothPost[];
  brandId: string | null;
}

async function replay(reason: string): Promise<ReadResult> {
  const cached = await loadRun();
  const base = cached?.read ?? FIXTURE_READ;
  return {
    read: { ...base, live: false, note: `${reason}. showing ${cached ? `the last run, @${base.handle}` : 'the built-in example'}`, ms: 0 },
    posts: [],
    brandId: null,
  };
}

/**
 * The first screen a stranger sees, so it has one job: put real numbers up fast.
 * The X lookup is the same one the rest of Lore uses, capped at eight seconds,
 * and if it does not land in time the screen says so and plays the last run.
 */
export async function runRead(handle: string, opts: { safe?: boolean } = {}): Promise<ReadResult> {
  const started = Date.now();

  if (opts.safe) {
    const cached = await loadRun();
    const base = cached?.read ?? FIXTURE_READ;
    // Safe mode is still a demo, so it moves at the speed a real lookup moves at.
    await new Promise((r) => setTimeout(r, 1200));
    return {
      read: { ...base, live: false, note: `safe mode, ${cached ? `replaying @${base.handle} from the last run` : 'built-in example'}, no live lookup`, ms: Date.now() - started },
      posts: [],
      brandId: null,
    };
  }

  let brandId: string;
  try {
    brandId = await ensureBoothBrand(handle);
  } catch (err) {
    return replay(`the database said no (${err instanceof Error ? err.message : 'unknown'})`);
  }

  let note: string | null = null;
  try {
    await withDeadline(quickSyncBrandTweets(brandId, handle), SCREEN_MS);
  } catch {
    note = 'the X lookup ran past 8 seconds, this is whatever landed before then';
  }

  const facts = await readBrandFacts(brandId, 10);
  if (facts.posts.length === 0) {
    return replay(`X gave nothing back for @${handle} within 8 seconds`);
  }

  const posts: BoothPost[] = facts.posts.map((p) => ({
    text: p.text,
    views: p.views,
    likes: p.likes,
    postedAt: p.postedAt.toISOString(),
  }));

  // twitterapi does not always carry view counts. Likes are the honest stand-in.
  const metric: 'views' | 'likes' = posts.some((p) => p.views > 0) ? 'views' : 'likes';
  const numbers = posts.map((p) => (metric === 'views' ? p.views : p.likes));
  const best = [...posts].sort((a, b) => (metric === 'views' ? b.views - a.views : b.likes - a.likes))[0] ?? null;
  const oldest = facts.posts[facts.posts.length - 1].postedAt;
  const newest = facts.posts[0].postedAt;

  const stats = voiceStats(posts);
  const read: BoothRead = {
    handle,
    name: null,
    avatarUrl: facts.avatarUrl,
    bio: facts.bio,
    followers: facts.followers,
    postsRead: posts.length,
    best,
    median: median(numbers),
    metric,
    span: `${day(oldest)} to ${day(newest)}`,
    stats,
    lines: evidenceLines(stats),
    live: true,
    note,
    ms: Date.now() - started,
  };

  await saveRun(read, null);
  return { read, posts, brandId };
}

/**
 * The same three facts, put into sentences by the model. The screen already has
 * the evidence version on it, so this is an upgrade, never a wait.
 */
export interface VoiceLines { lines: string[]; live: boolean; note: string | null }

export async function runVoiceLines(read: BoothRead, posts: BoothPost[]): Promise<VoiceLines> {
  if (posts.length === 0) return { lines: read.lines, live: false, note: null };

  const samples = posts.slice(0, 8).map((p, i) => `${i + 1}. ${p.text.replace(/\s+/g, ' ').slice(0, 280)}`).join('\n');
  const prompt = `Here are ${Math.min(posts.length, 8)} real posts from @${read.handle}:

${samples}

Measured from those posts:
- median length ${read.stats.medianWords} words
- ${read.stats.lowercaseStarts} of ${read.stats.sample} start on a lowercase letter
- ${read.stats.blockPosts} of ${read.stats.sample} are broken into blocks with a blank line
${read.stats.topOpener ? `- ${read.stats.topOpener.count} of ${read.stats.sample} open with ${read.stats.topOpener.label}` : '- no repeated opener'}

Write exactly three lines describing how this person writes: one on rhythm and length, one on capitalisation, one on the hooks they lean on. Rules:
- All lowercase, plain words, under 16 words each.
- Every line must carry a number or a quoted phrase from the posts above.
- No compliments, no advice, no em dashes, no questions.
- Return the three lines only, one per line, no numbering.`;

  return orFallback<VoiceLines>(
    (async () => {
      const text = await boothGenerate({ prompt, role: 'extract', temperature: 0.4, maxTokens: 220, timeoutMs: MODEL_MS });
      // Strip a bullet or "2." list marker only. A line that opens on its own
      // count, "7 of 10 start on a capital", has to keep the 7.
      const lines = text.split('\n').map((l) => l.replace(/^\s*(?:[-*•]\s+|\d{1,2}[.)]\s+)/, '').trim()).filter(Boolean).slice(0, 3);
      if (lines.length < 3) throw new Error('the model returned fewer than three lines');
      return { lines, live: true, note: null };
    })(),
    MODEL_MS,
    (reason) => ({ lines: read.lines, live: false, note: `${reason}, so these are straight from the numbers` }),
  );
}
