import { NextRequest, NextResponse } from 'next/server';
import { assertCronRequest, cronTriggeredBy } from '@/lib/cron-auth';
import { db } from '@/lib/db';
import { cronRuns } from '@/lib/db/schema';
import { callAI, MODEL_CREATIVE, MODEL_EXTRACT, MODEL_AGENT, MODEL_LONG_CONTEXT } from '@/lib/ai';
import { adminEmails, sendMail } from '@/lib/mail';

export const maxDuration = 120;

// Daily canary: one tiny call per model role. A retired or broken model used to fail
// silently inside interviews and drafting for days; this catches it the same morning
// and emails the admins. Costs a fraction of a cent a day.

const ROLES = [
  ['creative', MODEL_CREATIVE],
  ['extract', MODEL_EXTRACT],
  ['agent', MODEL_AGENT],
  ['longform', MODEL_LONG_CONTEXT],
] as const;

export async function POST(req: NextRequest) {
  const unauthorized = assertCronRequest(req);
  if (unauthorized) return unauthorized;
  const start = Date.now();

  const results = await Promise.all(ROLES.map(async ([name, role]) => {
    const t = Date.now();
    try {
      const reply = await callAI({ model: role, prompt: 'Reply with the single word: ok', temperature: 0, maxTokens: 20 });
      return { role: name, ok: reply.length > 0, ms: Date.now() - t };
    } catch (e) {
      return { role: name, ok: false, ms: Date.now() - t, error: (e instanceof Error ? e.message : String(e)).slice(0, 300) };
    }
  }));

  const failed = results.filter(r => !r.ok);
  const status = failed.length === 0 ? 'success' : 'failed';
  await db.insert(cronRuns).values({
    jobName: 'model-health',
    status,
    triggeredBy: cronTriggeredBy(req),
    result: { results },
    durationMs: Date.now() - start,
  });

  if (failed.length && adminEmails().length) {
    await sendMail({
      to: adminEmails(),
      subject: `Lore: ${failed.length} model role(s) failing`,
      text: `The daily model check failed. Interviews, drafting or rule learning may be broken until this is fixed.\n\n${failed.map(f => `${f.role}: ${'error' in f ? f.error : 'empty reply'}`).join('\n')}\n\nOverride a model without a deploy with OPENROUTER_MODEL_<ROLE> on the server.`,
    });
  }

  return NextResponse.json({ ok: failed.length === 0, results }, { status: failed.length ? 500 : 200 });
}
