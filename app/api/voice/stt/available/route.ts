import { NextResponse } from 'next/server';
import { activeRelayKey } from '@/lib/relay/client';

export const dynamic = 'force-dynamic';

// Whether spoken answers can be transcribed. The interview hides the mic when they can't.
export async function GET() {
  if (!process.env.GROQ_API_KEY && !(await activeRelayKey())) {
    return NextResponse.json({ available: false }, { status: 503 });
  }
  return NextResponse.json({ available: true });
}
