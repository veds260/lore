import type { BoothPost, VoiceStats } from './types';

/**
 * What the booth can say about someone's writing without asking a model
 * anything. Every number here comes from the posts on screen, so the READ
 * screen has something true to show in the first second and the model only
 * has to put words around it.
 */

export function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

const NUMBER_START = /^[^a-z0-9]*[0-9$£€]/i;
const MENTION_START = /^@\w/;

function openerLabel(text: string): string {
  const first = text.trim();
  if (NUMBER_START.test(first)) return 'a number';
  if (MENTION_START.test(first)) return 'a handle';
  if (/^i['’ ]/i.test(first)) return 'the word i';
  if (first.split('\n')[0].includes('?')) return 'a question';
  const word = first.split(/\s+/)[0].replace(/[^\p{L}']/gu, '').toLowerCase();
  return word ? `the word "${word}"` : 'a symbol';
}

export function voiceStats(posts: BoothPost[]): VoiceStats {
  const texts = posts.map((p) => p.text.trim()).filter(Boolean);
  const words = texts.map((t) => t.split(/\s+/).length);
  const lowercaseStarts = texts.filter((t) => /^[a-z]/.test(t)).length;
  const blockPosts = texts.filter((t) => /\n\s*\n/.test(t)).length;

  const openers = new Map<string, number>();
  for (const t of texts) {
    const label = openerLabel(t);
    openers.set(label, (openers.get(label) ?? 0) + 1);
  }
  const ranked = [...openers.entries()].sort((a, b) => b[1] - a[1]);
  const top = ranked[0] && ranked[0][1] > 1 ? { label: ranked[0][0], count: ranked[0][1] } : null;

  return {
    medianWords: median(words),
    lowercaseStarts,
    blockPosts,
    topOpener: top,
    sample: texts.length,
  };
}

/** Three plain lines about the voice, each one carrying a number from the posts. */
export function evidenceLines(stats: VoiceStats): string[] {
  const n = stats.sample;
  const lines: string[] = [];

  lines.push(
    stats.blockPosts > 0
      ? `posts run about ${stats.medianWords} words, and ${stats.blockPosts} of the last ${n} are broken into blocks with a blank line`
      : `posts run about ${stats.medianWords} words and stay in one block, no line breaks`,
  );

  lines.push(
    stats.lowercaseStarts === 0
      ? `not one of the last ${n} starts on a lowercase letter`
      : stats.lowercaseStarts === n
        ? `all ${n} start lowercase, so the drafts do too`
        : `${stats.lowercaseStarts} of the last ${n} start lowercase`,
  );

  lines.push(
    stats.topOpener
      ? `${stats.topOpener.count} of the last ${n} open with ${stats.topOpener.label}`
      : `no repeated opener in the last ${n}, every one starts somewhere different`,
  );

  return lines;
}
