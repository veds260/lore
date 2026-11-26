// Shared by the runner, the Playwright config and the specs, so every piece points
// at the same throwaway database and the same two servers.

export const E2E = {
  selfHostPort: 3291,
  hostedPort: 3292,
  get selfHostUrl() { return `http://127.0.0.1:${this.selfHostPort}`; },
  get hostedUrl() { return `http://127.0.0.1:${this.hostedPort}`; },
  // Only ever used by the hosted server, and only to prove a non-admin is refused.
  adminEmail: 'admin@e2e.test',
  ownerEmail: 'owner@e2e.test',
  ownerPassword: 'e2e-password-123',
  authSecret: 'e2e-only-auth-secret-not-used-anywhere-real-000',
};

export function databaseUrl(): string {
  return process.env.E2E_DATABASE_URL || 'postgresql://localhost:5432/lore_e2e';
}

// Keys a developer's own .env.local may hold. Next never overrides a variable that is
// already set, even to an empty string, so blanking them here keeps every test off
// the network and off real accounts.
const BLANK = [
  'ANTHROPIC_API_KEY', 'OPENAI_API_KEY', 'OPENROUTER_API_KEY',
  'TWITTERAPI_IO_KEY', 'SCRAPECREATORS_API_KEY', 'TINYFISH_API_KEY', 'JINA_API_KEY',
  'GROQ_API_KEY', 'FISH_AUDIO_API_KEY', 'FISH_AUDIO_VOICE_ID',
  'RESEND_API_KEY', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET',
  'TELEGRAM_BOT_TOKEN', 'TELEGRAM_BOT_USERNAME', 'TELEGRAM_WEBHOOK_SECRET',
  'STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET', 'NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY',
  'LINKEDIN_CLIENT_ID', 'LINKEDIN_CLIENT_SECRET', 'X_CLIENT_ID', 'X_CLIENT_SECRET',
  'LORE_RELAY_KEY', 'LORE_RELAY_URL', 'LORE_CE_KEY', 'CE_BASE_URL', 'CE_DATABASE_URL',
  'HOOK_LIBRARY_DATABASE_URL', 'ORCHESTRATOR_API_KEY', 'RCC_API_URL', 'RCC_TOKEN',
  'SKILLS_ENCRYPTION_KEY', 'CRON_SECRET', 'NEXTAUTH_URL', 'AUTH_URL', 'LORE_CANONICAL_HOST', 'LORE_LEGACY_HOSTS',
];

/** What every server, the build and the helper scripts run with. */
export function baseEnv(): Record<string, string> {
  const env: Record<string, string> = Object.fromEntries(BLANK.map((k) => [k, '']));
  return {
    ...env,
    DATABASE_URL: databaseUrl(),
    AUTH_SECRET: E2E.authSecret,
    LORE_PROVIDER: 'fake',
    // The servers run a production build, where the fake model is refused without this.
    LORE_ALLOW_FAKE_PROVIDER: '1',
    LORE_RELAY: 'off',
    LORE_NO_BROWSER: '1',
    LORE_HOSTED: '',
    ADMIN_EMAIL: '',
    AGENT_ENABLED: '',
    NEXT_TELEMETRY_DISABLED: '1',
  };
}

/** NEXT_PUBLIC_ values are baked in at build time, so the build gets the self-hosted address. */
export function buildEnv(): Record<string, string> {
  return { ...baseEnv(), NEXT_PUBLIC_APP_URL: E2E.selfHostUrl, LORE_SKIP_CLAIM_BANNER: 'true' };
}

export function selfHostEnv(): Record<string, string> {
  // The self-hosted server prints and stores the claim link at boot, like a fresh install.
  return { ...baseEnv(), NEXT_PUBLIC_APP_URL: E2E.selfHostUrl, PORT: String(E2E.selfHostPort), LORE_SKIP_CLAIM_BANNER: '' };
}

export function hostedEnv(): Record<string, string> {
  return {
    ...baseEnv(),
    NEXT_PUBLIC_APP_URL: E2E.hostedUrl,
    PORT: String(E2E.hostedPort),
    LORE_HOSTED: 'true',
    ADMIN_EMAIL: E2E.adminEmail,
    // The hosted server shares the database with the self-hosted one, so only the
    // self-hosted server may mint the claim link.
    LORE_SKIP_CLAIM_BANNER: 'true',
  };
}
