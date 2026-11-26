import { parseJSON } from '@/lib/ai';
import { buildPrompt, enforceTwitterBreaks, LENGTH_GUIDE, stripEmDashes } from '@/lib/post-prompt';
import { formatVoiceSection, loadVoiceContext } from '@/lib/voice-context';
import { loadRun, saveRun } from './cache';
import { FIXTURE_DRAFT } from './fixture';
import { boothGenerate, MODEL_MS, orFallback } from './model';
import { pickTopic } from './topic';
import type { BoothDraft, BoothPost, BoothRead } from './types';

function voiceExamples(posts: BoothPost[]): string {
  const top = [...posts].sort((a, b) => b.likes - a.likes).slice(0, 4).filter((p) => p.text.trim());
  if (top.length === 0) return '';
  return `## How this creator actually writes — voice examples from their own published posts\nMatch this rhythm, sentence length, vocabulary, density, and opener style. Do NOT borrow the topics — only the SHAPE of the writing.\n\n${top
    .map((p, i) => `### Example ${i + 1} (X)\n${p.text.trim()}`)
    .join('\n\n')}`;
}

/** What a chat assistant hands back when nobody has told it who is writing. */
function genericPrompt(topic: string): string {
  return `Write a tweet about: ${topic}\n\nReturn only the tweet.`;
}

export async function buildTheirsPrompt(brandId: string, read: BoothRead, posts: BoothPost[], topic: string): Promise<string> {
  const voice = formatVoiceSection(await loadVoiceContext(brandId));
  return buildPrompt({
    topic,
    voiceGuide: voice,
    brandName: `@${read.handle}`,
    guide: LENGTH_GUIDE.auto,
    chat: true,
    directWrite: true,
    platform: 'twitter',
    recentPostsContext: voiceExamples(posts),
    contentStyle: 'mixed',
    brandNiche: null,
  });
}

export function cleanTweet(raw: string): string {
  const parsed = parseJSON<{ twitter?: string; type?: string }>(raw);
  const text = parsed?.twitter?.trim() || raw.replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
  return enforceTwitterBreaks(stripEmDashes(text));
}

/** What the draft screen shows while the real one is still being written. */
export async function pendingDraft(read: BoothRead, posts: BoothPost[]): Promise<BoothDraft> {
  const { topic, source } = pickTopic(read, posts);
  const cached = await loadRun();
  const base = cached?.draft ?? FIXTURE_DRAFT;
  return {
    ...base,
    topic,
    topicSource: source,
    live: false,
    note: 'still writing, so this pair is a saved example from an earlier run. it swaps in on its own',
    ms: 0,
  };
}

/**
 * The slide that sells: the same topic written by a model that knows nothing
 * about them, next to one written through their own voice guide and their own
 * posts. Both calls go out together and each one has its own eight seconds.
 */
export async function runDraft(
  brandId: string | null,
  read: BoothRead,
  posts: BoothPost[],
  opts: { safe?: boolean } = {},
): Promise<BoothDraft> {
  const started = Date.now();
  const { topic, source } = pickTopic(read, posts);

  if (opts.safe || !brandId) {
    const cached = await loadRun();
    const base = cached?.draft ?? FIXTURE_DRAFT;
    await new Promise((r) => setTimeout(r, 1800));
    return { ...base, live: false, note: opts.safe ? 'safe mode, replayed from the last run, no model call' : 'no live brand, replayed from the last run', ms: Date.now() - started };
  }

  const cached = await loadRun();
  const fallback = cached?.draft ?? FIXTURE_DRAFT;
  const notes: string[] = [];

  const theirsPrompt = await buildTheirsPrompt(brandId, read, posts, topic);

  const [generic, theirs] = await Promise.all([
    orFallback(
      boothGenerate({ prompt: genericPrompt(topic), temperature: 0.7, maxTokens: 400, timeoutMs: MODEL_MS }),
      MODEL_MS,
      (reason) => { notes.push(`the plain version ${reason}, so this one is saved from an earlier run`); return fallback.generic; },
    ),
    orFallback(
      boothGenerate({ prompt: theirsPrompt, temperature: 0.85, maxTokens: 900, timeoutMs: MODEL_MS }).then(cleanTweet),
      MODEL_MS,
      (reason) => { notes.push(`their version ${reason}, so this one is saved from an earlier run`); return fallback.theirs; },
    ),
  ]);

  const draft: BoothDraft = {
    topic,
    topicSource: source,
    generic: generic.replace(/^["']|["']$/g, '').trim(),
    theirs,
    live: notes.length === 0,
    note: notes.length ? notes.join(', ') : null,
    ms: Date.now() - started,
  };

  if (draft.live) await saveRun(read, draft);
  return draft;
}
