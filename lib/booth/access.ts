import { headers } from 'next/headers';
import { asc } from 'drizzle-orm';
import { db } from '@/lib/db';
import { users } from '@/lib/db/schema';
import { auth } from '@/lib/auth';
import { forwardedIsLocal, isLoopbackHost } from './loopback';

/**
 * The booth is a laptop tool. It reads strangers' public posts on the machine
 * standing on the table, so it is off on the hosted app, off over the network,
 * and off for anyone but the person who owns this install.
 */
export type BoothAccess = 'ok' | 'hosted' | 'remote' | 'denied';

export async function boothAccess(): Promise<BoothAccess> {
  if (process.env.LORE_HOSTED === 'true') return 'hosted';

  const h = await headers();
  if (!isLoopbackHost(h.get('host'))) return 'remote';

  if (!forwardedIsLocal(h.get('x-forwarded-for'))) return 'remote';

  const session = await auth();
  if (!session?.user?.id) return 'denied';

  // The owner is the first account on this install, the same rule the setup page uses.
  try {
    const [owner] = await db.select({ id: users.id }).from(users).orderBy(asc(users.createdAt)).limit(1);
    if (!owner || owner.id !== session.user.id) return 'denied';
  } catch {
    return 'denied';
  }

  return 'ok';
}

export function boothAccessMessage(access: Exclude<BoothAccess, 'ok'>): string {
  if (access === 'hosted') return 'The booth demo only runs on a local install.';
  if (access === 'remote') return 'The booth demo only answers on localhost.';
  return 'Sign in as the owner of this install to open the booth demo.';
}
