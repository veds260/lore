// LinkedIn posting through the free self-serve products "Sign In with LinkedIn using OpenID
// Connect" and "Share on LinkedIn" (scopes openid profile w_member_social). Posts go to the
// member's own profile. Tokens last 60 days and self-serve apps get no refresh token, so the
// user reconnects when it runs out.
//
// Env: LINKEDIN_CLIENT_ID, LINKEDIN_CLIENT_SECRET (redirect URL in the LinkedIn app set to
// {NEXT_PUBLIC_APP_URL}/api/auth/linkedin/callback).

const AUTHORIZE_URL = 'https://www.linkedin.com/oauth/v2/authorization';
const TOKEN_URL = 'https://www.linkedin.com/oauth/v2/accessToken';
const USERINFO_URL = 'https://api.linkedin.com/v2/userinfo';
const UGC_URL = 'https://api.linkedin.com/v2/ugcPosts';

export const LINKEDIN_SCOPES = 'openid profile w_member_social';

export function linkedinPostingConfigured(): boolean {
  return Boolean(process.env.LINKEDIN_CLIENT_ID && process.env.LINKEDIN_CLIENT_SECRET);
}

export function linkedinCallbackUrl(): string {
  const base = process.env.NEXT_PUBLIC_APP_URL ?? process.env.AUTH_URL;
  if (!base) throw new Error('NEXT_PUBLIC_APP_URL not set');
  return `${base.replace(/\/$/, '')}/api/auth/linkedin/callback`;
}

export function buildLinkedinAuthUrl(state: string): string {
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: process.env.LINKEDIN_CLIENT_ID ?? '',
    redirect_uri: linkedinCallbackUrl(),
    scope: LINKEDIN_SCOPES,
    state,
  });
  return `${AUTHORIZE_URL}?${params.toString()}`;
}

export async function exchangeLinkedinCode(code: string): Promise<{ accessToken: string; expiresAt: Date }> {
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: linkedinCallbackUrl(),
      client_id: process.env.LINKEDIN_CLIENT_ID ?? '',
      client_secret: process.env.LINKEDIN_CLIENT_SECRET ?? '',
    }),
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error(`LinkedIn token request failed (${res.status}): ${(await res.text()).slice(0, 300)}`);
  const data = await res.json() as { access_token: string; expires_in?: number };
  return { accessToken: data.access_token, expiresAt: new Date(Date.now() + (data.expires_in ?? 5184000) * 1000) };
}

/** The member's id (OpenID `sub`), used as urn:li:person:{sub}. */
export async function getLinkedinMember(accessToken: string): Promise<{ sub: string; name: string | null }> {
  const res = await fetch(USERINFO_URL, { headers: { Authorization: `Bearer ${accessToken}` }, signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`LinkedIn userinfo failed (${res.status}): ${(await res.text()).slice(0, 300)}`);
  const data = await res.json() as { sub: string; name?: string };
  return { sub: data.sub, name: data.name ?? null };
}

export async function postToLinkedin(accessToken: string, personId: string, text: string): Promise<{ urn: string; url: string }> {
  const res = await fetch(UGC_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      'X-Restli-Protocol-Version': '2.0.0',
    },
    body: JSON.stringify({
      author: `urn:li:person:${personId}`,
      lifecycleState: 'PUBLISHED',
      specificContent: {
        'com.linkedin.ugc.ShareContent': {
          shareCommentary: { text },
          shareMediaCategory: 'NONE',
        },
      },
      visibility: { 'com.linkedin.ugc.MemberNetworkVisibility': 'PUBLIC' },
    }),
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error(`LinkedIn post failed (${res.status}): ${(await res.text()).slice(0, 300)}`);
  const urn = res.headers.get('x-restli-id') ?? ((await res.json().catch(() => ({}))) as { id?: string }).id ?? '';
  return { urn, url: urn ? `https://www.linkedin.com/feed/update/${urn}/` : 'https://www.linkedin.com/feed/' };
}
