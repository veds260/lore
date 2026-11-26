import { NextResponse } from 'next/server';
import { boothAccess, boothAccessMessage } from './access';

/** Every booth route answers the same way to anyone who should not be here. */
export async function boothGuard(): Promise<NextResponse | null> {
  const access = await boothAccess();
  if (access === 'ok') return null;
  return NextResponse.json({ error: boothAccessMessage(access) }, { status: access === 'denied' ? 401 : 404 });
}
