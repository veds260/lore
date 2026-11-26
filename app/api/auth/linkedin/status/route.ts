import { NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { auth } from '@/lib/auth';
import { db } from '@/lib/db';
import { brands } from '@/lib/db/schema';
import { ownedActiveBrandId } from '@/lib/posting-accounts';

// DELETE disconnects LinkedIn posting on the active brand.
export async function DELETE() {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const brandId = await ownedActiveBrandId(session.user.id);
  if (!brandId) return NextResponse.json({ error: 'No brand' }, { status: 400 });
  await db.update(brands).set({
    linkedinPersonId: null, linkedinAccessToken: null, linkedinRefreshToken: null, linkedinTokenExpiresAt: null, updatedAt: new Date(),
  }).where(eq(brands.id, brandId));
  return NextResponse.json({ ok: true });
}
