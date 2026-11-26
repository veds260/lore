import { NextRequest, NextResponse } from 'next/server';
import { normalizeHandle } from '@/lib/booth/brand';
import { boothGuard } from '@/lib/booth/guard';
import { startRun } from '@/lib/booth/store';

/**
 * Pulls a handle before the person walks up. Returns as soon as the read is in,
 * the drafts keep writing in the background, so the screen he then shows them
 * comes up with nothing to wait for.
 */
export async function POST(req: NextRequest) {
  const denied = await boothGuard();
  if (denied) return denied;

  const body = await req.json().catch(() => ({})) as { handle?: string };
  const handle = normalizeHandle(body.handle ?? '');
  if (!handle) return NextResponse.json({ error: 'That is not an X handle' }, { status: 400 });

  const run = await startRun(handle, { reuse: false });
  return NextResponse.json({
    handle: run.read.handle,
    live: run.read.live,
    postsRead: run.read.postsRead,
    ms: run.read.ms,
  });
}
