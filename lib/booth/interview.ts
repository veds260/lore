import { buildTheirsPrompt, cleanTweet } from './draft';
import { boothGenerate, MODEL_MS } from './model';
import type { BoothRun } from './store';

/**
 * The interview beat, for a stage rather than a table: one question on screen,
 * he talks for thirty seconds, and the answer becomes a post in his voice. The
 * question comes from what the account already writes about, so it never sounds
 * like a form.
 */
const FALLBACK_QUESTION = 'what did you ship this week that nobody has seen yet?';

export async function askQuestion(run: BoothRun): Promise<{ question: string; live: boolean }> {
  const best = [...run.posts].sort((a, b) => b.likes - a.likes)[0]?.text?.trim() ?? '';
  const prompt = [
    `You are interviewing @${run.handle} on stage. Ask ONE question.`,
    '',
    'What they write about, from their own recent posts:',
    run.read.lines.map((l) => `- ${l}`).join('\n'),
    best ? `\nTheir best recent post:\n${best.slice(0, 600)}` : '',
    '',
    'Rules for the question:',
    '- It asks for a specific thing that happened, never for an opinion or a summary.',
    '- Under 16 words, lowercase, no preamble.',
    '- Answerable out loud in thirty seconds.',
    '- Never mention this being an interview, a demo or a stage.',
    '',
    'Return the question and nothing else.',
  ].join('\n');

  try {
    const raw = await boothGenerate({ prompt, role: 'creative', temperature: 0.8, maxTokens: 120, timeoutMs: MODEL_MS });
    const question = raw.replace(/^["'\s]+|["'\s]+$/g, '').split('\n')[0]?.trim() ?? '';
    if (!question || question.length > 160) return { question: FALLBACK_QUESTION, live: false };
    return { question, live: true };
  } catch {
    return { question: FALLBACK_QUESTION, live: false };
  }
}

export async function postFromAnswer(run: BoothRun, question: string, answer: string): Promise<{ text: string; ms: number }> {
  const from = Date.now();
  const base = await buildTheirsPrompt(run.brandId ?? '', run.read, run.posts, 'the answer below');
  const prompt = [
    base,
    '',
    '## The only source material',
    'This is what they just said out loud. Everything in the post comes from here.',
    `Question asked: ${question}`,
    `What they said: ${answer}`,
    '',
    'Keep their own details, names and numbers exactly as they said them. Invent nothing.',
    'Write the post as they would have typed it themselves.',
  ].join('\n');

  const raw = await boothGenerate({ prompt, role: 'creative', temperature: 0.75, maxTokens: 700, timeoutMs: MODEL_MS });
  return { text: cleanTweet(raw), ms: Date.now() - from };
}
