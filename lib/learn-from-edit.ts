import { learnRule, type SkillKind } from '@/lib/learning/learn-rule';

export interface LearnFromEditResult {
  learned: boolean;
  reason?: string;
  name?: string;
  kind?: SkillKind;
  body?: string;
}

// Connector and Booth entry point: a writer edited a generated draft before shipping it.
// Same extraction as the board (lib/learning/learn-rule.ts), with an explicit brand and user.
export async function learnFromEdit(opts: {
  brandId: string;
  userId: string;
  original: string;
  revised: string;
  platform?: string;
}): Promise<LearnFromEditResult> {
  const r = await learnRule({ ...opts, via: 'dashboard edit' });
  return { learned: r.learned, reason: r.reason, name: r.name, kind: r.kind, body: r.body };
}
