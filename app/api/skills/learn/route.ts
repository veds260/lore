import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { getActiveBrandId } from '@/lib/active-brand';
import { learnRule } from '@/lib/learning/learn-rule';

// Board and chat call this after a revise chain is accepted. The extraction, contradiction
// check and voice-doc refresh all live in lib/learning/learn-rule.ts.
export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ skill: null }, { status: 200 });

  const { original, revised, instructions, platform } = await req.json().catch(() => ({}));
  if (!original?.trim() || !revised?.trim()) return NextResponse.json({ skill: null });

  // Resolve the brand the user is actually working in (cookie-backed), never
  // "newest active brand" (on agency accounts that wrote skills to the wrong brand).
  const brandId = await getActiveBrandId(session.user.id);
  if (!brandId) return NextResponse.json({ skill: null });

  const result = await learnRule({
    brandId,
    userId: session.user.id,
    original,
    revised,
    instructions: Array.isArray(instructions) ? instructions : [],
    platform,
    via: 'revise',
  });

  if (!result.learned && result.reason && !['no change', 'no rule'].includes(result.reason)) {
    console.error('[skills/learn]', result.reason);
  }
  return NextResponse.json({ skill: result.learned ? { name: result.name, body: result.body } : null });
}
