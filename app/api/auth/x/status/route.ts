import { NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { auth } from '@/lib/auth';
import { db } from '@/lib/db';
import { brands } from '@/lib/db/schema';
import { ownedActiveBrandId, postingStatus } from '@/lib/posting-accounts';

// Status for both posting accounts on the active brand. DELETE disconnects X.
export async function GET() {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  return NextResponse.json(await postingStatus(await ownedActiveBrandId(session.user.id)));
}

export async function DELETE() {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const brandId = await ownedActiveBrandId(session.user.id);
  if (!brandId) return NextResponse.json({ error: 'No brand' }, { status: 400 });
  await db.update(brands).set({
    xUserId: null, xUsername: null, xAccessToken: null, xRefreshToken: null, xTokenExpiresAt: null, xScope: null, updatedAt: new Date(),
  }).where(eq(brands.id, brandId));
  return NextResponse.json({ ok: true });
}
