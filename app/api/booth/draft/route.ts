import { NextRequest, NextResponse } from 'next/server';
import { normalizeHandle } from '@/lib/booth/brand';
import { pendingDraft } from '@/lib/booth/draft';
import { boothGuard } from '@/lib/booth/guard';
import { raceJob } from '@/lib/booth/model';
import { getRun } from '@/lib/booth/store';

/**
 * Answers inside eight seconds whatever the model is doing. A draft that is
 * still being written comes back marked pending with a saved pair on screen,
 * and the page asks again until the real one lands.
 */
export async function GET(req: NextRequest) {
  const denied = await boothGuard();
  if (denied) return denied;

  const handle = normalizeHandle(req.nextUrl.searchParams.get('handle') ?? '');
  const safe = req.nextUrl.searchParams.get('safe') === '1';
  if (!handle) return NextResponse.json({ error: 'That is not an X handle' }, { status: 400 });

  const run = getRun(handle, safe);
  if (!run) return NextResponse.json({ error: 'No run for that handle, start again' }, { status: 409 });

  const { value, pending } = await raceJob(run.draft, await pendingDraft(run.read, run.posts));
  return NextResponse.json({ ...value, pending });
}
