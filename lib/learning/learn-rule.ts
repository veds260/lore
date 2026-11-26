import { db } from '@/lib/db';
import { skills } from '@/lib/db/schema';
import { eq, and } from 'drizzle-orm';
import { callAI, parseJSON, MODEL_EXTRACT } from '@/lib/ai';
import { SHORT_TEXT_BANS } from '@/lib/craft-rules';
import { encryptSkillBody, decryptSkillBody } from '@/lib/skills-crypto';
import { mirrorSelfLearningIntoVault } from '@/lib/vault/sync';
import { modelAvailable } from '@/lib/providers';

// The one place an edit becomes a rule. Every path that learns from a change goes through here:
// the board and chat (after a revise chain), the connector (portal edits), the daily sync (the
// version that was actually posted vs the draft), and the Telegram agent (a pasted edit).

export const VALID_KINDS = ['hook_formula', 'structure_template', 'voice_rule', 'format_rule', 'avoidance_rule'] as const;
export type SkillKind = typeof VALID_KINDS[number];

export type LearnRuleResult = {
  learned: boolean;
  reason?: string;
  skillId?: string;
  name?: string;
  kind?: SkillKind;
  body?: string;
  superseded?: string | null;
};

export async function learnRule(opts: {
  brandId: string;
  userId: string;
  original: string;
  revised: string;
  instructions?: string[];
  platform?: string | null;
  // What produced the change, shown in evidence: 'revise', 'dashboard edit', 'posted version', 'telegram edit'.
  via?: string;
}): Promise<LearnRuleResult> {
  const original = (opts.original || '').trim();
  const revised = (opts.revised || '').trim();
  if (!original || !revised) return { learned: false, reason: 'missing text' };
  if (original === revised) return { learned: false, reason: 'no change' };
  if (!(await modelAvailable())) return { learned: false, reason: 'no model backend' };

  const platformLabel = opts.platform === 'linkedin' ? 'LinkedIn' : 'X (Twitter)';
  const instructionList = (opts.instructions ?? []).filter(Boolean);
  const instructionSection = instructionList.length > 0
    ? `\n## Revision instructions used (in order)\n${instructionList.map((inst, i) => `${i + 1}. "${inst}"`).join('\n')}\n`
    : '';
  const how = opts.via === 'posted version'
    ? 'The writer edited this draft by hand before posting it. The second version is what actually went live.'
    : instructionList.length > 1
      ? `A writer revised this post through ${instructionList.length} rounds of revision.`
      : 'A writer revised this post.';

  const prompt = `${how} Platform: ${platformLabel}.
${instructionSection}
## Original post (before the change)
${original}

## Final version (after the change)
${revised}

Study what the writer started with, what they asked for, and what they ended up with. Extract the single most specific, reusable writing rule this change demonstrates.

This rule applies to ALL future posts for this brand (X, LinkedIn, Telegram drafts), so phrase it so it makes sense on any platform, unless the change only makes sense for ${platformLabel}, in which case say so in the rule.

Rules for extraction:
- Be concrete: the exact pattern in 1-2 sentences, with what to do AND what to avoid.
- Bias toward EXTRACTING. Even small revisions usually teach something (tone, structure, vocabulary, length, capitalisation, what to cut).
- Return null ONLY when the change is purely typographical or the same idea reworded with no lesson.
- No empty platitudes ("be clearer"), but DO extract the specific application of one.
- If several instructions were used, find the overarching preference behind them.

Good rules:
- "Lead the hook with a precise timeframe or number ('6 months', '400 decks') instead of vague quantifiers ('many', 'most')."
- "Never end a post with an engagement question, close on the last concrete beat."
- "Strip consultant phrasing like 'represents a significant' and 'remains limited', it reads as AI."

Bad rules:
- "Be more specific and engaging."
- "Make the post sharper."

${SHORT_TEXT_BANS}

Return ONLY a JSON object, or the literal text null if no clear rule can be extracted:
{"name":"5-8 word rule name","kind":"hook_formula"|"structure_template"|"voice_rule"|"format_rule"|"avoidance_rule","body":"the rule in 1-2 sentences"}`;

  let text: string;
  try {
    text = await callAI({ model: MODEL_EXTRACT, prompt, temperature: 0.3, maxTokens: 400 });
  } catch (e) {
    return { learned: false, reason: e instanceof Error ? e.message : 'model error' };
  }
  if (text.trim() === 'null' || !text.includes('{')) return { learned: false, reason: 'no rule' };

  const parsed = parseJSON<{ name?: string; kind?: string; body?: string }>(text);
  if (!parsed?.name || !parsed?.body) return { learned: false, reason: 'unparseable' };
  const kind: SkillKind = VALID_KINDS.includes(parsed.kind as SkillKind) ? (parsed.kind as SkillKind) : 'voice_rule';
  const body = parsed.body;

  // Contradiction check and trigger keywords, in parallel.
  const existing = await db
    .select({ id: skills.id, body: skills.body })
    .from(skills)
    .where(and(eq(skills.brandId, opts.brandId), eq(skills.status, 'active')))
    .catch(() => [] as Array<{ id: string; body: string }>);

  const keywordPrompt = `Writing rule: "${body}"

Extract 3-5 topic keywords that indicate WHEN this rule is most relevant.
Generic rules (always apply) should return ["all", "always"].

Return ONLY JSON: {"keywords": ["word1", "word2", "word3"]}`;

  const contradictionPrompt = existing.length
    ? `Existing writing rules for this brand:
${existing.map((s, i) => { let b = s.body; try { b = decryptSkillBody(s.body); } catch { /* plain */ } return `${i + 1}. ${b}`; }).join('\n')}

New rule being added: "${body}"

Does the new rule CONTRADICT, REPLACE, or REFINE any existing rule?
- CONTRADICT: directly opposes an existing rule
- REPLACE: covers the same ground as an existing rule but more specifically or correctly
- NEW: genuinely new, no conflict

Return ONLY JSON: {"action": "CONTRADICT"|"REPLACE"|"NEW", "supersedes_index": number|null, "reason": "one sentence"}`
    : null;

  const [keywordText, contradictionText] = await Promise.all([
    callAI({ model: MODEL_EXTRACT, prompt: keywordPrompt, temperature: 0.1, maxTokens: 150 }).catch(() => ''),
    contradictionPrompt
      ? callAI({ model: MODEL_EXTRACT, prompt: contradictionPrompt, temperature: 0.1, maxTokens: 200 }).catch(() => '')
      : Promise.resolve(''),
  ]);

  let triggerConditions: { keywords: string[] } = { keywords: [] };
  const kw = keywordText ? parseJSON<{ keywords?: string[] }>(keywordText) : null;
  if (kw?.keywords && Array.isArray(kw.keywords)) triggerConditions = { keywords: kw.keywords };

  const newSkillId = crypto.randomUUID();
  let supersededId: string | null = null;
  const c = contradictionText ? parseJSON<{ action?: string; supersedes_index?: number | null }>(contradictionText) : null;
  if (
    c && (c.action === 'CONTRADICT' || c.action === 'REPLACE') &&
    typeof c.supersedes_index === 'number' && c.supersedes_index >= 1 && c.supersedes_index <= existing.length
  ) {
    supersededId = existing[c.supersedes_index - 1].id;
    await db.update(skills)
      .set({ status: 'dismissed', supersededBy: newSkillId, updatedAt: new Date() })
      .where(eq(skills.id, supersededId))
      .catch((e) => console.error('[learn-rule] supersede failed', e instanceof Error ? e.message : e));
  }

  try {
    await db.insert(skills).values({
      id: newSkillId,
      brandId: opts.brandId,
      userId: opts.userId,
      scope: 'brand',
      name: parsed.name,
      kind,
      body: encryptSkillBody(body),
      status: 'active',
      confidence: 0.7,
      source: 'auto',
      triggerConditions,
      evidence: { original, revised, instruction: instructionList.join(' → ') || opts.via || 'edit', via: opts.via ?? 'revise' },
    });
  } catch (e) {
    console.error('[learn-rule] insert failed', e instanceof Error ? e.message : e);
    return { learned: false, reason: e instanceof Error ? e.message : 'insert failed' };
  }

  // Re-synthesize only this brand's voice doc. Always scoped, never every brand.
  triggerConsolidate(opts.brandId);
  await mirrorSelfLearningIntoVault({ userId: opts.userId, brandId: opts.brandId })
    .catch((e) => console.error('[learn-rule] vault mirror failed', e instanceof Error ? e.message : e));

  return { learned: true, skillId: newSkillId, name: parsed.name, kind, body, superseded: supersededId };
}

export function triggerConsolidate(brandId: string) {
  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? process.env.NEXTAUTH_URL ?? '';
  if (!appUrl) return;
  fetch(`${appUrl}/api/cron/consolidate-skills`, {
    method: 'POST',
    headers: { 'x-cron-secret': process.env.CRON_SECRET ?? '', 'Content-Type': 'application/json' },
    body: JSON.stringify({ brandId }),
  }).catch((e) => console.error('[learn-rule] consolidate trigger failed', e instanceof Error ? e.message : e));
}
