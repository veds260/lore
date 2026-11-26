import { db } from '@/lib/db';
import { corrections } from '@/lib/db/schema';
import { learnFromEdit } from '@/lib/learn-from-edit';
import { boothUserId } from './brand';
import { buildTheirsPrompt, cleanTweet } from './draft';
import { boothGenerate, MODEL_MS, orFallback } from './model';
import type { BoothPost, BoothRead, BoothRedraft, BoothRule } from './types';

/**
 * He changes one line in their draft and Lore has to say what it just learned.
 * This runs the same learning path the app uses on a real edit: a skill row from
 * the diff, and a correction row, both scoped to the booth brand. Nothing is
 * mocked, which is why the next draft actually changes.
 */
export async function runRule(
  brandId: string,
  original: string,
  revised: string,
): Promise<BoothRule> {
  const started = Date.now();
  const userId = await boothUserId();

  const learned = await orFallback(
    learnFromEdit({ brandId, userId, original, revised, platform: 'twitter' }),
    MODEL_MS,
    (reason) => ({ learned: false as const, reason }),
  );

  if (!learned.learned || !learned.body) {
    return {
      rule: '',
      kind: '',
      stored: false,
      redraft: null,
      note: `nothing stored: ${learned.reason ?? 'the edit did not read as a rule'}`,
      ms: Date.now() - started,
    };
  }

  // The correction table is the other half of the real path: it feeds the same
  // voice context the next draft is built from.
  let stored = true;
  try {
    await db.insert(corrections).values({
      brandId,
      note: learned.body,
      context: 'edited live at a booth demo',
    });
  } catch {
    stored = false;
  }

  return {
    rule: learned.body,
    kind: learned.kind ?? 'voice_rule',
    stored,
    redraft: null,
    note: stored ? null : 'the rule was learned but the correction row did not save',
    ms: Date.now() - started,
  };
}

/** The same draft again, with the rule now sitting in the voice context. */
export async function runRedraft(
  brandId: string,
  read: BoothRead,
  posts: BoothPost[],
  topic: string,
  previous: string,
): Promise<BoothRedraft> {
  const started = Date.now();
  const prompt = await buildTheirsPrompt(brandId, read, posts, topic);

  return orFallback<BoothRedraft>(
    boothGenerate({ prompt, temperature: 0.85, maxTokens: 900, timeoutMs: MODEL_MS })
      .then((raw) => ({ text: cleanTweet(raw), live: true, note: null as string | null, ms: Date.now() - started })),
    MODEL_MS,
    (reason) => ({
      text: previous,
      live: false,
      note: `${reason}. the rule is saved and the next draft will use it, this is the version from before`,
      ms: Date.now() - started,
    }),
  );
}
