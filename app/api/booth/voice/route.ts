import { NextRequest, NextResponse } from 'next/server';
import { normalizeHandle } from '@/lib/booth/brand';
import { boothGuard } from '@/lib/booth/guard';
import { raceJob } from '@/lib/booth/model';
import { getRun } from '@/lib/booth/store';

export async function GET(req: NextRequest) {
  const denied = await boothGuard();
  if (denied) return denied;

  const handle = normalizeHandle(req.nextUrl.searchParams.get('handle') ?? '');
  const safe = req.nextUrl.searchParams.get('safe') === '1';
  if (!handle) return NextResponse.json({ error: 'That is not an X handle' }, { status: 400 });

  const run = getRun(handle, safe);
  if (!run) return NextResponse.json({ error: 'No run for that handle, start again' }, { status: 409 });

  // The screen already has the lines measured from their posts, so a slow model
  // call costs nothing: it comes back pending and swaps in on the next ask.
  const { value, pending } = await raceJob(run.voice, { lines: run.read.lines, live: false, note: null });
  return NextResponse.json({ ...value, pending });
}
