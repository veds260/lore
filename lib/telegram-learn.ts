import { db } from '@/lib/db';
import { corrections } from '@/lib/db/schema';
import { learnRule } from '@/lib/learning/learn-rule';
import { triggerConsolidate } from '@/lib/learning/learn-rule';
import { mirrorSelfLearningIntoVault } from '@/lib/vault/sync';

// Telegram's two ways to teach Lore, shared by the webhook bot and the worker:
// paste an edited version of a draft (learn the rule from the diff), or say what's wrong in
// plain words (store it as a correction, which applies on the very next draft).

type RecentDraft = { id: string; content: string; linkedinContent?: string };

export async function learnFromTelegramEdit(opts: {
  userId: string;
  brandId: string;
  recentDrafts: RecentDraft[];
  draftId?: string;
  revised: string;
  platform?: 'twitter' | 'linkedin';
}): Promise<string> {
  const draft = (opts.draftId && opts.recentDrafts.find(d => d.id === opts.draftId)) || opts.recentDrafts[0];
  if (!draft) return `i don't have a recent draft to compare that against. ask me for one first, then send back your version.`;

  // Compare against the version the user most likely edited.
  const useLinkedin = opts.platform === 'linkedin' || (!opts.platform && !!draft.linkedinContent && looksLikeLinkedin(opts.revised));
  const original = useLinkedin && draft.linkedinContent ? draft.linkedinContent : draft.content;

  const r = await learnRule({
    brandId: opts.brandId,
    userId: opts.userId,
    original,
    revised: opts.revised,
    platform: useLinkedin ? 'linkedin' : 'twitter',
    via: 'telegram edit',
  });
  if (r.learned) return `got it, new rule: ${r.name}. "${r.body}" it applies from the next draft.`;
  if (r.reason === 'no change') return `that's the same as the draft, nothing to learn there.`;
  if (r.reason === 'no rule') return `saw the edit but couldn't pull a rule out of it. if something specific bugged you, just tell me in plain words.`;
  return `couldn't learn from that one right now, try again in a minute.`;
}

export async function rememberTelegramRule(opts: { userId: string; brandId: string; note: string }): Promise<string> {
  const note = opts.note.trim().slice(0, 1000);
  if (!note) return `what should i change? say it in plain words.`;
  await db.insert(corrections).values({ brandId: opts.brandId, note, context: 'telegram' });
  await mirrorSelfLearningIntoVault({ userId: opts.userId, brandId: opts.brandId })
    .catch((e) => console.error('[telegram-learn] vault mirror failed', e instanceof Error ? e.message : e));
  triggerConsolidate(opts.brandId);
  return `noted, i'll stick to that from the next draft: "${note.slice(0, 200)}"`;
}

function looksLikeLinkedin(text: string): boolean {
  return text.length > 600 || (text.match(/\n\n/g) ?? []).length >= 5;
}
