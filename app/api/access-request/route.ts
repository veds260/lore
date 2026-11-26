import { NextRequest, NextResponse } from 'next/server';
import { createHash } from 'crypto';
import { and, eq, gte, sql } from 'drizzle-orm';
import { z } from 'zod';
import { auth } from '@/lib/auth';
import { db } from '@/lib/db';
import { accessRequests } from '@/lib/db/schema';
import { adminEmails, appUrl, sendMail } from '@/lib/mail';
import { isHosted } from '@/lib/plans';

// Public: someone without a code asks to get in, or a signed-in user asks for more credits.
// Capped per IP and per email so it can't be used to spam the admin inbox.

const Schema = z.object({
  kind: z.enum(['access', 'credits']).default('access'),
  email: z.string().email().max(200).optional(),
  name: z.string().max(80).optional(),
  note: z.string().max(1000).optional(),
});

function clientIp(req: NextRequest): string {
  const xff = req.headers.get('x-forwarded-for') ?? '';
  const parts = xff.split(',').map(s => s.trim()).filter(Boolean);
  const hops = Number(process.env.RELAY_TRUSTED_PROXY_HOPS ?? '1') || 1;
  return parts[Math.max(0, parts.length - hops)] ?? req.headers.get('x-real-ip') ?? 'unknown';
}

export async function POST(req: NextRequest) {
  if (!isHosted()) return NextResponse.json({ error: 'Not available on this install' }, { status: 404 });

  const parsed = Schema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: 'Add a valid email.' }, { status: 400 });

  const session = await auth();
  const email = (session?.user?.email ?? parsed.data.email ?? '').trim().toLowerCase();
  if (!email) return NextResponse.json({ error: 'Add a valid email.' }, { status: 400 });
  if (parsed.data.kind === 'credits' && !session?.user?.id) {
    return NextResponse.json({ error: 'Sign in first.' }, { status: 401 });
  }

  const ipHash = createHash('sha256').update(`${clientIp(req)}:${process.env.AUTH_SECRET ?? ''}`).digest('hex').slice(0, 32);
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const [{ n: fromIp }] = await db.select({ n: sql<number>`count(*)::int` }).from(accessRequests)
    .where(and(eq(accessRequests.ipHash, ipHash), gte(accessRequests.createdAt, since)));
  if (fromIp >= 3) return NextResponse.json({ error: 'Too many requests today. Try again tomorrow.' }, { status: 429 });

  const [pending] = await db.select({ id: accessRequests.id }).from(accessRequests)
    .where(and(eq(accessRequests.email, email), eq(accessRequests.kind, parsed.data.kind), eq(accessRequests.status, 'pending')))
    .limit(1);
  if (pending) return NextResponse.json({ ok: true, already: true });

  await db.insert(accessRequests).values({
    kind: parsed.data.kind,
    email,
    name: parsed.data.name?.trim() || session?.user?.name || null,
    note: parsed.data.note?.trim() || null,
    userId: session?.user?.id ?? null,
    ipHash,
  });

  const admins = adminEmails();
  if (admins.length) {
    const what = parsed.data.kind === 'credits' ? 'more credits' : 'access';
    await sendMail({
      to: admins,
      subject: `Lore: ${email} asked for ${what}`,
      text: `${parsed.data.name ?? email} asked for ${what}.\n\n${parsed.data.note ?? '(no note)'}\n\nApprove or dismiss: ${appUrl()}/admin/codes`,
      replyTo: email,
    });
  }

  return NextResponse.json({ ok: true });
}
