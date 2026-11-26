import { spawnSync } from 'node:child_process';
import { expect, test, type Page } from '@playwright/test';
import { claimToken, closeDb, sql } from './db';
import { E2E, baseEnv } from './env';

// The whole first run of a self-hosted install, in order, in one browser session:
// claim, model, onboarding, the board, a draft, a learned rule, an interview, a
// reminder and the doctor. Each step leans on the one before, so they run serially.

test.describe.configure({ mode: 'serial' });

const NAME = 'Robin Park';
const TOPIC = 'why I stopped writing threads and went back to single posts';

let page: Page;

function tile(p: Page, label: string) {
  return p.getByText(label, { exact: true }).locator('xpath=..').locator('p').first();
}

test.beforeAll(async ({ browser }) => {
  page = await browser.newPage();
  // First-run coachmarks are real UI but they cover what the steps click on.
  // Dismiss them whenever they show up, the same way a person would.
  await page.addLocatorHandler(page.getByRole('button', { name: 'Close tour' }), async (b) => { await b.click(); });
  await page.addLocatorHandler(page.locator('div.fixed.inset-0.z-\\[60\\]'), async (o) => { await o.click({ position: { x: 4, y: 4 } }); });
});

test.afterAll(async () => {
  await page?.close();
  await closeDb();
});

test('claim the instance with an owner account', async () => {
  await page.goto('/claim');
  await expect(page.getByText('Open the setup link printed in the terminal')).toBeVisible();

  await page.goto(`/claim?token=${await claimToken()}`);
  await page.getByLabel('Your name').fill(NAME);
  await page.getByLabel('Email').fill(E2E.ownerEmail);
  await page.getByLabel('Password').fill(E2E.ownerPassword);
  await page.getByRole('button', { name: 'Create account' }).click();

  await expect(page).toHaveURL(/\/setup/);
  const [owner] = await sql()`select email, password_hash from users`;
  expect(owner.email).toBe(E2E.ownerEmail);
  expect(String(owner.password_hash)).toMatch(/^scrypt\$/);
});

test('setup accepts the fake model and moves on to extras', async () => {
  await page.goto('/setup?step=model');
  await expect(page.getByRole('heading', { name: 'Connect a model' })).toBeVisible();
  await expect(page.getByRole('radio', { name: /Fake model/ })).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByText(/^Connected/)).toBeVisible();

  await page.getByRole('link', { name: 'Continue', exact: true }).click();
  await expect(page).toHaveURL(/step=extras/);
  await expect(page.getByRole('heading', { name: 'Turn on extras' })).toBeVisible();
  await page.getByRole('link', { name: 'Continue to your profile' }).click();
  await expect(page).toHaveURL(/\/onboarding/);
});

test('the ChatGPT or Claude path parses a pasted answer', async () => {
  await page.goto('/onboarding');
  await page.getByRole('link', { name: 'Already use ChatGPT or Claude? Copy a prompt, paste the answer' }).click();
  await expect(page.getByRole('heading', { name: 'Tell Lore about you with ChatGPT or Claude' })).toBeVisible();

  await page.getByPlaceholder('Paste the whole answer here').fill(
    `Name: ${NAME}\n\nWhat I do: I help small software teams write their own posts. I have written for startups for six years.\n\nRecent win: a newsletter that went from 200 to 1,400 readers in six months.`,
  );
  const parsed = page.waitForResponse((r) => r.url().endsWith('/api/onboarding/parse-profile'));
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  const res = await parsed;
  expect(res.status()).toBe(200);
  expect((await res.json()).name).toBe(NAME);

  // Lands on the confirmation screen with the parsed fields filled in.
  await expect(page.getByRole('heading', { name: 'One more thing' })).toBeVisible();
  await expect(page.getByText(NAME).first()).toBeVisible();

  // Nothing is saved until that screen is confirmed.
  const [{ n }] = await sql()`select count(*)::int as n from brands`;
  expect(n).toBe(0);
});

test('chat onboarding creates a brand without an X handle', async () => {
  await page.goto('/onboarding');
  await page.getByRole('button', { name: 'Meet Lore' }).click();
  await expect(page.getByText("i'm Lore, your head of content.")).toBeVisible();

  await page.getByRole('button', { name: 'Connect your X' }).click();
  await page.getByPlaceholder('Your name or brand name').fill(NAME);
  await page.getByRole('button', { name: 'Connect and pull my posts' }).click();
  await expect(page.getByText(`set up as ${NAME}. no handle yet`)).toBeVisible();

  await page.getByRole('button', { name: 'Mix of both' }).click();
  await expect(page.getByText('noted. mix of both it is.')).toBeVisible();

  await page.getByRole('button', { name: 'Take Lore with you' }).click();
  await expect(page.getByText('telegram linking is not available right now')).toBeVisible();

  await page.getByRole('button', { name: 'Open your board' }).click();
  await expect(page).toHaveURL(/\/board/);

  const brands = await sql()`select name, handle, content_style from brands`;
  expect(brands).toHaveLength(1);
  expect(brands[0]).toMatchObject({ name: NAME, handle: null, content_style: 'mixed' });
});

test('the board loads with 0 learned rules', async () => {
  await page.goto('/board');
  await expect(page.getByRole('button', { name: /New post/ })).toBeVisible();
  await expect(tile(page, 'rules it learned')).toHaveText('0');
  await expect(tile(page, 'posts it read')).toHaveText('0');
});

