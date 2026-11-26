import { NextRequest, NextResponse } from 'next/server';
import { normalizeHandle } from '@/lib/booth/brand';
import { boothGuard } from '@/lib/booth/guard';
import { raceJob } from '@/lib/booth/model';
import { getRun, startRule } from '@/lib/booth/store';
import type { BoothRule } from '@/lib/booth/types';

const WAITING: BoothRule = { rule: '', kind: '', stored: false, redraft: null, note: 'reading the edit', ms: 0 };

export async function POST(req: NextRequest) {
  const denied = await boothGuard();
  if (denied) return denied;

  const body = await req.json().catch(() => ({})) as { handle?: string; original?: string; revised?: string };
  const handle = normalizeHandle(body.handle ?? '');
  const original = (body.original ?? '').trim();
  const revised = (body.revised ?? '').trim();
  if (!handle) return NextResponse.json({ error: 'That is not an X handle' }, { status: 400 });
  if (!original || !revised) return NextResponse.json({ error: 'Edit a line first' }, { status: 400 });
  if (original === revised) return NextResponse.json({ error: 'Nothing changed in that draft' }, { status: 400 });

  const run = getRun(handle);
  if (!run?.brandId) return NextResponse.json({ error: 'That run was not live, so there is nothing to teach' }, { status: 409 });

  const { value, pending } = await raceJob(startRule(run, original, revised), WAITING);
  return NextResponse.json({ ...value, pending });
}
