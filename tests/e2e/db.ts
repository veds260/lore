import { randomBytes, randomUUID } from 'node:crypto';
import postgres from 'postgres';
import { databaseUrl } from './env';

// Direct database access for the specs: read what the app wrote, and set up the
// few things a test cannot click through (a hosted session, an invite code).

let client: ReturnType<typeof postgres> | null = null;

export function sql() {
  if (!client) client = postgres(databaseUrl(), { max: 2, onnotice: () => {}, prepare: false });
  return client;
}

export async function closeDb() {
  await client?.end();
  client = null;
}

export async function claimToken(): Promise<string> {
  const [row] = await sql()`select token from verification_tokens where identifier = 'lore:claim' order by expires desc limit 1`;
  if (!row) throw new Error('No claim token in the database. The self-hosted server should mint one at boot.');
  return row.token as string;
}

/** A user plus a database session, the same rows a real sign-in leaves. Returns the cookie value. */
export async function createUserWithSession(email: string, opts: { planTier?: string } = {}): Promise<{ userId: string; sessionToken: string }> {
  const userId = randomUUID();
  const sessionToken = randomBytes(32).toString('hex');
  await sql()`insert into users (id, email, name, email_verified, plan_tier) values (${userId}, ${email}, ${'E2E User'}, now(), ${opts.planTier ?? 'free'})`;
  await sql()`insert into sessions (session_token, user_id, expires) values (${sessionToken}, ${userId}, now() + interval '1 day')`;
  return { userId, sessionToken };
}

export async function createInviteCode(code: string, planTier = 'pro') {
  await sql()`insert into invite_codes (code, plan_tier, note) values (${code}, ${planTier}, ${'e2e'})`;
}
