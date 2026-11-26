import { db } from '@/lib/db';
import { ownPosts, skills } from '@/lib/db/schema';
import { and, eq, gte } from 'drizzle-orm';
import { callAI, parseJSON, MODEL_EXTRACT } from '@/lib/ai';
import { encryptSkillBody } from '@/lib/skills-crypto';
import { modelAvailable } from '@/lib/providers';
import { triggerConsolidate } from '@/lib/learning/learn-rule';

// Learning from outcomes, not just edits. When a post that came from a Lore draft clearly beats
// the brand's own baseline, the reason it worked becomes a rule. Edits teach what to avoid,
// outliers teach what to repeat.

export type PostMetrics = { likes: number; reposts: number; replies: number; comments: number; views: number };

// X and LinkedIn reward different things. On LinkedIn comments are the strongest reach signal,
// so they carry the most weight there. Raw views are left out on purpose: they follow reach,
// they don't explain it.
export function engagementScore(platform: string, m: PostMetrics): number {
  if (platform === 'linkedin') return m.likes + 3 * (m.comments + m.replies) + 2 * m.reposts;
  return m.likes + 2 * m.reposts + 3 * m.replies;
}

// Median engagement of the brand's own posts on one platform over the last 90 days.
// Needs at least 8 posts or the baseline is noise and we skip (one big hit is not a pattern).
export async function brandBaseline(brandId: string, platform: string): Promise<number | null> {
  const since = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);
  const rows = await db
    .select({ like: ownPosts.likeCount, rt: ownPosts.retweetCount, reply: ownPosts.replyCount, comment: ownPosts.commentCount, view: ownPosts.viewCount })
    .from(ownPosts)
    .where(and(eq(ownPosts.brandId, brandId), eq(ownPosts.platform, platform), gte(ownPosts.postedAt, since)));
  if (rows.length < 8) return null;
  const scores = rows
    .map(r => engagementScore(platform, { likes: r.like, reposts: r.rt, replies: r.reply, comments: r.comment, views: r.view }))
    .sort((a, b) => a - b);
  const mid = Math.floor(scores.length / 2);
  const median = scores.length % 2 ? scores[mid] : (scores[mid - 1] + scores[mid]) / 2;
  return median > 0 ? median : null;
}

export const OUTLIER_MULTIPLIER = 2;

export async function learnFromOutlier(opts: {
  brandId: string;
  userId: string;
  platform: string;
  content: string;
  metrics: PostMetrics;
  multiplier: number;
}): Promise<{ learned: boolean; name?: string; reason?: string }> {
  if (opts.multiplier < OUTLIER_MULTIPLIER) return { learned: false, reason: 'not an outlier' };
  if (!(await modelAvailable())) return { learned: false, reason: 'no model backend' };

  const platformLabel = opts.platform === 'linkedin' ? 'LinkedIn' : 'X (Twitter)';
  const prompt = `This ${platformLabel} post did ${opts.multiplier.toFixed(1)}x better than the author's usual post (${opts.metrics.likes} likes, ${opts.metrics.comments + opts.metrics.replies} comments/replies, ${opts.metrics.reposts} reposts).

## The post
${opts.content}

Name the ONE thing about how this post is built that most likely made it beat the baseline, as a rule to repeat. Look at the hook (line 1), the format and shape, the angle, the length, and the ending. Ignore the topic itself, the rule must work on other topics.

- Be concrete: describe the exact move in 1-2 sentences so a writer could copy the move on a different topic.
- If nothing about the construction stands out (it was likely timing or the topic), return null.
- No platitudes ("be engaging").

Return ONLY a JSON object, or the literal text null:
{"name":"5-8 word rule name","kind":"hook_formula"|"structure_template","body":"the move in 1-2 sentences"}`;

  let text: string;
  try {
    text = await callAI({ model: MODEL_EXTRACT, prompt, temperature: 0.3, maxTokens: 300 });
  } catch (e) {
    return { learned: false, reason: e instanceof Error ? e.message : 'model error' };
  }
  if (text.trim() === 'null' || !text.includes('{')) return { learned: false, reason: 'no rule' };
  const parsed = parseJSON<{ name?: string; kind?: string; body?: string }>(text);
  if (!parsed?.name || !parsed?.body) return { learned: false, reason: 'unparseable' };
  const kind = parsed.kind === 'structure_template' ? 'structure_template' : 'hook_formula';

  try {
    await db.insert(skills).values({
      brandId: opts.brandId,
      userId: opts.userId,
      scope: 'brand',
      name: parsed.name,
      kind,
      body: encryptSkillBody(`${parsed.body} (Worked on ${platformLabel}: ${opts.multiplier.toFixed(1)}x the usual engagement.)`),
      status: 'active',
      // Lower than an explicit edit (0.7): one outlier is a signal, not proof.
      confidence: 0.65,
      source: 'auto',
      triggerConditions: { keywords: [opts.platform] },
      evidence: { via: 'performance', platform: opts.platform, multiplier: opts.multiplier, metrics: opts.metrics, post: opts.content },
    });
  } catch (e) {
    return { learned: false, reason: e instanceof Error ? e.message : 'insert failed' };
  }
  triggerConsolidate(opts.brandId);
  return { learned: true, name: parsed.name };
}
