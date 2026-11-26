import { bootstrapVoiceFromPosts } from '@/lib/bootstrap-voice';
import { runDraft } from './draft';
import { runRead, runVoiceLines, type ReadResult } from './read';
import { runRedraft, runRule } from './rule';
import type { BoothDraft, BoothPost, BoothRead, BoothRedraft, BoothRule } from './types';

/**
 * One person's run, held in memory for as long as they are standing there.
 *
 * The point of this is the prime key. He types a handle before someone walks
 * over, the read and both drafts are already done, and the screen he shows them
 * comes up with no wait at all. The same store is what makes the draft screen
 * instant in the normal case, because the drafts start writing while he is still
 * talking over the read screen.
 */
export interface BoothRun {
  handle: string;
  safe: boolean;
  brandId: string | null;
  read: BoothRead;
  posts: BoothPost[];
  draft: Promise<BoothDraft>;
  voice: Promise<{ lines: string[]; live: boolean; note: string | null }>;
  topic: string;
  at: number;
  /** Set once he edits a line. Kept so a poll does not start a second one. */
  rule?: { key: string; job: Promise<BoothRule> };
  redraft?: { key: string; job: Promise<BoothRedraft> };
}

const FRESH_MS = 10 * 60_000;
const KEEP = 4;

// Survives the dev server's hot reloads, which otherwise drop a primed handle.
const g = globalThis as typeof globalThis & { __loreBooth?: Map<string, BoothRun> };
const runs: Map<string, BoothRun> = (g.__loreBooth ??= new Map());

function trim() {
  while (runs.size > KEEP) {
    const oldest = [...runs.entries()].sort((a, b) => a[1].at - b[1].at)[0];
    if (!oldest) break;
    runs.delete(oldest[0]);
  }
}

function key(handle: string, safe: boolean): string {
  return `${safe ? 'safe:' : ''}${handle.toLowerCase()}`;
}

export function getRun(handle: string, safe = false): BoothRun | null {
  const run = runs.get(key(handle, safe));
  if (!run) return null;
  if (Date.now() - run.at > FRESH_MS) {
    runs.delete(key(handle, safe));
    return null;
  }
  return run;
}

export async function startRun(handle: string, opts: { safe?: boolean; reuse?: boolean } = {}): Promise<BoothRun> {
  const safe = Boolean(opts.safe);
  if (opts.reuse !== false) {
    const existing = getRun(handle, safe);
    if (existing) return existing;
  }

  const result: ReadResult = await runRead(handle, { safe });
  const { read, posts, brandId } = result;

  // Both of these start now and are awaited later, so the wait happens while he
  // is talking rather than while anyone is watching a spinner.
  const voice = runVoiceLines(read, posts);
  const draft = runDraft(brandId, read, posts, { safe });

  // Once the drafts are out of the way, learn the voice document properly. The
  // rule step reads it back through the normal voice context.
  if (brandId && !safe) {
    draft.then(() => bootstrapVoiceFromPosts(brandId)).catch(() => {});
  }

  const run: BoothRun = {
    handle: read.handle,
    safe,
    brandId,
    read,
    posts,
    draft,
    voice,
    topic: '',
    at: Date.now(),
  };
  draft.then((d) => { run.topic = d.topic; }).catch(() => {});

  runs.set(key(handle, safe), run);
  trim();
  return run;
}

/**
 * The teaching step, started once and then polled. A different edit starts a new
 * one, the same edit coming back around does not.
 */
export function startRule(run: BoothRun, original: string, revised: string): Promise<BoothRule> {
  const key = `${original}\u0000${revised}`;
  if (run.rule?.key === key) return run.rule.job;
  const job = runRule(run.brandId!, original, revised);
  run.rule = { key, job };
  run.redraft = undefined;
  return job;
}

export async function startRedraft(run: BoothRun, previous: string): Promise<BoothRedraft> {
  if (run.redraft?.key === previous) return run.redraft.job;
  const draft = await run.draft;
  const job = runRedraft(run.brandId!, run.read, run.posts, draft.topic, previous);
  run.redraft = { key: previous, job };
  return job;
}

export function forgetRun(handle: string, safe = false): void {
  runs.delete(key(handle, safe));
}
