import { decryptSkillBody, encryptSkillBody } from '@/lib/skills-crypto';

// Posting tokens are encrypted at rest with the same key as skills. A self-hosted install
// without SKILLS_ENCRYPTION_KEY stores them as-is on its own database.
export function sealToken(token: string | null): string | null {
  if (!token) return null;
  return process.env.SKILLS_ENCRYPTION_KEY ? encryptSkillBody(token) : token;
}

export function openToken(stored: string | null): string | null {
  if (!stored) return null;
  return decryptSkillBody(stored);
}
