import { NextRequest, NextResponse } from 'next/server';
import { randomInt } from 'crypto';
import { and, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { auth } from '@/lib/auth';
import { db } from '@/lib/db';
import { accessRequests, inviteCodes } from '@/lib/db/schema';
import { appUrl, isAdminEmail, sendMail } from '@/lib/mail';
import { grantCredits } from '@/lib/credits';

function newCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return `LORE-${Array.from({ length: 6 }, () => chars[randomInt(chars.length)]).join('')}`;
}

export async function GET() {
  const session = await auth();
  if (!isAdminEmail(session?.user?.email)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  const rows = await db.select().from(accessRequests).orderBy(desc(accessRequests.createdAt)).limit(200);
  return NextResponse.json(rows);
}

const Decide = z.object({
  id: z.string().uuid(),
  action: z.enum(['approve', 'dismiss']),
  planTier: z.enum(['pro', 'growth', 'agency']).default('pro'),
  credits: z.number().int().min(1).max(20000).default(1000),
});

export async function POST(req: NextRequest) {
  const session = await auth();
  if (!isAdminEmail(session?.user?.email)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  const parsed = Decide.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: 'Invalid request' }, { status: 400 });
  const { id, action, planTier, credits } = parsed.data;

  const [r] = await db.select().from(accessRequests)
    .where(and(eq(accessRequests.id, id), eq(accessRequests.status, 'pending'))).limit(1);
  if (!r) return NextResponse.json({ error: 'Not found or already handled' }, { status: 404 });

  if (action === 'dismiss') {
    await db.update(accessRequests).set({ status: 'dismissed', decidedAt: new Date() }).where(eq(accessRequests.id, id));
    return NextResponse.json({ ok: true });
  }

  if (r.kind === 'credits') {
    if (!r.userId) return NextResponse.json({ error: 'Request has no user' }, { status: 400 });
    const balance = await grantCredits(r.userId, credits, 'admin_grant');
    await db.update(accessRequests).set({ status: 'approved', decidedAt: new Date() }).where(eq(accessRequests.id, id));
    const mailed = await sendMail({
      to: r.email,
      subject: 'More Lore credits are in your account',
      text: `Added ${credits} credits. You now have ${balance}.\n\n${appUrl()}/board`,
    });
    return NextResponse.json({ ok: true, balance, mailed });
  }

  const code = newCode();
  await db.insert(inviteCodes).values({ code, planTier, note: `request: ${r.email}` });
  await db.update(accessRequests).set({ status: 'approved', inviteCode: code, decidedAt: new Date() }).where(eq(accessRequests.id, id));
  const mailed = await sendMail({
    to: r.email,
    subject: 'Your Lore invite',
    text: `You're in. Sign in at ${appUrl()}/login with this email, then enter this code when Lore asks for it:\n\n${code}\n\nIt works once.`,
  });
  return NextResponse.json({ ok: true, code, mailed });
}
