import { NextRequest, NextResponse } from 'next/server';
import { normalizeHandle } from '@/lib/booth/brand';
import { boothGuard } from '@/lib/booth/guard';
import { startRun } from '@/lib/booth/store';

export async function POST(req: NextRequest) {
  const denied = await boothGuard();
  if (denied) return denied;

  const body = await req.json().catch(() => ({})) as { handle?: string; safe?: boolean; fresh?: boolean };
  const handle = normalizeHandle(body.handle ?? '');
  if (!handle) return NextResponse.json({ error: 'That is not an X handle' }, { status: 400 });

  const run = await startRun(handle, { safe: Boolean(body.safe), reuse: !body.fresh });
  return NextResponse.json({ read: run.read, primed: Date.now() - run.at > 1500 });
}
