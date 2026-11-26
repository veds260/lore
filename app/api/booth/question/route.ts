import { NextRequest, NextResponse } from 'next/server';
import { normalizeHandle } from '@/lib/booth/brand';
import { boothGuard } from '@/lib/booth/guard';
import { askQuestion } from '@/lib/booth/interview';
import { getRun } from '@/lib/booth/store';

/** One question for the person on stage, drawn from what their account already writes about. */
export async function GET(req: NextRequest) {
  const denied = await boothGuard();
  if (denied) return denied;

  const handle = normalizeHandle(req.nextUrl.searchParams.get('handle') ?? '');
  if (!handle) return NextResponse.json({ error: 'That is not an X handle' }, { status: 400 });

  const run = getRun(handle, req.nextUrl.searchParams.get('safe') === '1');
  if (!run) return NextResponse.json({ error: 'No run for that handle, start again' }, { status: 409 });

  return NextResponse.json(await askQuestion(run));
}
