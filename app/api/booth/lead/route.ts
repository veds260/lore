import { NextRequest, NextResponse } from 'next/server';
import { normalizeHandle } from '@/lib/booth/brand';
import { boothGuard } from '@/lib/booth/guard';
import { appendLead } from '@/lib/booth/leads';

export async function POST(req: NextRequest) {
  const denied = await boothGuard();
  if (denied) return denied;

  const body = await req.json().catch(() => ({})) as { handle?: string; contact?: string; note?: string };
  const contact = (body.contact ?? '').trim().slice(0, 200);
  if (!contact) return NextResponse.json({ error: 'Nothing to save' }, { status: 400 });

  await appendLead({
    at: new Date().toISOString(),
    handle: normalizeHandle(body.handle ?? '') ?? '',
    contact,
    note: (body.note ?? '').trim().slice(0, 300) || null,
  });
  return NextResponse.json({ saved: true });
}
