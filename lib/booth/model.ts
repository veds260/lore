import { generate, type Role } from '@/lib/providers';
import { createCliProvider, detectClis } from '@/lib/providers/cli';

/**
 * The booth runs on the Claude Code CLI already signed in on this Mac, so a demo
 * at a table costs nothing and works with no hosted app behind it. If that CLI is
 * not on PATH it falls back to whatever the install is set up with, rather than
 * refusing to run.
 */
export async function boothGenerate(opts: {
  prompt: string;
  role?: Role;
  temperature?: number;
  maxTokens?: number;
  timeoutMs: number;
}): Promise<string> {
  const { prompt, role = 'creative', temperature = 0.7, maxTokens = 700, timeoutMs } = opts;
  const clis = await detectClis();
  if (clis.includes('claude')) {
    const text = await createCliProvider('claude').generate({ role, prompt, temperature, maxTokens, timeoutMs });
    return text.trim();
  }
  return (await generate({ role, prompt, temperature, maxTokens, timeoutMs })).trim();
}

/** Nothing on a booth screen waits longer than this before it says something honest. */
export const SCREEN_MS = 8000;

/** How long a model call may actually run for. It keeps going behind the screen. */
export const MODEL_MS = 30_000;

export class Timeout extends Error {
  constructor(readonly ms: number) {
    super(`ran past ${ms >= 1000 ? `${Math.round(ms / 1000)}s` : `${ms}ms`}`);
    this.name = 'Timeout';
  }
}

/**
 * Nothing on a booth screen may sit there spinning. Every step gets a hard
 * ceiling and whatever it was waiting for is dropped, not awaited quietly in the
 * background of the UI.
 */
export function withDeadline<T>(work: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Timeout(ms)), ms);
    work.then(
      (value) => { clearTimeout(timer); resolve(value); },
      (err) => { clearTimeout(timer); reject(err); },
    );
  });
}

/**
 * Answers within `ms` whatever happens. A job that is still running is NOT
 * cancelled: the screen shows the fallback and says so, and the real one swaps
 * in on the next poll. This is what keeps a booth moving without throwing away
 * work that was nearly done.
 */
export async function raceJob<T>(job: Promise<T>, fallback: T, ms = SCREEN_MS): Promise<{ value: T; pending: boolean }> {
  try {
    return { value: await withDeadline(job, ms), pending: false };
  } catch (err) {
    if (err instanceof Timeout) return { value: fallback, pending: true };
    throw err;
  }
}

/** Runs `work`, and hands back the fallback with a plain reason if it is late or throws. */
export async function orFallback<T>(
  work: Promise<T>,
  ms: number,
  fallback: (reason: string) => T,
): Promise<T> {
  try {
    return await withDeadline(work, ms);
  } catch (err) {
    const reason = err instanceof Timeout
      ? `the model ${err.message}`
      : err instanceof Error ? err.message : String(err);
    return fallback(reason);
  }
}
