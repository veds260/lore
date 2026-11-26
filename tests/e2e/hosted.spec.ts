import { randomBytes } from 'node:crypto';
import { expect, request, test, type APIRequestContext } from '@playwright/test';
import { closeDb, createInviteCode, createUserWithSession, sql } from './db';
import { E2E } from './env';

// The hosted service (LORE_HOSTED=true): invite gate, credits, the public access
// form and the admin-only routes. Sessions are made straight in the database,
// the same rows a Google or email-link sign-in leaves behind.

const run = randomBytes(3).toString('hex');
const BRAND = {
  name: 'Hosted Tester', whatYouDo: 'Writes about small teams.', recentWin: 'Shipped a thing.', strongBelief: 'Ship small.',
  platform: 'both', vibe: '', contentStyle: 'mixed', inspirationHandles: [],
};

async function as(email: string, planTier?: string): Promise<{ api: APIRequestContext; userId: string }> {
  const { userId, sessionToken } = await createUserWithSession(email, { planTier });
  const api = await request.newContext({
    baseURL: E2E.hostedUrl,
    extraHTTPHeaders: { cookie: `authjs.session-token=${sessionToken}` },
  });
  return { api, userId };
}

test.afterAll(async () => {
  await closeDb();
});

test('invite gate: no brand without a code, wrong code refused, real code gives pro and 2000 credits', async () => {
  const { api, userId } = await as(`member-${run}@e2e.test`);

  const blocked = await api.post('/api/brands', { data: BRAND });
  expect(blocked.status()).toBe(403);
  expect((await blocked.json()).type).toBe('invite_required');

  const wrong = await api.post('/api/invite/redeem', { data: { code: 'NOT-A-REAL-CODE' } });
  expect(wrong.status()).toBe(404);
  const [{ plan_tier: still }] = await sql()`select plan_tier from users where id = ${userId}`;
  expect(still).toBe('free');

  const code = `E2E-${run.toUpperCase()}`;
  await createInviteCode(code, 'pro');
  const ok = await api.post('/api/invite/redeem', { data: { code: code.toLowerCase() } });
  expect(ok.status()).toBe(200);
  expect((await ok.json()).planTier).toBe('pro');

  const credits = await (await api.get('/api/credits')).json();
  expect(credits).toMatchObject({ hosted: true, plan: 'pro', balance: 2000, monthlyAllowance: 2000 });

  const reuse = await api.post('/api/invite/redeem', { data: { code } });
  expect(reuse.status()).toBe(409);

  const created = await api.post('/api/brands', { data: BRAND });
  expect(created.status()).toBe(201);
  await api.dispose();
});

test('access requests validate the email and cap one IP at 3 a day', async () => {
  const api = await request.newContext({ baseURL: E2E.hostedUrl });
  const ip = `203.0.113.${Number.parseInt(run.slice(0, 2), 16) % 250}`;
  const headers = { 'x-forwarded-for': ip };

  const bad = await api.post('/api/access-request', { data: { email: 'not-an-email' }, headers });
  expect(bad.status()).toBe(400);
  const missing = await api.post('/api/access-request', { data: {}, headers });
  expect(missing.status()).toBe(400);

  for (let i = 1; i <= 3; i++) {
    const r = await api.post('/api/access-request', { data: { email: `ask${i}-${run}@e2e.test`, name: 'Asker' }, headers });
    expect(r.status(), `request ${i}`).toBe(200);
  }
  const fourth = await api.post('/api/access-request', { data: { email: `ask4-${run}@e2e.test` }, headers });
  expect(fourth.status()).toBe(429);

  // Another IP has its own allowance.
  const other = await api.post('/api/access-request', { data: { email: `other-${run}@e2e.test` }, headers: { 'x-forwarded-for': '198.51.100.7' } });
  expect(other.status()).toBe(200);
  await api.dispose();
});

test('admin-only routes refuse a signed-in non-admin', async () => {
  const { api } = await as(`plain-${run}@e2e.test`, 'pro');
  expect((await api.post('/api/viral-templates', { data: { content: 'A post to learn a template from.' } })).status()).toBe(403);
  expect((await api.get('/api/admin/access-requests')).status()).toBe(403);
  expect((await api.post('/api/admin/access-requests', { data: {} })).status()).toBe(403);
  await api.dispose();

  // The configured admin gets through the same gate.
  const { api: admin } = await as(E2E.adminEmail);
  expect((await admin.get('/api/admin/access-requests')).status()).toBe(200);
  await admin.dispose();
});

test('API routes refuse a request with no session', async () => {
  const api = await request.newContext({ baseURL: E2E.hostedUrl });
  const calls: Array<[string, string]> = [
    ['POST', '/api/brands'],
    ['POST', '/api/generate'],
    ['POST', '/api/revise'],
    ['POST', '/api/interviews/start'],
    ['POST', '/api/invite/redeem'],
    ['GET', '/api/credits'],
    ['POST', '/api/onboarding/parse-profile'],
    ['POST', '/api/onboarding/chat'],
    ['POST', '/api/scheduled-posts'],
    ['GET', '/api/tour/status'],
    ['POST', '/api/viral-templates'],
    ['POST', '/api/drafts'],
  ];
  for (const [method, path] of calls) {
    const r = await api.fetch(path, { method, data: method === 'POST' ? {} : undefined });
    expect(r.status(), `${method} ${path}`).toBe(401);
  }
  await api.dispose();
});