test('generate a draft with no template brackets or em dashes', async () => {
  await page.getByRole('button', { name: /New post/ }).click();
  await page.getByPlaceholder(/What do you want to write about/).fill(TOPIC);
  const gen = page.waitForResponse((r) => r.url().endsWith('/api/generate'));
  await page.getByRole('button', { name: 'Generate', exact: true }).click();
  expect((await gen).status()).toBe(200);

  const editor = page.getByPlaceholder('Write your X post here, or hit Generate...');
  await expect(editor).not.toHaveValue('');
  const text = await editor.inputValue();
  expect(text).not.toContain('[');
  expect(text).not.toContain('\u2014');
  expect(text.length).toBeGreaterThan(80);

  await page.getByRole('button', { name: 'Save Draft' }).click();
  await expect.poll(async () => (await sql()`select count(*)::int as n from drafts where status = 'draft'`)[0].n).toBe(1);
  const [draft] = await sql()`select content from drafts where status = 'draft'`;
  expect(draft.content).toBe(text);
});

test('revising the draft teaches Lore a rule', async () => {
  await page.goto('/board');
  await page.getByText('Most of my drafts on').first().click();
  await page.getByRole('button', { name: 'Improve with AI' }).click();
  await page.getByPlaceholder(/make the hook more specific/).fill('cut the warm-up first line');
  await page.getByRole('button', { name: 'Generate revision' }).click();
  await expect(page.getByText('Revised version')).toBeVisible();

  const learn = page.waitForResponse((r) => r.url().endsWith('/api/skills/learn'));
  // The board saves content edits on a one second debounce.
  const saved = page.waitForResponse((r) => /\/api\/drafts\/[0-9a-f-]+$/.test(r.url()) && r.request().method() === 'PATCH');
  await page.getByRole('button', { name: 'Use this' }).click();
  expect((await (await learn).json()).skill?.name).toBe('Open on the sharper second line');
  await expect(page.getByText('Noted: Open on the sharper second line')).toBeVisible();
  expect((await saved).status()).toBe(200);
  const [revised] = await sql()`select content from drafts where status = 'draft'`;
  expect(revised.content).toMatch(/^Six months of drafts taught me to cut the first line I write\./);

  const rules = await sql()`select name, source, status from skills where source <> 'system'`;
  expect(rules).toEqual([{ name: 'Open on the sharper second line', source: 'auto', status: 'active' }]);

  await page.goto('/board');
  await expect(tile(page, 'rules it learned')).toHaveText('1');
});

test('a typed interview with voice off: the mic stays and explains, answers finish it, ideas land', async () => {
  await page.goto('/interviews');
  await page.getByRole('button', { name: 'Start interview' }).first().click();
  await expect(page.getByText('Interview ready')).toBeVisible();
  const [session] = await sql()`select share_token from interview_sessions order by started_at desc limit 1`;

  // "Open" is a new-tab link to the owner's view of the share page. Follow it in this tab.
  const href = await page.getByRole('link', { name: 'Open' }).getAttribute('href');
  expect(href).toContain(`/interview/${session.share_token}?owner=true`);
  await page.goto(href!);
  await page.getByRole('button', { name: /start/i }).click();

  // No transcription on this install: the mic is still offered and says how to turn voice on.
  const mic = page.getByTitle('Tap to talk');
  await expect(mic).toBeVisible();
  await mic.click();
  await expect(page.getByText("voice isn't switched on yet on this Lore")).toBeVisible();

  const box = page.getByPlaceholder('tap the mic and just talk, or type here');
  let answered = 0;
  for (let done = false; !done && answered < 20; answered++) {
    await expect(box).toBeEnabled();
    await box.fill(`My answer number ${answered + 1}: I started at a small agency and learned to write by shipping every week.`);
    const sent = page.waitForResponse((r) => r.url().includes('/respond'));
    await page.getByTitle('Send answer').click();
    const res = await sent;
    expect(res.status()).toBe(200);
    done = Boolean((await res.json()).isComplete);
    if (!done) await expect(box).toHaveValue('');
  }
  expect(answered).toBe(9);
  await expect(page.getByText(/that’s a wrap|interview done/)).toBeVisible();

  await expect.poll(async () => (await sql()`select synthesis_status from interview_sessions where share_token = ${session.share_token}`)[0].synthesis_status, { timeout: 30_000 }).toBe('completed');
  const ideas = await sql()`select content from drafts where status = 'idea' and notes like '[interview:%'`;
  expect(ideas.length).toBeGreaterThanOrEqual(5);

  await page.getByRole('link', { name: /See your ideas/ }).click();
  await expect(page).toHaveURL(/\/board/);
  await expect(page.getByText('My first job taught me more about writing than any course did.').first()).toBeVisible();
});

test('reloading /onboarding after setup goes to the board', async () => {
  await page.goto('/onboarding');
  await expect(page).toHaveURL(/\/board/);
});

test('scheduling a post saves a reminder', async () => {
  await page.goto('/board');
  await page.getByText('Six months of drafts taught me').first().click();
  const when = new Date(Date.now() + 2 * 86_400_000);
  const pad = (n: number) => String(n).padStart(2, '0');
  const local = `${when.getFullYear()}-${pad(when.getMonth() + 1)}-${pad(when.getDate())}T10:30`;
  await page.locator('input[type="datetime-local"]').fill(local);
  await page.getByRole('button', { name: 'Schedule', exact: true }).click();
  await expect(page.getByText('Saved. Lore sends it to your Telegram at that time')).toBeVisible();

  const rows = await sql()`select platform, status, content from scheduled_posts`;
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ platform: 'twitter', status: 'pending' });
  expect(rows[0].content).toContain('Six months of drafts taught me');
});

test('npm run doctor exits 0', async () => {
  const r = spawnSync('npm', ['run', 'doctor'], { env: { ...process.env, ...baseEnv() }, encoding: 'utf8', timeout: 60_000 });
  expect(r.stdout).toContain('Lore is ready');
  expect(r.status, r.stdout + r.stderr).toBe(0);
});
