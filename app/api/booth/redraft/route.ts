import { NextRequest, NextResponse } from 'next/server';
import { normalizeHandle } from '@/lib/booth/brand';
import { boothGuard } from '@/lib/booth/guard';
import { raceJob } from '@/lib/booth/model';
import { getRun, startRedraft } from '@/lib/booth/store';

export async function POST(req: NextRequest) {
  const denied = await boothGuard();
  if (denied) return denied;

  const body = await req.json().catch(() => ({})) as { handle?: string; previous?: string };
  const handle = normalizeHandle(body.handle ?? '');
  if (!handle) return NextResponse.json({ error: 'That is not an X handle' }, { status: 400 });

  const run = getRun(handle);
  if (!run?.brandId) return NextResponse.json({ error: 'That run was not live' }, { status: 409 });

  const previous = body.previous ?? (await run.draft).theirs;
  const { value, pending } = await raceJob(
    startRedraft(run, previous),
    { text: previous, live: false, note: 'still writing it again with the rule applied', ms: 0 },
  );
  return NextResponse.json({ ...value, pending });
}
