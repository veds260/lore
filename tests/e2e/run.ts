/**
 * `npm run test:e2e`: a throwaway database, a production build, then Playwright.
 *
 *   1. Drops and recreates the e2e database (its name must start with lore_e2e, so
 *      this can never wipe a real one) and creates the tables with drizzle-kit push.
 *   2. Builds once. Both test servers (self-hosted and hosted) run from that build.
 *   3. Runs Playwright, passing through any extra arguments.
 *
 * E2E_DATABASE_URL  where the throwaway database lives (default postgresql://localhost:5432/lore_e2e)
 * E2E_SKIP_BUILD=1  reuse the last build when only tests changed
 * E2E_KEEP_DB=1     leave the database behind afterwards for poking at
 */
import { spawnSync } from 'node:child_process';
import postgres from 'postgres';
import { E2E, buildEnv, databaseUrl } from './env';

function run(cmd: string, args: string[], env: NodeJS.ProcessEnv): number {
  const r = spawnSync(cmd, args, { stdio: 'inherit', env, shell: process.platform === 'win32' });
  return r.status ?? 1;
}

async function resetDatabase(url: string, drop = false) {
  const target = new URL(url);
  const name = target.pathname.replace(/^\//, '');
  if (!/^lore_e2e\w*$/.test(name)) {
    throw new Error(`Refusing to touch database "${name}". The e2e database name must start with lore_e2e.`);
  }
  const admin = new URL(url);
  admin.pathname = '/postgres';
  const sql = postgres(admin.toString(), { max: 1, onnotice: () => {} });
  try {
    await sql.unsafe(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
    if (!drop) await sql.unsafe(`CREATE DATABASE "${name}"`);
  } finally {
    await sql.end();
  }
}

async function main() {
  const started = Date.now();
  const url = databaseUrl();

  await resetDatabase(url);
  const env = { ...process.env, ...buildEnv() };
  if (run('npx', ['drizzle-kit', 'push', '--force'], env) !== 0) throw new Error('drizzle-kit push failed');

  if (process.env.E2E_SKIP_BUILD !== '1') {
    if (run('npx', ['next', 'build'], env) !== 0) throw new Error('next build failed');
  }

  const code = run('npx', ['playwright', 'test', ...process.argv.slice(2)], { ...process.env, E2E_DATABASE_URL: url });

  if (process.env.E2E_KEEP_DB !== '1') await resetDatabase(url, true).catch(() => {});
  console.log(`\n  e2e finished in ${((Date.now() - started) / 1000).toFixed(0)}s (servers on ${E2E.selfHostUrl} and ${E2E.hostedUrl})\n`);
  process.exit(code);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
