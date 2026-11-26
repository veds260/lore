import type { BoothPost, BoothRead } from './types';

/**
 * Strip the things an X bio is full of that say nothing about what someone
 * writes: t.co links, bare handles, emoji, separators.
 */
export function bioWords(bio: string | null | undefined): string {
  return (bio ?? '')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/@\w+/g, ' ')
    .replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu, ' ')
    .replace(/[|•·]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** The topic has to be about the person in front of him, so it comes from their own words. */
export function pickTopic(read: BoothRead, posts: BoothPost[]): { topic: string; source: string } {
  const bio = bioWords(read.bio);
  if (bio.length >= 25 && bio.split(' ').length >= 5) return { topic: bio, source: 'their x bio' };

  const best = read.best ?? posts[0];
  if (best) {
    const line = best.text
      .split('\n')
      .map((l) => l.replace(/https?:\/\/\S+/g, '').trim())
      .find((l) => l.split(' ').length >= 5);
    const when = new Date(best.postedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
    if (line) return { topic: line.slice(0, 180), source: `their post from ${when}` };
  }
  return { topic: 'what they are building right now', source: 'a fallback, their posts gave us nothing to go on' };
}
