import { NextRequest, NextResponse } from 'next/server';
import { normalizeHandle } from '@/lib/booth/brand';
import { boothGuard } from '@/lib/booth/guard';
import { postFromAnswer } from '@/lib/booth/interview';
import { getRun } from '@/lib/booth/store';

/** What they just said out loud, written back as a post in their own voice. */
export async function POST(req: NextRequest) {
  const denied = await boothGuard();
  if (denied) return denied;

  const body = await req.json().catch(() => null) as { handle?: string; question?: string; answer?: string; safe?: boolean } | null;
  const handle = normalizeHandle(body?.handle ?? '');
  const answer = (body?.answer ?? '').trim();
  if (!handle || !answer) return NextResponse.json({ error: 'handle and answer are required' }, { status: 400 });

  const run = getRun(handle, Boolean(body?.safe));
  if (!run) return NextResponse.json({ error: 'No run for that handle, start again' }, { status: 409 });

  try {
    return NextResponse.json(await postFromAnswer(run, body?.question ?? '', answer));
  } catch {
    return NextResponse.json({ error: 'the model did not answer in time, press enter to try again' }, { status: 504 });
  }
}
